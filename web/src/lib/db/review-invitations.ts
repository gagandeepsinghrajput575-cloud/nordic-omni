import { adminSql } from '@/lib/db/client';

/**
 * Review invitation queue (migration 0052).
 *
 * One row per completed job. Rows are created lazily, and are only ever sent
 * after an explicit owner decision - there is no autonomous send. Every query
 * is tenant-scoped and the send path re-checks completion + opt-out.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const REVIEW_NUDGE_DELAY_DAYS = 3;
export const REVIEW_SNOOZE_DAYS = 3;

export interface ReviewInvitationRecord {
  id: string;
  tenant_id: string;
  contact_id: string;
  contact_name: string | null;
  phone_number: string | null;
  job_id: string;
  job_title: string;
  completed_at: string;
  status: 'queued' | 'snoozed' | 'sending' | 'sent' | 'cancelled' | 'failed';
  due_at: string;
  snoozed_until: string | null;
  channel: string | null;
  sent_at: string | null;
  provider_message_id: string | null;
  failure_reason: string | null;
}

/** Queue one invitation per completed job that is not already queued. */
export async function ensureReviewInvitationsRecord(tenantId: string): Promise<number> {
  if (!UUID_RE.test(tenantId)) return 0;
  const rows = await adminSql`
    insert into public.review_invitations (tenant_id, contact_id, job_id, due_at)
    select sj.tenant_id, sj.contact_id, sj.id,
           sj.completed_at + make_interval(days => ${REVIEW_NUDGE_DELAY_DAYS}::int)
      from public.service_jobs sj
     where sj.tenant_id = ${tenantId}::uuid
       and sj.status = 'completed'
       and sj.completed_at is not null
       and not exists (
         select 1 from public.marketing_consent_revocations r
          where r.tenant_id = sj.tenant_id
            and r.purpose in ('review_invite', 'all')
            and r.contact_id = sj.contact_id
       )
    on conflict (job_id) do nothing
    returning id
  `;
  return rows.length;
}

/** Invitations that are due for the owner's decision, oldest first. */
export async function listDueReviewInvitationsRecord(
  tenantId: string,
  limit = 3,
): Promise<ReviewInvitationRecord[]> {
  if (!UUID_RE.test(tenantId)) return [];
  const rows = await adminSql`
    select ri.id, ri.tenant_id, ri.contact_id, c.full_name as contact_name, c.phone_number,
           ri.job_id, sj.title as job_title, sj.completed_at, ri.status, ri.due_at,
           ri.snoozed_until, ri.channel, ri.sent_at, ri.provider_message_id, ri.failure_reason
      from public.review_invitations ri
      join public.contacts c on c.id = ri.contact_id and c.tenant_id = ri.tenant_id
      join public.service_jobs sj on sj.id = ri.job_id and sj.tenant_id = ri.tenant_id
     where ri.tenant_id = ${tenantId}::uuid
       and ri.status in ('queued', 'snoozed')
       and coalesce(ri.snoozed_until, ri.due_at) <= now()
       and not exists (
         select 1 from public.marketing_consent_revocations r
          where r.tenant_id = ri.tenant_id
            and r.purpose in ('review_invite', 'all')
            and (
              r.contact_id = ri.contact_id
              or (c.phone_number is not null
                  and r.normalized_endpoint = public.normalize_consent_endpoint('sms', c.phone_number))
              or (c.email is not null
                  and r.normalized_endpoint = public.normalize_consent_endpoint('email', c.email))
            )
       )
     order by coalesce(ri.snoozed_until, ri.due_at) asc
     limit ${limit}
  `;
  return rows as unknown as ReviewInvitationRecord[];
}

/** Owner decision: snooze for a few days, or cancel for good. */
export async function decideReviewInvitationRecord(input: {
  tenantId: string;
  invitationId: string;
  userId: string;
  decision: 'later' | 'never';
}): Promise<boolean> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.invitationId) || !UUID_RE.test(input.userId)) {
    return false;
  }
  const rows = await adminSql`
    update public.review_invitations
       set status = ${input.decision === 'never' ? 'cancelled' : 'snoozed'},
           snoozed_until = case when ${input.decision === 'later'}
             then now() + make_interval(days => ${REVIEW_SNOOZE_DAYS}::int) else null end,
           decided_by = ${input.userId}::uuid,
           decided_at = now(),
           updated_at = now()
     where id = ${input.invitationId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and status in ('queued', 'snoozed')
    returning id
  `;
  return rows.length > 0;
}

/**
 * Atomically take ownership of one invitation before sending. Returns null when
 * another click already claimed it, so a double submit can never send twice.
 */
export async function claimReviewInvitationForSendRecord(input: {
  tenantId: string;
  invitationId: string;
  userId: string;
  channel: 'sms' | 'copy';
  recipient: string | null;
}): Promise<(ReviewInvitationRecord & { email: string | null }) | null> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.invitationId) || !UUID_RE.test(input.userId)) {
    return null;
  }
  const rows = await adminSql`
    with claimed as (
      update public.review_invitations
         set status = 'sending',
             channel = ${input.channel},
             recipient = ${input.recipient},
             decided_by = ${input.userId}::uuid,
             decided_at = now(),
             updated_at = now()
       where id = ${input.invitationId}::uuid
         and tenant_id = ${input.tenantId}::uuid
         and status in ('queued', 'snoozed')
      returning *
    )
    select cl.*, c.full_name as contact_name, c.phone_number, c.email
      from claimed cl
      join public.contacts c on c.id = cl.contact_id and c.tenant_id = cl.tenant_id
  `;
  return (rows[0] as unknown as (ReviewInvitationRecord & { email: string | null }) | undefined) ?? null;
}

/** Record a real provider receipt. Only a real send may reach 'sent'. */
export async function completeReviewInvitationSendRecord(input: {
  tenantId: string;
  invitationId: string;
  providerMessageId: string;
}): Promise<boolean> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.invitationId) || !input.providerMessageId.trim()) {
    return false;
  }
  const rows = await adminSql`
    update public.review_invitations
       set status = 'sent', sent_at = now(), provider_message_id = ${input.providerMessageId},
           failure_reason = null, updated_at = now()
     where id = ${input.invitationId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and status = 'sending'
    returning id
  `;
  return rows.length > 0;
}

/** Give a claimed invitation back to the queue (no channel, or a provider error). */
export async function releaseReviewInvitationRecord(input: {
  tenantId: string;
  invitationId: string;
  reason: string;
}): Promise<boolean> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.invitationId)) return false;
  const rows = await adminSql`
    update public.review_invitations
       set status = 'queued', channel = null, recipient = null,
           failure_reason = ${input.reason.slice(0, 300)}, updated_at = now()
     where id = ${input.invitationId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and status = 'sending'
    returning id
  `;
  return rows.length > 0;
}
