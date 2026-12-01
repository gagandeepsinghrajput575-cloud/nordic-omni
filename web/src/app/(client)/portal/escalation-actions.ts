'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/guard';
import { withUser } from '@/lib/db/client';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveEscalationAction(formData: FormData): Promise<void> {
  const session = await requireUser();
  const tenantId = session.tenantIds[0];
  const escalationId = String(formData.get('escalationId') || '').trim();
  if (!tenantId || !UUID_RE.test(escalationId)) return;

  await withUser(session.userId, async (tx) => {
    await tx`
      update conversation_escalations
         set status = 'resolved', resolved_at = now(), updated_at = now()
       where id = ${escalationId} and tenant_id = ${tenantId}
    `;
  });
  revalidatePath('/portal');
}
