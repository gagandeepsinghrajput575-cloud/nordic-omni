import { createHash } from 'node:crypto';
import { customerCategories, type CustomerFact } from '../ai/retrieval';
import type postgres from 'postgres';
import { adminSql, jsonb, withPublicContact } from '@/lib/db/client';
import type { CatalogItem } from '@/lib/estimation';

export interface ChatContactContext {
  contact: {
    id: string;
    tenant_id: string;
    full_name: string | null;
    phone_number: string | null;
    email: string | null;
    preferred_language: string;
    pipeline_stage: string;
    lead_score: number;
    estimated_value_dkk: number;
    ai_auto_reply_enabled: boolean;
    shared_memory_summary: string;
  };
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    reception_mode: string;
    default_language: string;
    owner_name: string;
    owner_phone: string;
    owner_email: string;
    business_hours: Record<string, unknown>;
    pricing_catalog: CatalogItem[];
    active_broadcast_message: string | null;
  };
  agent: {
    customer_system_prompt: string;
    escalation_policy: Record<string, unknown>;
  };
  knowledge: string;
  customerFacts?: CustomerFact[];
}

export interface ChatMessageRow {
  id: string;
  channel: string;
  direction: 'inbound' | 'outbound' | 'system';
  sender: 'customer' | 'ai' | 'owner' | 'system';
  content: string;
  created_at: string;
}

export async function loadChatContext(contactId: string): Promise<ChatContactContext | null> {
  return withPublicContact(contactId, async (tx) => {
    const rows = await tx`
      select
        c.id, c.tenant_id, c.full_name, c.phone_number, c.email,
        c.preferred_language, c.pipeline_stage::text as pipeline_stage,
        c.lead_score, c.estimated_value_dkk::float as estimated_value_dkk,
        (c.ai_auto_reply_enabled and t.ai_auto_reply_default) as ai_auto_reply_enabled, c.shared_memory_summary,
        t.name, t.slug, t.status, t.reception_mode, t.default_language::text as default_language,
        t.owner_name, t.owner_phone, t.owner_email, t.business_hours,
        t.pricing_catalog, t.active_broadcast_message,
        coalesce(cfg.customer_system_prompt, '') as customer_system_prompt,
        coalesce(cfg.escalation_policy, '{}'::jsonb) as escalation_policy
      from contacts c
      join tenants t on t.id = c.tenant_id
      left join tenant_agent_config cfg on cfg.tenant_id = t.id
      where c.id = ${contactId} and c.tenant_id = t.id
      limit 1
    `;
    const row = rows[0];
    if (!row) return null;

    const customerFacts = await tx<CustomerFact[]>`
      select title, content, category from knowledge_items
      where tenant_id = ${row.tenant_id} and is_active = true
        and category in ${tx([...customerCategories])}
      order by priority desc, category, title, id
    `;

  return {
    contact: {
      id: row.id as string,
      tenant_id: row.tenant_id as string,
      full_name: (row.full_name as string | null) ?? null,
      phone_number: (row.phone_number as string | null) ?? null,
      email: (row.email as string | null) ?? null,
      preferred_language: (row.preferred_language as string) ?? 'da',
      pipeline_stage: row.pipeline_stage as string,
      lead_score: Number(row.lead_score ?? 50),
      estimated_value_dkk: Number(row.estimated_value_dkk ?? 0),
      ai_auto_reply_enabled: Boolean(row.ai_auto_reply_enabled),
      shared_memory_summary: (row.shared_memory_summary as string) ?? '',
    },
    tenant: {
      id: row.tenant_id as string,
      name: row.name as string,
      slug: row.slug as string,
      status: row.status as string,
      reception_mode: row.reception_mode as string,
      default_language: row.default_language as string,
      owner_name: row.owner_name as string,
      owner_phone: row.owner_phone as string,
      owner_email: row.owner_email as string,
      business_hours: (row.business_hours as Record<string, unknown>) ?? {},
      pricing_catalog: (row.pricing_catalog as CatalogItem[]) ?? [],
      active_broadcast_message: (row.active_broadcast_message as string | null) ?? null,
    },
    agent: {
      customer_system_prompt: (row.customer_system_prompt as string) ?? '',
      escalation_policy: (row.escalation_policy as Record<string, unknown>) ?? {},
    },
    knowledge: '',
    customerFacts: customerFacts.map(row => {
      const prefix = row.category === 'owner_preference' ? '[Owner Rule] '
        : row.category === 'researched_resource' ? '[Researched Resource] ' : '';
      return { ...row, title: prefix + row.title };
    }),
    };
  });
}

export async function loadChatMessages(
  tenantId: string,
  contactId: string,
  limit = 12,
): Promise<ChatMessageRow[]> {
  return withPublicContact(contactId, async (tx) => {
    const rows = await tx`
      select id, channel::text as channel, direction, sender, content, created_at
      from (
        select id, channel, direction, sender, content, created_at
        from messages
        where tenant_id = ${tenantId} and contact_id = ${contactId}
        order by created_at desc
        limit ${Math.max(1, Math.min(100, Math.trunc(limit)))}
      ) recent
      order by created_at asc
    `;
    return rows as unknown as ChatMessageRow[];
  });
}

export async function appendChatMessage({
  tenantId,
  contactId,
  channel,
  direction,
  sender,
  content,
  metadata = {},
}: {
  tenantId: string;
  contactId: string;
  channel: 'web_chat' | 'voice_inbound' | 'voice_instant_webrtc';
  direction: 'inbound' | 'outbound' | 'system';
  sender: 'customer' | 'ai' | 'owner' | 'system';
  content: string;
  metadata?: Record<string, unknown>;
}): Promise<{ id: string; created_at: string }> {
  return withPublicContact(contactId, async (tx) => {
    const rows = await tx`
      insert into messages
        (tenant_id, contact_id, channel, direction, sender, content, metadata)
      values (
        ${tenantId}, ${contactId}, ${channel}::channel_type,
        ${direction}, ${sender}, ${content.slice(0, 8000)},
        ${jsonb(metadata as postgres.JSONValue)}::jsonb
      )
      returning id, created_at
    `;
    return rows[0] as unknown as { id: string; created_at: string };
  });
}

export async function mergeContactMemory(
  tenantId: string,
  contactId: string,
  memoryUpdate: string | null,
): Promise<void> {
  const clean = (memoryUpdate || '').trim().slice(0, 700);
  if (!clean) return;
  await withPublicContact(contactId, async (tx) => {
    await tx`
      update contacts
         set shared_memory_summary = case
               when position(${clean}::text in coalesce(shared_memory_summary, '')) > 0
                 then shared_memory_summary
               else right(
                 concat_ws(E'\n', nullif(shared_memory_summary, ''), ${clean}::text),
                 12000
               )
             end,
             updated_at = now()
       where id = ${contactId} and tenant_id = ${tenantId}
    `;
  });
}

export async function updateChatContactState(
  tenantId: string,
  contactId: string,
  stage: string | null,
  leadScore: number | null,
): Promise<void> {
  const allowed = new Set([
    'new_lead',
    'contacted',
    'qualified',
    'dire_escalated',
    'closed_won',
    'closed_lost',
  ]);
  const validStage = stage && allowed.has(stage) ? stage : null;
  const score = leadScore === null ? null : Math.max(0, Math.min(100, Math.round(leadScore)));
  if (!validStage && score === null) return;

  await withPublicContact(contactId, async (tx) => {
    if (!validStage) {
      await tx`
        update contacts
           set lead_score = coalesce(${score}, lead_score),
               updated_at = now()
         where id = ${contactId} and tenant_id = ${tenantId}
      `;
      return;
    }
    await tx`
      update contacts
         set pipeline_stage = case
               when pipeline_stage in ('closed_won', 'closed_lost') then pipeline_stage
               when ${validStage}::pipeline_stage = 'dire_escalated' then 'dire_escalated'::pipeline_stage
               when pipeline_stage in ('booked', 'dire_escalated') then pipeline_stage
               when pipeline_stage = 'qualified'
                and ${validStage}::pipeline_stage in ('new_lead', 'contacted') then pipeline_stage
               when pipeline_stage = 'contacted'
                and ${validStage}::pipeline_stage = 'new_lead' then pipeline_stage
               else ${validStage}::pipeline_stage
             end,
             lead_score = coalesce(${score}, lead_score),
             updated_at = now()
       where id = ${contactId} and tenant_id = ${tenantId}
    `;
  });
}

// ---------------------------------------------------------------------------
// Estimate idempotency
//
// A single chat session can ask the same pricing question several times. Each
// turn used to insert a new project_estimates row (and bump the contact's
// headline value), so production saw three identical ranges from three
// re-asks. Estimates written from chat are tagged with a fingerprint of the
// normalized question + resolved scope; an identical re-ask inside the reuse
// window resolves to the first row instead of inserting another one.
// ---------------------------------------------------------------------------

export const ESTIMATE_ASK_REUSE_WINDOW_MINUTES = 10;

export function estimateAskMarker(fingerprint: string): string {
  return `[ask:${fingerprint}]`;
}

/**
 * Normalizes a customer question so casing, punctuation and word order do not
 * create a "new" question. Numbers and units survive, so a changed scope still
 * produces a different fingerprint.
 */
export function normalizeEstimateAsk(text: string): string {
  const normalized = String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  if (!normalized) return '';
  return normalized.split(' ').sort().join(' ');
}

export function estimateAskFingerprint(
  text: string,
  scope: { squareMeters?: number | null } = {},
): string {
  const squareMeters =
    typeof scope.squareMeters === 'number' && Number.isFinite(scope.squareMeters)
      ? (Math.round(scope.squareMeters * 100) / 100).toFixed(2)
      : '';
  const payload = [normalizeEstimateAsk(text), squareMeters ? `m2:${squareMeters}` : '']
    .filter(Boolean)
    .join('|');
  return createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

export interface ReusableChatEstimate {
  id: string;
  projectType: string;
  minimum: number;
  maximum: number;
  midpoint: number;
  squareMeters: number | null;
  estimatedHoursMin: number | null;
  estimatedHoursMax: number | null;
}

/** Finds the estimate recorded for an identical ask inside the reuse window. */
export async function findReusableChatEstimate({
  tenantId,
  contactId,
  fingerprint,
  windowMinutes = ESTIMATE_ASK_REUSE_WINDOW_MINUTES,
}: {
  tenantId: string;
  contactId: string;
  fingerprint: string;
  windowMinutes?: number;
}): Promise<ReusableChatEstimate | null> {
  const marker = estimateAskMarker(fingerprint);
  const minutes = Math.max(1, Math.min(180, Math.trunc(windowMinutes)));
  try {
    const rows = await adminSql`
      select id,
             coalesce(project_type, '') as project_type,
             estimated_min_dkk::float8 as minimum,
             estimated_max_dkk::float8 as maximum,
             estimated_value_dkk::float8 as midpoint,
             square_meters::float8 as square_meters,
             estimated_hours_min::float8 as estimated_hours_min,
             estimated_hours_max::float8 as estimated_hours_max
        from public.project_estimates
       where tenant_id = ${tenantId}::uuid
         and contact_id = ${contactId}::uuid
         and coalesce(followup_notes, '') like ${`%${marker}%`}
         and created_at >= now() - (${minutes}::int * interval '1 minute')
       order by created_at desc
       limit 1
    `;
    const row = rows[0];
    if (!row) return null;
    return {
      id: String(row.id),
      projectType: String(row.project_type ?? ''),
      minimum: Number(row.minimum ?? 0),
      maximum: Number(row.maximum ?? 0),
      midpoint: Number(row.midpoint ?? 0),
      squareMeters: row.square_meters == null ? null : Number(row.square_meters),
      estimatedHoursMin:
        row.estimated_hours_min == null ? null : Number(row.estimated_hours_min),
      estimatedHoursMax:
        row.estimated_hours_max == null ? null : Number(row.estimated_hours_max),
    };
  } catch {
    // Older schemas may lack the duration columns; idempotency is best-effort
    // and must never fail the customer turn.
    return null;
  }
}

/** Tags an estimate with the fingerprint of the ask that produced it. */
export async function tagChatEstimateAsk({
  tenantId,
  contactId,
  estimateId,
  fingerprint,
}: {
  tenantId: string;
  contactId: string;
  estimateId: string;
  fingerprint: string;
}): Promise<void> {
  const marker = estimateAskMarker(fingerprint);
  await adminSql`
    update public.project_estimates
       set followup_notes = left(
             case
               when position(${marker} in coalesce(followup_notes, '')) > 0 then followup_notes
               else concat_ws(E'\n', nullif(followup_notes, ''), ${marker}::text)
             end,
             4000
           )
     where id = ${estimateId}::uuid
       and tenant_id = ${tenantId}::uuid
       and contact_id = ${contactId}::uuid
  `;
}

/**
 * Guarantees that a recorded estimate has a calculation snapshot. Unit
 * economics already writes one; the legacy catalog fallback did not, which is
 * how a range could be shown while calculation_id stayed NULL. A minimal
 * snapshot is written from the stored range when one is missing.
 */
export async function ensureChatEstimateCalculation({
  tenantId,
  contactId,
  estimateId,
  projectType,
  scopeDetails,
  squareMeters,
  minimumIncVatDkk,
  maximumIncVatDkk,
  midpointIncVatDkk,
  estimatedHoursMin,
  estimatedHoursMax,
}: {
  tenantId: string;
  contactId: string;
  estimateId: string;
  projectType: string;
  scopeDetails: string;
  squareMeters: number | null;
  minimumIncVatDkk: number;
  maximumIncVatDkk: number;
  midpointIncVatDkk: number;
  estimatedHoursMin?: number | null;
  estimatedHoursMax?: number | null;
}): Promise<string | null> {
  try {
    return await adminSql.begin(async (tx) => {
      const [estimate] = await tx`
        select calculation_id
          from public.project_estimates
         where id = ${estimateId}::uuid
           and tenant_id = ${tenantId}::uuid
           and contact_id = ${contactId}::uuid
         limit 1
      `;
      if (!estimate) return null;
      if (estimate.calculation_id) return String(estimate.calculation_id);

      const [calculation] = await tx`
        insert into public.quote_calculations (
          tenant_id, estimate_id, engine_version, inputs_json, line_items_json,
          quoted_inc_vat_min_dkk, quoted_inc_vat_max_dkk,
          estimated_hours_min, estimated_hours_max
        ) values (
          ${tenantId}::uuid, ${estimateId}::uuid, 'catalog-v1',
          ${tx.json({ projectType, scopeDetails, squareMeters })}::jsonb,
          '[]'::jsonb,
          ${minimumIncVatDkk}, ${maximumIncVatDkk},
          ${estimatedHoursMin ?? 0}, ${estimatedHoursMax ?? 0}
        )
        returning id
      `;
      if (!calculation?.id) return null;
      await tx`
        update public.project_estimates
           set calculation_id = ${calculation.id}
         where id = ${estimateId}::uuid
           and tenant_id = ${tenantId}::uuid
           and contact_id = ${contactId}::uuid
      `;
      return String(calculation.id);
    });
  } catch {
    return null;
  }
}
