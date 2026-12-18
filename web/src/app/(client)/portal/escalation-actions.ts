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
  // Inline cases on Today ask for an explicit confirmation before resolving.
  // Forms inside the case (lead detail) send no confirm field.
  const confirm = formData.get('confirm');
  if (confirm !== null && confirm !== 'on') return;
  if (!tenantId || !UUID_RE.test(escalationId)) return;

  await withUser(session.userId, async (tx) => {
    // Only an open case is written, so a second click never re-stamps
    // resolved_at. conversation_escalations has no resolved_by column
    // (migrations 0010/0012), so the acting user is not recorded here.
    await tx`
      update conversation_escalations
         set status = 'resolved',
             resolved_at = coalesce(resolved_at, now()),
             updated_at = now()
       where id = ${escalationId}
         and tenant_id = ${tenantId}
         and status <> 'resolved'
    `;
  });
  // A resolved item must disappear everywhere: Today, the queue and the case.
  revalidatePath('/portal');
  revalidatePath('/portal/leads');
  if (UUID_RE.test(contactId)) revalidatePath(`/portal/leads/${contactId}`);
}
