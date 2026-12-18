import { withUser, jsonb } from '@/lib/db/client';
import type { RingBehavior, SipCodec, SoundProfile, TelephonyMode } from '@/lib/types';

/**
 * The only values `tenants.reception_mode` may hold (also enforced by the
 * CHECK constraint in migration 0012). Every read/write goes through these
 * helpers so the toggle, agency controls and worker contract cannot drift.
 */
export const RECEPTION_MODES = ['voice_ai', 'human_forward', 'hybrid'] as const;
export type ReceptionMode = (typeof RECEPTION_MODES)[number];

export function isReceptionMode(value: unknown): value is ReceptionMode {
  return typeof value === 'string' && (RECEPTION_MODES as readonly string[]).includes(value);
}

/** Normalizes a stored value; an unknown mode falls back to the safe AI-answers default. */
export function receptionModeOrDefault(value: unknown): ReceptionMode {
  return isReceptionMode(value) ? value : 'voice_ai';
}

/** True when the AI answers inbound calls. `human_forward` tries the owner first. */
export function aiAnswersCalls(mode: ReceptionMode): boolean {
  return mode !== 'human_forward';
}

/** The owner-facing on/off switch maps to exactly two of the three stored modes. */
export function receptionModeForToggle(enabled: boolean): ReceptionMode {
  return enabled ? 'voice_ai' : 'human_forward';
}

/**
 * The number a handoff would actually dial: the explicit transfer target wins,
 * then the owner phone. Invalid numbers are ignored, not passed to the worker.
 */
export function usableHandoffPhone(input: {
  ownerPhone?: string | null;
  transferTargetPhone?: string | null;
}): string | null {
  for (const raw of [input.transferTargetPhone, input.ownerPhone]) {
    const normalized = raw ? normalizeE164(raw) : null;
    if (normalized) return normalized;
  }
  return null;
}

/**
 * Server-side prerequisite for any reception change that can hand a call to a
 * person. Returns a user-facing error, or null when the change is safe.
 *
 * `human_forward` always needs a number: the worker forwards SIP calls before
 * the AI speaks, regardless of `transfer_enabled`. `hybrid` needs one only
 * when the live-transfer tool is armed; otherwise it records a callback.
 */
export function validateReceptionChange(input: {
  mode: ReceptionMode;
  transferEnabled?: boolean;
  ownerPhone?: string | null;
  transferTargetPhone?: string | null;
}): string | null {
  if (input.mode === 'voice_ai') return null;
  if (input.mode === 'hybrid' && input.transferEnabled === false) return null;
  if (usableHandoffPhone(input)) return null;
  return input.mode === 'human_forward'
    ? 'Add an owner phone number before turning the AI receptionist off. Without it the call cannot be handed to you.'
    : 'Add an owner phone number before enabling live transfer, or turn live transfer off.';
}

/**
 * Real PostgreSQL telephony, DID inventory, owner call-transfer policy,
 * call transfer audit log, and sound profile persistence.
 *
 * Every function runs through `withUser()` (`omni_app` + RLS). Never touches
 * the owner pool — preserves the `rls-contract.test.ts` allowlist invariant.
 */

export interface TransferConditions {
  on_human_request: boolean;
  on_emergency: boolean;
  on_after_hours: boolean;
  min_value_dkk: number;
}

export const DEFAULT_TRANSFER_CONDITIONS: TransferConditions = {
  on_human_request: true,
  on_emergency: true,
  on_after_hours: false,
  min_value_dkk: 100_000,
};

export const DEFAULT_SOUND_PROFILE: SoundProfile = {
  voiceModel: 'google-leda',
  telephonyEq: 'warm-mid',
  speechRate: 1.0,
  vadThreshold: 65,
  bargeInSensitivity: 85,
  gainDb: -2.0,
  comfortNoise: true,
  fillersDa: true,
};

export interface TelephonyNumberRow {
  id: string;
  e164: string;
  country: string;
  label: string;
  provider: string;
  carrier: string;
  tenant_id: string | null;
  tenant_name: string | null;
  tenant_slug: string | null;
  mode: TelephonyMode;
  ring_behavior: RingBehavior;
  codec: SipCodec;
  sample_rate: number;
  status: 'active' | 'paused' | 'pool';
  sip_trunk_host: string;
  sip_trunk_id: string | null;
  sip_dispatch_rule_id: string | null;
  monthly_cost_dkk: number;
  calls_24h: number;
  last_call_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CallTransferRow {
  id: string;
  tenant_id: string;
  call_log_id: string | null;
  contact_id: string | null;
  room_name: string;
  participant_identity: string | null;
  target_phone: string;
  initiated_by: 'ai_agent' | 'agency_operator' | 'client_owner' | 'human_forward';
  reason: string;
  status: 'initiated' | 'confirmed' | 'failed' | 'fallback_callback';
  detail: string;
  created_at: string;
}

export interface TenantTelephonyConfig {
  tenantId: string;
  status: string;
  receptionMode: 'voice_ai' | 'human_forward' | 'hybrid';
  telephonyMode: 'zero_cost_webrtc' | 'paid_sip_trunk';
  flynumberDid: string | null;
  ownerPhone: string;
  transferEnabled: boolean;
  transferTargetPhone: string | null;
  transferConditions: TransferConditions;
  recordCalls: boolean;
}

export interface LiveCallSessionRow {
  id: string;
  tenant_id: string;
  tenant_name: string;
  contact_id: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  room_name: string;
  channel: string;
  status: string;
  duration_seconds: number;
  summary: string | null;
  created_at: string;
  updated_at: string;
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string') {
    try {
      return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
    } catch {
      return fallback;
    }
  }
  if (typeof raw === 'object') {
    return { ...fallback, ...(raw as Partial<T>) };
  }
  return fallback;
}

export function normalizeE164(raw: string): string | null {
  const cleaned = raw.trim().replace(/^00/, '+');
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 8) return `+45${digits}`;
  if (digits.length < 7 || digits.length > 15) return null;
  return `+${digits}`;
}

export async function listTelephonyNumbersDb(userId: string): Promise<TelephonyNumberRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select
        n.id, n.e164, n.country, n.label, n.provider, n.carrier,
        n.tenant_id, t.name as tenant_name, t.slug as tenant_slug,
        n.mode, n.ring_behavior, n.codec, n.sample_rate, n.status,
        n.sip_trunk_host, n.sip_trunk_id, n.sip_dispatch_rule_id,
        n.monthly_cost_dkk, n.created_at, n.updated_at,
        coalesce((
          select count(*)::int from public.call_logs cl
          where cl.tenant_id = n.tenant_id and cl.created_at >= now() - interval '24 hours'
        ), 0) as calls_24h,
        (
          select max(cl.created_at) from public.call_logs cl
          where cl.tenant_id = n.tenant_id
        ) as last_call_at
      from public.telephony_numbers n
      left join public.tenants t on t.id = n.tenant_id
      order by n.status asc, n.created_at desc
    `;
    return rows as unknown as TelephonyNumberRow[];
  });
}

export async function findTelephonyNumberByE164Db(
  userId: string,
  rawE164: string,
): Promise<TelephonyNumberRow | null> {
  const normalized = normalizeE164(rawE164);
  if (!normalized) return null;
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select
        n.id, n.e164, n.country, n.label, n.provider, n.carrier,
        n.tenant_id, t.name as tenant_name, t.slug as tenant_slug,
        n.mode, n.ring_behavior, n.codec, n.sample_rate, n.status,
        n.sip_trunk_host, n.sip_trunk_id, n.sip_dispatch_rule_id,
        n.monthly_cost_dkk, n.created_at, n.updated_at,
        0::int as calls_24h, null::timestamptz as last_call_at
      from public.telephony_numbers n
      left join public.tenants t on t.id = n.tenant_id
      where n.e164 = ${normalized}
      limit 1
    `;
    return (rows[0] as unknown as TelephonyNumberRow) ?? null;
  });
}

export async function createSimulatedCallSessionDb(
  userId: string,
  input: {
    tenantId: string;
    roomName: string;
    state: string;
    transcriptPreview: string;
  },
): Promise<{ id: string; created_at: string; updated_at: string } | null> {
  const dbStatus =
    input.state === 'connected'
      ? 'in_progress'
      : ['ringing', 'in_progress', 'completed', 'missed'].includes(input.state)
        ? input.state
        : 'in_progress';
  return withUser(userId, async (tx) => {
    const rows = await tx`
      insert into public.call_logs (tenant_id, room_name, channel, status, summary)
      values (
        ${input.tenantId}::uuid,
        ${input.roomName},
        'voice_inbound',
        ${dbStatus}::call_status,
        ${input.transcriptPreview.slice(0, 1000)}
      )
      on conflict (room_name) do update
        set status = excluded.status,
            summary = excluded.summary,
            updated_at = now()
      returning id, created_at, updated_at
    `;
    return (rows[0] as unknown as { id: string; created_at: string; updated_at: string }) ?? null;
  });
}

export async function createTelephonyNumberDb(
  userId: string,
  input: {
    e164: string;
    label: string;
    provider?: string;
    carrier?: string;
    country?: string;
    tenantId?: string | null;
    mode?: TelephonyMode;
    ringBehavior?: RingBehavior;
    codec?: SipCodec;
    monthlyCostDkk?: number;
  },
): Promise<TelephonyNumberRow> {
  const normalized = normalizeE164(input.e164);
  if (!normalized) throw new Error('Enter a valid E.164 phone number such as +4532123456.');
  const mode: TelephonyMode = input.mode ?? 'sip';
  const codec: SipCodec = input.codec ?? (mode === 'webrtc' ? 'OPUS' : 'PCMA');
  const sampleRate = codec === 'OPUS' ? 48000 : codec === 'AMR-WB' ? 16000 : 8000;
  const status = input.tenantId ? 'active' : 'pool';

  return withUser(userId, async (tx) => {
    const rows = await tx`
      insert into public.telephony_numbers (
        e164, country, label, provider, carrier, tenant_id,
        mode, ring_behavior, codec, sample_rate, status, monthly_cost_dkk
      ) values (
        ${normalized}, ${input.country ?? 'DK'}, ${input.label.trim().slice(0, 120)},
        ${input.provider ?? 'FlyNumber'}, ${input.carrier ?? 'TDC Business'},
        ${input.tenantId ?? null}::uuid, ${mode}, ${input.ringBehavior ?? 'one-ring'},
        ${codec}, ${sampleRate}, ${status}, ${input.monthlyCostDkk ?? 25}
      )
      returning id
    `;
    const id = rows[0].id as string;

    if (input.tenantId) {
      await tx`
        update public.telephony_numbers
           set tenant_id = null, status = 'pool', updated_at = now()
         where tenant_id = ${input.tenantId}::uuid and id <> ${id}::uuid
      `;
      await tx`
        update public.tenants
           set flynumber_did = null, updated_at = now()
         where id <> ${input.tenantId}::uuid and flynumber_did = ${normalized}
      `;
      await tx`
        update public.tenants
           set flynumber_did = ${normalized},
               telephony_mode = ${mode === 'sip' ? 'paid_sip_trunk' : 'zero_cost_webrtc'}::telephony_mode,
               updated_at = now()
         where id = ${input.tenantId}::uuid
      `;
    }

    const fetched = await tx`
      select
        n.id, n.e164, n.country, n.label, n.provider, n.carrier,
        n.tenant_id, t.name as tenant_name, t.slug as tenant_slug,
        n.mode, n.ring_behavior, n.codec, n.sample_rate, n.status,
        n.sip_trunk_host, n.sip_trunk_id, n.sip_dispatch_rule_id,
        n.monthly_cost_dkk, n.created_at, n.updated_at,
        0::int as calls_24h, null::timestamptz as last_call_at
      from public.telephony_numbers n
      left join public.tenants t on t.id = n.tenant_id
      where n.id = ${id}::uuid
    `;
    return fetched[0] as unknown as TelephonyNumberRow;
  });
}

export async function updateTelephonyNumberDb(
  userId: string,
  id: string,
  patch: {
    label?: string;
    tenantId?: string | null; // undefined = leave unchanged, null = unassign
    mode?: TelephonyMode;
    ringBehavior?: RingBehavior;
    codec?: SipCodec;
    status?: 'active' | 'paused' | 'pool';
    sipTrunkId?: string | null;
    sipDispatchRuleId?: string | null;
  },
): Promise<TelephonyNumberRow | null> {
  return withUser(userId, async (tx) => {
    const existingRows = await tx`
      select id, e164, tenant_id, mode, codec, sample_rate, status
      from public.telephony_numbers
      where id = ${id}::uuid
      for update
    `;
    const current = existingRows[0] as
      | { id: string; e164: string; tenant_id: string | null; mode: TelephonyMode; codec: SipCodec; sample_rate: number; status: string }
      | undefined;
    if (!current) return null;

    const nextMode = patch.mode ?? current.mode;
    const nextCodec = patch.codec ?? (patch.mode ? (nextMode === 'webrtc' ? 'OPUS' : 'PCMA') : current.codec);
    const nextSampleRate = nextCodec === 'OPUS' ? 48000 : nextCodec === 'AMR-WB' ? 16000 : 8000;
    const returningToPool = patch.status === 'pool' && patch.tenantId === undefined;
    const tenantChanged = patch.tenantId !== undefined || returningToPool;
    const nextTenantId = returningToPool ? null : patch.tenantId !== undefined ? patch.tenantId : current.tenant_id;
    const nextStatus = patch.status ?? (tenantChanged ? (nextTenantId ? 'active' : 'pool') : current.status);

    await tx`
      update public.telephony_numbers
         set label = coalesce(${patch.label ?? null}, label),
             tenant_id = ${nextTenantId}::uuid,
             mode = ${nextMode},
             ring_behavior = coalesce(${patch.ringBehavior ?? null}, ring_behavior),
             codec = ${nextCodec},
             sample_rate = ${nextSampleRate},
             status = ${nextStatus},
             sip_trunk_id = coalesce(${patch.sipTrunkId ?? null}, sip_trunk_id),
             sip_dispatch_rule_id = coalesce(${patch.sipDispatchRuleId ?? null}, sip_dispatch_rule_id),
             updated_at = now()
       where id = ${id}::uuid
    `;

    // Sync tenants.flynumber_did and other DID rows atomically when assignment or mode changes
    if (tenantChanged && current.tenant_id && current.tenant_id !== nextTenantId) {
      await tx`
        update public.tenants
           set flynumber_did = null, updated_at = now()
         where id = ${current.tenant_id}::uuid and flynumber_did = ${current.e164}
      `;
    }
    if (nextTenantId) {
      await tx`
        update public.telephony_numbers
           set tenant_id = null, status = 'pool', updated_at = now()
         where tenant_id = ${nextTenantId}::uuid and id <> ${id}::uuid
      `;
      await tx`
        update public.tenants
           set flynumber_did = null, updated_at = now()
         where id <> ${nextTenantId}::uuid and flynumber_did = ${current.e164}
      `;
      await tx`
        update public.tenants
           set flynumber_did = ${current.e164},
               telephony_mode = ${nextMode === 'sip' ? 'paid_sip_trunk' : 'zero_cost_webrtc'}::telephony_mode,
               updated_at = now()
         where id = ${nextTenantId}::uuid
      `;
    }

    const fetched = await tx`
      select
        n.id, n.e164, n.country, n.label, n.provider, n.carrier,
        n.tenant_id, t.name as tenant_name, t.slug as tenant_slug,
        n.mode, n.ring_behavior, n.codec, n.sample_rate, n.status,
        n.sip_trunk_host, n.sip_trunk_id, n.sip_dispatch_rule_id,
        n.monthly_cost_dkk, n.created_at, n.updated_at,
        coalesce((
          select count(*)::int from public.call_logs cl
          where cl.tenant_id = n.tenant_id and cl.created_at >= now() - interval '24 hours'
        ), 0) as calls_24h,
        (
          select max(cl.created_at) from public.call_logs cl
          where cl.tenant_id = n.tenant_id
        ) as last_call_at
      from public.telephony_numbers n
      left join public.tenants t on t.id = n.tenant_id
      where n.id = ${id}::uuid
    `;
    return (fetched[0] as unknown as TelephonyNumberRow) ?? null;
  });
}

export async function getTenantTelephonyConfig(
  userId: string,
  tenantId: string,
): Promise<TenantTelephonyConfig | null> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, status, reception_mode, telephony_mode::text as telephony_mode,
             flynumber_did, owner_phone,
             coalesce(transfer_enabled, true) as transfer_enabled,
             transfer_target_phone,
             transfer_conditions,
             coalesce(record_calls, true) as record_calls
      from public.tenants
      where id = ${tenantId}::uuid
      limit 1
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      tenantId: String(row.id),
      status: String(row.status),
      receptionMode: (row.reception_mode as 'voice_ai' | 'human_forward' | 'hybrid') || 'voice_ai',
      telephonyMode: (row.telephony_mode as 'zero_cost_webrtc' | 'paid_sip_trunk') || 'zero_cost_webrtc',
      flynumberDid: (row.flynumber_did as string | null) ?? null,
      ownerPhone: String(row.owner_phone ?? ''),
      transferEnabled: Boolean(row.transfer_enabled),
      transferTargetPhone: (row.transfer_target_phone as string | null) ?? null,
      transferConditions: parseJson<TransferConditions>(row.transfer_conditions, DEFAULT_TRANSFER_CONDITIONS),
      recordCalls: Boolean(row.record_calls),
    };
  });
}

export interface ReceptionModeChange {
  previousMode: ReceptionMode;
  mode: ReceptionMode;
  changed: boolean;
  workspaceType: string;
}

/**
 * Single owner-aware write for the AI-receptionist on/off toggle.
 *
 * Locks the tenant row, re-validates the stored mode and the handoff phone
 * inside the transaction (never trusting the rendered page), and returns the
 * transition so the caller can report what actually changed. Applies to the
 * next inbound call: the worker resolves the tenant once when a call starts.
 */
export async function setTenantReceptionModeDb(
  userId: string,
  tenantId: string,
  enabled: boolean,
  options: {
    requireDemoWorkspace?: boolean;
    /** Re-check that the caller owns this tenant (real owner path, not agency). */
    requireOwnerTenant?: boolean;
    /** Optional new handoff number, written together with a handoff-capable mode. */
    handoffPhone?: string;
  } = {},
): Promise<ReceptionModeChange> {
  const mode = receptionModeForToggle(enabled);
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, reception_mode, owner_phone, transfer_target_phone,
             coalesce(transfer_enabled, true) as transfer_enabled, workspace_type
      from public.tenants
      where id = ${tenantId}::uuid
      for update
    `;
    const row = rows[0];
    if (!row) throw new Error('Workspace not found.');
    const workspaceType = String(row.workspace_type ?? '');
    if (options.requireDemoWorkspace && workspaceType !== 'demo') {
      throw new Error('The preview toggle is only available for demo workspaces.');
    }
    if (options.requireOwnerTenant) {
      const owned = await tx`select is_tenant_owner(${tenantId}::uuid) as ok`;
      if (!owned[0]?.ok) throw new Error('Only the workspace owner can change the receptionist.');
    }
    const previousMode = row.reception_mode;
    if (!isReceptionMode(previousMode)) {
      throw new Error('This workspace has an unknown reception mode. Fix it in agency controls first.');
    }
    // A handoff number can only be written while the resulting mode can hand a
    // call to a person; the migration enforces the same rule in the trigger.
    const nextHandoffPhone =
      options.handoffPhone !== undefined && mode !== 'voice_ai' ? options.handoffPhone : null;
    const problem = validateReceptionChange({
      mode,
      transferEnabled: enabled ? Boolean(row.transfer_enabled) : true,
      ownerPhone: (row.owner_phone as string | null) ?? null,
      transferTargetPhone: nextHandoffPhone ?? ((row.transfer_target_phone as string | null) ?? null),
    });
    if (problem) throw new Error(problem);
    const handoffChanged =
      nextHandoffPhone !== null && nextHandoffPhone !== ((row.transfer_target_phone as string | null) ?? null);
    if (previousMode === mode && !handoffChanged) {
      return { previousMode, mode, changed: false, workspaceType };
    }
    const updated = handoffChanged
      ? await tx`
          update public.tenants
             set reception_mode = ${mode},
                 transfer_target_phone = ${nextHandoffPhone},
                 updated_at = now()
           where id = ${tenantId}::uuid
          returning reception_mode
        `
      : await tx`
          update public.tenants
             set reception_mode = ${mode},
                 updated_at = now()
           where id = ${tenantId}::uuid
          returning reception_mode
        `;
    return {
      previousMode,
      mode: receptionModeOrDefault(updated[0]?.reception_mode),
      changed: true,
      workspaceType,
    };
  });
}

export async function updateTenantTelephonyConfig(
  userId: string,
  tenantId: string,
  input: {
    status?: 'active' | 'paused' | 'suspended';
    receptionMode: 'voice_ai' | 'human_forward' | 'hybrid';
    telephonyMode: 'zero_cost_webrtc' | 'paid_sip_trunk';
    flynumberDid: string | null;
    transferEnabled: boolean;
    transferTargetPhone: string | null;
    transferConditions: TransferConditions;
    recordCalls: boolean;
  },
): Promise<void> {
  await withUser(userId, async (tx) => {
    const rows = await tx`
      update public.tenants
         set status = coalesce(${input.status ?? null}, status),
             reception_mode = ${input.receptionMode},
             telephony_mode = ${input.telephonyMode}::telephony_mode,
             flynumber_did = ${input.flynumberDid},
             transfer_enabled = ${input.transferEnabled},
             transfer_target_phone = ${input.transferTargetPhone},
             transfer_conditions = ${jsonb(input.transferConditions)}::jsonb,
             record_calls = ${input.recordCalls},
             updated_at = now()
       where id = ${tenantId}::uuid
      returning id, name
    `;
    if (!rows[0]) throw new Error('Workspace not found.');

    if (input.status && input.status !== 'active') {
      await tx`
        delete from public.sessions
        where user_id in (select user_id from public.tenant_members where tenant_id = ${tenantId}::uuid)
      `;
    }

    // Release previous DIDs belonging to this tenant and claim the new DID if set
    await tx`
      update public.telephony_numbers
         set tenant_id = null, status = 'pool', updated_at = now()
       where tenant_id = ${tenantId}::uuid
         and (${input.flynumberDid}::text is null or e164 <> ${input.flynumberDid})
    `;

    if (input.flynumberDid) {
      await tx`
        update public.tenants
           set flynumber_did = null, updated_at = now()
         where id <> ${tenantId}::uuid and flynumber_did = ${input.flynumberDid}
      `;
      await tx`
        insert into public.telephony_numbers (e164, label, tenant_id, mode, status)
        values (
          ${input.flynumberDid},
          ${`${String(rows[0].name)} · Primary DID`},
          ${tenantId}::uuid,
          ${input.telephonyMode === 'paid_sip_trunk' ? 'sip' : 'webrtc'},
          ${(input.status ?? 'active') === 'active' ? 'active' : 'paused'}
        )
        on conflict (e164) do update
          set tenant_id = excluded.tenant_id,
              mode = excluded.mode,
              status = excluded.status,
              updated_at = now()
      `;
    }
  });
}

export async function listRealCallSessions(
  userId: string,
  options: { tenantId?: string; limit?: number } = {},
): Promise<LiveCallSessionRow[]> {
  const limit = Math.max(1, Math.min(50, options.limit ?? 20));
  return withUser(userId, async (tx) => {
    const rows = options.tenantId
      ? await tx`
          select cl.id, cl.tenant_id, t.name as tenant_name, cl.contact_id,
                 c.full_name as contact_name, c.phone_number as contact_phone,
                 cl.room_name, cl.channel, cl.status::text as status,
                 cl.duration_seconds, cl.summary, cl.created_at, cl.updated_at
          from public.call_logs cl
          join public.tenants t on t.id = cl.tenant_id
          left join public.contacts c on c.id = cl.contact_id
          where cl.tenant_id = ${options.tenantId}::uuid
          order by cl.created_at desc
          limit ${limit}
        `
      : await tx`
          select cl.id, cl.tenant_id, t.name as tenant_name, cl.contact_id,
                 c.full_name as contact_name, c.phone_number as contact_phone,
                 cl.room_name, cl.channel, cl.status::text as status,
                 cl.duration_seconds, cl.summary, cl.created_at, cl.updated_at
          from public.call_logs cl
          join public.tenants t on t.id = cl.tenant_id
          left join public.contacts c on c.id = cl.contact_id
          order by cl.created_at desc
          limit ${limit}
        `;
    return rows as unknown as LiveCallSessionRow[];
  });
}

export async function listCallTransfers(
  userId: string,
  tenantId?: string,
  limit = 20,
): Promise<CallTransferRow[]> {
  const safeLimit = Math.max(1, Math.min(100, limit));
  return withUser(userId, async (tx) => {
    const rows = tenantId
      ? await tx`
          select id, tenant_id, call_log_id, contact_id, room_name, participant_identity,
                 target_phone, initiated_by, reason, status, detail, created_at
          from public.call_transfers
          where tenant_id = ${tenantId}::uuid
          order by created_at desc
          limit ${safeLimit}
        `
      : await tx`
          select id, tenant_id, call_log_id, contact_id, room_name, participant_identity,
                 target_phone, initiated_by, reason, status, detail, created_at
          from public.call_transfers
          order by created_at desc
          limit ${safeLimit}
        `;
    return rows as unknown as CallTransferRow[];
  });
}

export async function recordCallTransferDb(
  userId: string,
  input: {
    tenantId: string;
    callLogId?: string | null;
    contactId?: string | null;
    roomName: string;
    participantIdentity?: string | null;
    targetPhone: string;
    initiatedBy: 'ai_agent' | 'agency_operator' | 'client_owner' | 'human_forward';
    reason: string;
    status: 'initiated' | 'confirmed' | 'failed' | 'fallback_callback';
    detail: string;
  },
): Promise<CallTransferRow> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      insert into public.call_transfers (
        tenant_id, call_log_id, contact_id, room_name, participant_identity,
        target_phone, initiated_by, reason, status, detail
      ) values (
        ${input.tenantId}::uuid, ${input.callLogId ?? null}::uuid, ${input.contactId ?? null}::uuid,
        ${input.roomName}, ${input.participantIdentity ?? null},
        ${input.targetPhone}, ${input.initiatedBy}, ${input.reason.slice(0, 80)},
        ${input.status}, ${input.detail.slice(0, 1000)}
      )
      returning id, tenant_id, call_log_id, contact_id, room_name, participant_identity,
                target_phone, initiated_by, reason, status, detail, created_at
    `;
    return rows[0] as unknown as CallTransferRow;
  });
}

export async function getTenantSoundProfileDb(
  userId: string,
  tenantId: string,
): Promise<SoundProfile> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select sound_profile, voice_id
      from public.tenant_agent_config
      where tenant_id = ${tenantId}::uuid
      limit 1
    `;
    if (!rows[0]) return DEFAULT_SOUND_PROFILE;
    return parseJson<SoundProfile>(rows[0].sound_profile, DEFAULT_SOUND_PROFILE);
  });
}

const VOICE_MODEL_TO_ID: Record<string, string> = {
  'google-leda': 'google:da-DK-Chirp3-HD-Leda',
  'google-orus': 'google:da-DK-Chirp3-HD-Orus',
  'google-aoede': 'google:en-US-Chirp3-HD-Aoede',
  'azure-christel': 'azure:da-DK-ChristelNeural',
  'azure-jeppe': 'azure:da-DK-JeppeNeural',
  'azure-sofie': 'azure:da-DK-SofieNeural',
  'elevenlabs-turbo-da': 'cartesia/sonic-3',
};

export async function saveTenantSoundProfileDb(
  userId: string,
  tenantId: string,
  profile: SoundProfile,
): Promise<boolean> {
  const voiceId = VOICE_MODEL_TO_ID[profile.voiceModel] ?? 'google:da-DK-Chirp3-HD-Leda';
  return withUser(userId, async (tx) => {
    const rows = await tx`
      update public.tenant_agent_config
         set sound_profile = ${jsonb(profile as unknown as Record<string, unknown>)}::jsonb,
             voice_id = ${voiceId},
             updated_by = ${userId}::uuid,
             updated_at = now()
       where tenant_id = ${tenantId}::uuid
      returning tenant_id
    `;
    return rows.length > 0;
  });
}
