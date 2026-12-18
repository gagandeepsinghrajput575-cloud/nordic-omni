'use server';

import { revalidatePath } from 'next/cache';
import {
  authorizeAuthenticatedMutation,
  canToggleDemoReceptionist,
  requireUser,
} from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { normalizeE164, setTenantReceptionModeDb } from '@/lib/db/telephony';
import type { ActionState } from '@/lib/actions/types';

/**
 * AI-receptionist on/off switch.
 *
 * Two authorized audiences share one locked DB write:
 *
 * - Demo audiences (agency preview and the public demo link) may change a
 *   `demo` workspace only. That is the one mutation an otherwise read-only
 *   demo session may perform, and the database re-checks the workspace type
 *   under a row lock.
 * - A real workspace owner may change their OWN tenant. RLS pins the row and
 *   migration 0051 narrows the column guards to reception_mode (and a handoff
 *   phone only in a handoff-capable mode); every other agency-only column
 *   stays locked.
 *
 * The tenant is resolved from the session/cookie, never from the form; the
 * submitted tenant id is only a freshness check. `enabled` accepts exactly
 * "true" or "false". The write also re-validates the handoff phone, so a stale
 * page cannot route calls to a missing number.
 */
export async function setPreviewReceptionistAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireUser();
  const { tenantId, isAgencyPreview, isDemoView } = await resolvePortalTenant(session);
  const demoView = Boolean(isDemoView);
  const demoAllowed = canToggleDemoReceptionist(session, {
    isAgencyPreview,
    isDemoView: demoView,
  });
  // The owner path is the ordinary portal: not a preview, not a demo capability.
  // authorizeAuthenticatedMutation rejects read-only demo/fallback sessions and
  // requires the tenant to belong to the caller (agency staff excepted).
  const owner = authorizeAuthenticatedMutation(session, tenantId);
  const ownerAllowed = !isAgencyPreview && !demoView && owner.ok;
  if (!demoAllowed && !ownerAllowed) {
    return {
      ok: false,
      error: 'The receptionist can only be changed by its owner or inside a demo workspace.',
    };
  }
  if (String(formData.get('tenantId') ?? '') !== tenantId) {
    return { ok: false, error: 'This workspace changed. Reload the page and try again.' };
  }
  const enabledRaw = String(formData.get('enabled') ?? '');
  if (enabledRaw !== 'true' && enabledRaw !== 'false') {
    return { ok: false, error: 'Invalid receptionist setting.' };
  }
  const handoffRaw = String(formData.get('handoffPhone') ?? '').trim();
  const handoffPhone = handoffRaw ? normalizeE164(handoffRaw) : undefined;
  if (handoffRaw && !handoffPhone) {
    return { ok: false, field: 'reception', error: 'Use a valid phone number such as +4530405060.' };
  }

  try {
    const change = await setTenantReceptionModeDb(session.userId, tenantId, enabledRaw === 'true', {
      requireDemoWorkspace: demoAllowed && !ownerAllowed,
      requireOwnerTenant: ownerAllowed && !session.isAgency,
      handoffPhone: handoffPhone ?? undefined,
    });
    revalidatePath('/portal', 'layout');
    revalidatePath(`/agency/clients/${tenantId}`);
    return {
      ok: true,
      message: change.changed
        ? change.mode === 'human_forward'
          ? 'AI receptionist off. New calls are handed to your phone.'
          : 'AI receptionist on. It answers new calls again.'
        : 'The receptionist is already in this state.',
    };
  } catch (error) {
    return {
      ok: false,
      field: 'reception',
      error: error instanceof Error ? error.message : 'The receptionist setting could not be saved.',
    };
  }
}
