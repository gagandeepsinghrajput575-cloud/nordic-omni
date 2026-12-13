'use server';

import { revalidatePath } from 'next/cache';
import { isReadOnlySession, requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { withUser } from '@/lib/db/client';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveEscalationAction(formData: FormData): Promise<void> {
  const session = await requireUser();
  if (isReadOnlySession(session)) return;
  const { tenantId } = await resolvePortalTenant(session);
  const escalationId = String(formData.get('escalationId') || '').trim();
  const contactId = String(formData.get('contactId') || '').trim();
  if (!tenantId || !UUID_RE.test(escalationId)) return;

  await withUser(session.userId, async (tx) => {
    await tx`
      update conversation_escalations
         set status = 'resolved', resolved_at = now(), updated_at = now()
       where id = ${escalationId} and tenant_id = ${tenantId}
    `;
  });
  // A resolved item must disappear everywhere: the Today list and the lead page.
  revalidatePath('/portal');
  if (UUID_RE.test(contactId)) revalidatePath(`/portal/leads/${contactId}`);
}
