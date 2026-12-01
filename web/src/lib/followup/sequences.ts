import { withUser, jsonb } from '@/lib/db/client';
import {
  recordScheduleFollowupsAdmin,
  recordCancelPendingFollowupsAdmin,
  recordSweepPendingFollowups,
  recordFollowupDeliveryResult,
} from '@/lib/db/trusted-records';

export interface FollowupSequenceItem {
  id: string;
  tenant_id: string;
  contact_id: string;
  purpose?: string;
  step: number;
  channel: string;
  destination_endpoint?: string | null;
  consent_grant_id?: string | null;
  scheduled_at: string;
  status: 'pending' | 'claimed' | 'attempted' | 'sent' | 'cancelled' | 'suppressed' | 'failed';
  claimed_at?: string | null;
  claim_token?: string | null;
  delivery_attempt_at?: string | null;
  delivered_at?: string | null;
  provider_message_id?: string | null;
  suppression_reason?: string | null;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface ScheduleFollowupInput {
  tenantId: string;
  contactId: string;
  customerName?: string | null;
  phone?: string | null;
  channel?: 'sms' | 'whatsapp';
  projectType?: string;
  businessName?: string;
  step1DelayHours?: number; // default 3.5
  step2DelayHours?: number; // default 24
}

function buildFollowupSchedule(input: ScheduleFollowupInput) {
  const {
    tenantId,
    contactId,
    customerName,
    channel = 'sms',
    projectType = 'projektet',
    businessName = 'os',
    step1DelayHours = 3.5,
    step2DelayHours = 24,
  } = input;

  const nowMs = Date.now();
  const step1Iso = new Date(nowMs + step1DelayHours * 3600 * 1000).toISOString();
  const step2Iso = new Date(nowMs + step2DelayHours * 3600 * 1000).toISOString();
  const nameGreeting = customerName ? ` ${customerName.trim().split(' ')[0]}` : '';

  const payload1 = {
    messageText: `Hej${nameGreeting}, tak for din henvendelse vedr. ${projectType}. Har du haft mulighed for at kigge på det vejledende overslag? Sig til, hvis vi skal booke en uforpligtende besigtigelse. Mvh ${businessName}`,
    customerName: customerName || null,
    projectType,
    businessName,
  };

  const payload2 = {
    messageText: `Hej${nameGreeting}, vi følger lige op fra ${businessName}. Vores mester har ledige tider til en uforpligtende besigtigelse i denne uge. Passer det dig bedst formiddag eller eftermiddag?`,
    customerName: customerName || null,
    projectType,
    businessName,
  };

  return { tenantId, contactId, channel, step1Iso, step2Iso, payload1, payload2 };
}

/**
 * Schedule automated timed follow-up sequence:
 * Step 1 (+3.5h): Gentle SMS check-in on the ballpark estimate.
 * Step 2 (+24h): Inspection booking invitation.
 * Fail-closed: returns [] if no active matching consent grant exists.
 */
export async function scheduleFollowupSequence(
  userId: string,
  input: ScheduleFollowupInput,
): Promise<FollowupSequenceItem[]> {
  const { tenantId, contactId, channel, step1Iso, step2Iso, payload1, payload2 } =
    buildFollowupSchedule(input);

  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, tenant_id, contact_id, purpose, step, channel, destination_endpoint,
             consent_grant_id, scheduled_at, status, claimed_at, claim_token,
             delivery_attempt_at, delivered_at, provider_message_id, suppression_reason,
             payload, created_at, updated_at
        from public.schedule_quote_followups_for_user(
          ${tenantId}::uuid,
          ${contactId}::uuid,
          ${channel}::varchar,
          ${step1Iso}::timestamptz,
          ${jsonb(payload1)}::jsonb,
          ${step2Iso}::timestamptz,
          ${jsonb(payload2)}::jsonb,
          'quote_followup'::varchar
        )
    `;

    return rows as unknown as FollowupSequenceItem[];
  });
}

/**
 * Cancels all pending follow-up steps immediately when a customer:
 * - Replies with an inbound message
 * - Books an appointment / inspection
 * - Opts out / requests human takeover
 */
export async function cancelPendingFollowups(
  userId: string,
  contactId: string,
  reason: string,
): Promise<number> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      update public.followup_sequences
         set status = 'cancelled',
             payload = payload || ${jsonb({ cancellation_reason: reason, cancelled_at: new Date().toISOString() })}::jsonb,
             updated_at = now()
       where contact_id = ${contactId}
         and status = 'pending'
      returning id
    `;
    return rows.length;
  });
}

/**
 * Server/admin version for unauthenticated webhooks (incoming SMS/SIP/webhook).
 */
export async function cancelPendingFollowupsAdmin(
  tenantId: string,
  contactId: string,
  reason: string,
): Promise<number> {
  return recordCancelPendingFollowupsAdmin(tenantId, contactId, reason);
}

/**
 * Claim-only sweep: suppresses legacy/revoked due rows and claims only
 * currently authorized due rows as status='claimed' (never 'sent').
 */
export async function sweepPendingFollowups(limit = 50): Promise<FollowupSequenceItem[]> {
  const rows = await recordSweepPendingFollowups(limit);
  return rows as unknown as FollowupSequenceItem[];
}

/**
 * Record explicit delivery attempt, confirmed delivery receipt, failure, or
 * late suppression for a claimed follow-up item.
 */
export async function recordFollowupDeliveryOutcome(input: {
  followupId: string;
  claimToken: string;
  outcome: 'attempted' | 'sent' | 'failed' | 'suppressed';
  providerMessageId?: string | null;
  error?: string | null;
}): Promise<FollowupSequenceItem | null> {
  const row = await recordFollowupDeliveryResult(input);
  return (row as unknown as FollowupSequenceItem) ?? null;
}

/**
 * List all follow-up sequence steps for a lead.
 */
export async function listContactFollowups(
  userId: string,
  contactId: string,
): Promise<FollowupSequenceItem[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, tenant_id, contact_id, purpose, step, channel, destination_endpoint,
             consent_grant_id, scheduled_at, status, claimed_at, claim_token,
             delivery_attempt_at, delivered_at, provider_message_id, suppression_reason,
             payload, created_at, updated_at
        from public.followup_sequences
       where contact_id = ${contactId}
       order by step asc, scheduled_at asc
    `;
    return rows as unknown as FollowupSequenceItem[];
  });
}

/**
 * Server/admin version for quote generation & background jobs where session is absent.
 */
export async function scheduleFollowupSequenceAdmin(
  input: ScheduleFollowupInput,
): Promise<FollowupSequenceItem[]> {
  const { tenantId, contactId, channel, step1Iso, step2Iso, payload1, payload2 } =
    buildFollowupSchedule(input);

  const rows = await recordScheduleFollowupsAdmin(
    tenantId,
    contactId,
    step1Iso,
    payload1,
    step2Iso,
    payload2,
    channel,
  );

  return rows as unknown as FollowupSequenceItem[];
}
