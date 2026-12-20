'use server';

import { revalidatePath } from 'next/cache';
import { authorizeAuthenticatedMutation, requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getCompletedServiceJobForReviewRecord } from '@/lib/db/trusted-records';
import {
  claimReviewInvitationForSendRecord,
  completeReviewInvitationSendRecord,
  decideReviewInvitationRecord,
  releaseReviewInvitationRecord,
} from '@/lib/db/review-invitations';
import { submitGatewaySms } from '@/lib/gatewayapi-sms';
import { signReviewToken } from '@/lib/review/tokens';
import { reviewLinkPoliteMessage } from '@/lib/copilot/tenant-actions';
import { getServerLocale } from '@/lib/i18n/server';
import { appUrl } from '@/lib/app-url';
import type { ActionState } from '@/lib/actions/types';

const REVIEW_TOKEN_TTL_SECONDS = 30 * 24 * 3600;

/**
 * Owner decision on a queued review invitation.
 *
 * Real-owner only: demo and preview sessions never send customer SMS. The
 * invitation is claimed atomically before sending, so a double submit can
 * never send twice; completion and opt-out are re-checked at send time. If no
 * SMS provider is configured we hand back the prepared message instead of
 * pretending a send happened.
 */
export async function decideReviewInvitationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await requireUser();
  const { tenantId, isAgencyPreview, isDemoView } = await resolvePortalTenant(session);
  if (isAgencyPreview || isDemoView) {
    return { ok: false, error: 'Anmeldelser sendes kun fra arbejdsområdets eget overblik.' };
  }
  const auth = authorizeAuthenticatedMutation(session, tenantId);
  if (!auth.ok) {
    return { ok: false, error: 'Du har ikke adgang til at sende anmeldelser her.' };
  }

  const invitationId = String(formData.get('invitationId') ?? '');
  const decision = String(formData.get('decision') ?? '');
  const isDanish = (await getServerLocale('da')) === 'da';

  if (decision === 'later' || decision === 'never') {
    const changed = await decideReviewInvitationRecord({
      tenantId,
      invitationId,
      userId: session.userId,
      decision,
    });
    revalidatePath('/portal');
    if (!changed) return { ok: false, error: 'Den er allerede behandlet. Genindlæs siden.' };
    return {
      ok: true,
      message: decision === 'later'
        ? (isDanish ? 'Vi spørger igen om 3 dage.' : 'I will ask again in 3 days.')
        : (isDanish ? 'Anmeldelsen er droppet.' : 'The review invite is dropped.'),
    };
  }
  if (decision !== 'send') return { ok: false, error: 'Ukendt valg.' };

  const claim = await claimReviewInvitationForSendRecord({
    tenantId,
    invitationId,
    userId: session.userId,
    channel: 'copy',
    recipient: null,
  });
  if (!claim) return { ok: false, error: 'Den er allerede behandlet. Genindlæs siden.' };

  const check = await getCompletedServiceJobForReviewRecord(tenantId, claim.contact_id, claim.job_id);
  if (!check.job || check.optedOut) {
    await releaseReviewInvitationRecord({
      tenantId,
      invitationId,
      reason: check.optedOut ? 'customer_opt_out' : 'no_completed_job',
    });
    if (check.optedOut) {
      await decideReviewInvitationRecord({ tenantId, invitationId, userId: session.userId, decision: 'never' });
    }
    revalidatePath('/portal');
    return {
      ok: false,
      error: check.optedOut
        ? (isDanish ? 'Kunden har frabedt sig anmeldelser.' : 'The customer opted out of reviews.')
        : (isDanish ? 'Opgaven er ikke længere markeret som udført.' : 'The job is no longer marked completed.'),
    };
  }

  const token = signReviewToken(tenantId, claim.contact_id, REVIEW_TOKEN_TTL_SECONDS, { jobId: claim.job_id });
  const message = `${reviewLinkPoliteMessage(isDanish)}\n${appUrl(`/review/${token}`)}`;

  const smsToken = process.env.GATEWAYAPI_TOKEN?.trim();
  const smsSender = process.env.GATEWAYAPI_SENDER?.trim();
  const phone = claim.phone_number;
  if (smsToken && smsSender && phone) {
    try {
      const providerMessageId = await submitGatewaySms(smsToken, smsSender, phone, message);
      try {
        await completeReviewInvitationSendRecord({ tenantId, invitationId, providerMessageId });
      } catch {
        // The SMS is already out: never release the claim, or a retry sends twice.
        revalidatePath('/portal');
        return {
          ok: true,
          message: isDanish
            ? `Anmeldelses-SMS sendt til ${claim.contact_name ?? 'kunden'} (kvitteringen kunne ikke gemmes).`
            : `Review SMS sent to ${claim.contact_name ?? 'the customer'} (the receipt could not be saved).`,
        };
      }
      revalidatePath('/portal');
      return {
        ok: true,
        message: isDanish
          ? `Anmeldelses-SMS sendt til ${claim.contact_name ?? 'kunden'}.`
          : `Review SMS sent to ${claim.contact_name ?? 'the customer'}.`,
      };
    } catch (error) {
      await releaseReviewInvitationRecord({
        tenantId,
        invitationId,
        reason: error instanceof Error ? error.message : 'sms_failed',
      });
      revalidatePath('/portal');
      return {
        ok: false,
        error: isDanish ? 'SMS kunne ikke sendes. Prøv igen om lidt.' : 'The SMS could not be sent. Try again shortly.',
        reviewMessage: message,
      };
    }
  }

  // No provider configured: honest hand-off, nothing is marked as sent.
  await releaseReviewInvitationRecord({ tenantId, invitationId, reason: 'no_sms_channel' });
  revalidatePath('/portal');
  return {
    ok: true,
    message: isDanish
      ? 'Ingen SMS-udbyder er sat op - kopiér beskeden og send den selv.'
      : 'No SMS provider is configured - copy the message and send it yourself.',
    reviewMessage: message,
  };
}
