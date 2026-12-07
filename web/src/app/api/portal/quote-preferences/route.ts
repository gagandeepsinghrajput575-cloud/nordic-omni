import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiRequireTenant } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { withUser } from '@/lib/db/client';
import { parseCustomQuotePrefContent } from '@/lib/copilot/tenant-actions';

export const dynamic = 'force-dynamic';

const CreatePrefSchema = z.object({
  projectType: z.string().trim().min(2).max(80),
  questions: z.array(z.string().trim().min(2).max(200)).min(1).max(12),
});

export async function GET(): Promise<Response> {
  const session = await apiRequireTenant('');
  if (!session) return jsonError('Adgang nægtet', 403);
  const tenantId = session.tenantIds[0];
  if (!tenantId) return jsonError('Ingen arbejdsrum i sessionen', 403);

  try {
    const rows = await withUser(session.userId, (tx) => tx<Array<{ id: string; title: string; content: string; created_at: string }>>`
      select id, title, content, created_at
        from public.knowledge_items
       where tenant_id = ${tenantId}::uuid
         and category = 'quote_measurement_preference'
         and is_active = true
       order by created_at desc
       limit 40
    `);
    const preferences = rows.map((row) => {
      const parsed = parseCustomQuotePrefContent(row.content, row.title);
      return {
        id: row.id,
        projectType: parsed.projectType,
        questions: parsed.questions,
        createdAt: row.created_at,
      };
    });
    return NextResponse.json({ ok: true, preferences });
  } catch {
    return NextResponse.json({ ok: true, preferences: [] });
  }
}

export async function POST(request: Request): Promise<Response> {
  const session = await apiRequireTenant('');
  if (!session) return jsonError('Adgang nægtet', 403);
  const tenantId = session.tenantIds[0];
  if (!tenantId) return jsonError('Ingen arbejdsrum i sessionen', 403);

  const parsed = CreatePrefSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Ugyldige oplysninger', 422);
  }

  const { projectType, questions } = parsed.data;
  const payloadJson = JSON.stringify({ projectType, questions });

  const [saved] = await withUser(session.userId, async (tx) => {
    await tx`
      update public.knowledge_items
         set is_active = false, updated_at = now()
       where tenant_id = ${tenantId}::uuid
         and category = 'quote_measurement_preference'
         and lower(title) = ${projectType.toLowerCase()}
         and is_active = true
    `;
    return tx<Array<{ id: string; created_at: string }>>`
      insert into public.knowledge_items (tenant_id, title, content, category, priority)
      values (${tenantId}::uuid, ${projectType}, ${payloadJson}, 'quote_measurement_preference', 10)
      returning id, created_at
    `;
  });

  return NextResponse.json({
    ok: true,
    preference: {
      id: saved?.id ?? '',
      projectType,
      questions,
      createdAt: saved?.created_at ?? new Date().toISOString(),
    },
  });
}

export async function DELETE(request: Request): Promise<Response> {
  const session = await apiRequireTenant('');
  if (!session) return jsonError('Adgang nægtet', 403);
  const tenantId = session.tenantIds[0];
  if (!tenantId) return jsonError('Ingen arbejdsrum i sessionen', 403);

  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!z.string().uuid().safeParse(id).success) {
    return jsonError('Ugyldigt ID', 400);
  }

  await withUser(session.userId, (tx) => tx`
    update public.knowledge_items
       set is_active = false, updated_at = now()
     where id = ${id}::uuid
       and tenant_id = ${tenantId}::uuid
       and category = 'quote_measurement_preference'
  `);

  return NextResponse.json({ ok: true });
}
