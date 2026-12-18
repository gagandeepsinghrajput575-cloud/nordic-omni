'use client';

import { useActionState } from 'react';
import { buttonClass } from '@/components/ui/form';
import { EMPTY_STATE } from '@/lib/actions/types';
import { decideReviewInvitationAction } from '@/app/(client)/portal/review-actions';
import type { ReviewInvitationRecord } from '@/lib/db/review-invitations';

/**
 * One due review invitation: the owner decides send / later / never.
 * Nothing is sent without this decision, and "sent" is only shown when a real
 * provider receipt exists (the action says so otherwise).
 */
export function ReviewNudge({
  invitation,
  locale,
  daysAgo,
}: {
  invitation: ReviewInvitationRecord;
  locale: 'da' | 'en';
  daysAgo: number;
}) {
  const [state, formAction, pending] = useActionState(decideReviewInvitationAction, EMPTY_STATE);
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => (isDanish ? da : en);

  return (
    <form action={formAction} className="rounded-lg border border-[var(--line)] p-3">
      <input type="hidden" name="invitationId" value={invitation.id} />
      <p className="text-[12.5px] font-semibold text-[var(--text)]">
        {invitation.contact_name ?? t('Kunde', 'Customer')}
      </p>
      <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">
        {t(
          `${invitation.job_title} blev afsluttet for ${daysAgo} dage siden. Send anmeldelseslinket?`,
          `${invitation.job_title} was completed ${daysAgo} days ago. Send the review link?`,
        )}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="submit" name="decision" value="send" disabled={pending} className={buttonClass('primary', 'sm')}>
          {t('Send nu', 'Send now')}
        </button>
        <button type="submit" name="decision" value="later" disabled={pending} className={buttonClass('secondary', 'sm')}>
          {t('Senere', 'Later')}
        </button>
        <button type="submit" name="decision" value="never" disabled={pending} className={buttonClass('secondary', 'sm')}>
          {t('Aldrig', 'Never')}
        </button>
      </div>
      {state.message ? (
        <p role="status" className="mt-2 text-[11.5px] text-[var(--success)]">{state.message}</p>
      ) : null}
      {state.error ? (
        <p role="status" className="mt-2 text-[11.5px] text-[var(--danger)]">{state.error}</p>
      ) : null}
      {state.reviewMessage ? (
        <textarea
          readOnly
          value={state.reviewMessage}
          rows={4}
          aria-label={t('Klar besked til kunden', 'Prepared customer message')}
          className="mt-2 w-full rounded-md border border-[var(--line)] bg-[var(--panel)] p-2 text-[11.5px]"
        />
      ) : null}
    </form>
  );
}
