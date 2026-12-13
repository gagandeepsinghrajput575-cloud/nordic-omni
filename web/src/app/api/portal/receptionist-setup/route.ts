import { z } from 'zod';
import { getSession } from '@/lib/auth/session';
import { isReadOnlySession } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantFacts } from '@/lib/db/queries';
import { withUser } from '@/lib/db/client';
import { receptionistKnowledgeTitles } from '@/lib/receptionist-onboarding';

const answersSchema = z.array(z.string().trim().min(1).max(400)).length(receptionistKnowledgeTitles.length);

export async function POST(request: Request) {
  const session = await getSession();
  // The LOCAL_VIEWER_NO_AUTH session is strictly read-only: it must never write.
  if (!session || session.mustChangePassword || isReadOnlySession(session)) {
    return new Response(null, { status: 403 });
  }
  const { tenantId } = await resolvePortalTenant(session);
  const tenant = await getTenantFacts(session.userId, tenantId);
  // Onboarding is for every client workspace, not only demo/showcase tenants.
  if (!tenant) return new Response(null, { status: 403 });

  const parsed = answersSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });

  await withUser(session.userId, async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${tenantId + ':receptionist-setup'}, 0))`;
    for (const [index, title] of receptionistKnowledgeTitles.entries()) {
      const content = parsed.data[index];
      const updated = await tx`
        update knowledge_items
           set content = ${content}, is_active = true, updated_at = now()
         where tenant_id = ${tenantId} and title = ${title}
         returning id
      `;
      if (updated.length === 0) {
        await tx`
          insert into knowledge_items (tenant_id, title, content, category, priority)
          values (${tenantId}, ${title}, ${content}, 'onboarding_profile', 10)
        `;
      }
    }
  });
  return new Response(null, { status: 204 });
}
