import { cache } from 'react';
import { withPublicContact, withUser } from '@/lib/db/client';

/**
 * Read queries. Every one runs inside withUser(), which sets `app.user_id` so
 * Row Level Security decides what is visible. No query here filters by tenant
 * manually — RLS is the authority, which is why a client can never widen scope.
 */

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
  default_language: string;
  contact_count: number;
  pipeline_dkk: number;
  call_count: number;
  open_dire: number;
  flynumber_did: string | null;
  reception_mode: string;
  workspace_type: 'demo' | 'client';
}

export async function listTenants(userId: string): Promise<TenantSummary[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select
        t.id,
        t.name,
        t.slug,
        t.status,
        t.workspace_type,
        t.reception_mode,
        t.flynumber_did,
        t.default_language::text as default_language,
        coalesce(c.contact_count, 0)::int as contact_count,
        coalesce(c.pipeline_dkk, 0)::float as pipeline_dkk,
        coalesce(cl.call_count, 0)::int as call_count,
        coalesce(e.open_dire, 0)::int as open_dire
      from tenants t
      left join (
        select
          tenant_id,
          count(*)::int as contact_count,
          coalesce(sum(estimated_value_dkk) filter (where pipeline_stage <> 'closed_lost'), 0)::float as pipeline_dkk
        from contacts
        group by tenant_id
      ) c on c.tenant_id = t.id
      left join (
        select tenant_id, count(*)::int as call_count
        from call_logs
        group by tenant_id
      ) cl on cl.tenant_id = t.id
      left join (
        select tenant_id, count(*)::int as open_dire
        from conversation_escalations
        where status <> 'resolved' and urgency >= 4
        group by tenant_id
      ) e on e.tenant_id = t.id
      where t.slug !~ '^test-[ab]-[0-9a-f]{8}$'
      order by t.name
    `;
    return rows as unknown as TenantSummary[];
  });
}

export interface TenantFacts {
  id: string;
  name: string;
  slug: string;
  owner_name: string;
  owner_phone: string;
  owner_email: string;
  default_language: string;
  telephony_mode: 'zero_cost_webrtc' | 'paid_sip_trunk';
  status: 'active' | 'paused' | 'archived';
  workspace_type: 'demo' | 'client';
  reception_mode: string;
  flynumber_did: string | null;
  active_broadcast_message: string | null;
  business_hours: Record<string, { open: string; close: string; closed: boolean }>;
  pricing_catalog: import('@/lib/estimation').CatalogItem[];
  enabled_features?: string[];
  master_opt_out?: boolean;
  allowed_sender_emails?: string[];
  auto_review_enabled?: boolean;
  google_review_url?: string | null;
}

export const getTenantFacts = cache(async function getTenantFacts(
  userId: string,
  tenantId: string,
): Promise<TenantFacts | null> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, name, slug, owner_name, owner_phone, owner_email,
             default_language::text as default_language, flynumber_did,
             active_broadcast_message, business_hours, pricing_catalog,
             status, workspace_type, reception_mode, telephony_mode::text as telephony_mode,
             enabled_features, master_opt_out, allowed_sender_emails,
             coalesce(auto_review_enabled, false) as auto_review_enabled,
             google_review_url
      from tenants where id = ${tenantId} limit 1
    `;
    return (rows[0] as unknown as TenantFacts) ?? null;
  });
});

export async function updateTenantFeatures(
  userId: string,
  tenantId: string,
  data: {
    enabled_features: string[];
    master_opt_out: boolean;
    allowed_sender_emails: string[];
  }
): Promise<TenantFacts | null> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      update tenants
      set enabled_features = ${JSON.stringify(data.enabled_features)}::jsonb,
          master_opt_out = ${data.master_opt_out},
          allowed_sender_emails = ${JSON.stringify(data.allowed_sender_emails)}::jsonb,
          updated_at = now()
      where id = ${tenantId}
      returning id, name, slug, owner_name, owner_phone, owner_email,
                default_language::text as default_language, flynumber_did,
                active_broadcast_message, business_hours, pricing_catalog,
                status, workspace_type, reception_mode, telephony_mode::text as telephony_mode,
                enabled_features, master_opt_out, allowed_sender_emails, google_review_url
    `;
    return (rows[0] as unknown as TenantFacts) ?? null;
  });
}

export interface ContactRow {
  id: string;
  full_name: string | null;
  phone_number: string | null;
  email: string | null;
  pipeline_stage: string;
  lead_score: number;
  estimated_value_dkk: number;
  ai_auto_reply_enabled: boolean;
  shared_memory_summary: string;
  preferred_language: string;
  sentiment_score: number;
  created_at: string;
  updated_at: string;
}

/**
 * Pipeline value is always derived from the current contact rows, never a
 * stored total: changing a price or adding a contact changes it on the next
 * read. getTenantOverview() applies the same rule in SQL.
 */
export function pipelineValueDkk(
  contacts: ReadonlyArray<Pick<ContactRow, 'estimated_value_dkk' | 'pipeline_stage'>>,
  { excludeClosedLost = false }: { excludeClosedLost?: boolean } = {},
): number {
  return contacts.reduce(
    (sum, contact) =>
      excludeClosedLost && contact.pipeline_stage === 'closed_lost'
        ? sum
        : sum + (contact.estimated_value_dkk || 0),
    0,
  );
}

export async function listContacts(userId: string, tenantId: string, limit = 50): Promise<ContactRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, full_name, phone_number, email, pipeline_stage::text as pipeline_stage,
             lead_score, estimated_value_dkk::float as estimated_value_dkk,
             ai_auto_reply_enabled, shared_memory_summary,
             preferred_language, sentiment_score::float as sentiment_score,
             created_at, updated_at
      from contacts
      where tenant_id = ${tenantId}
      order by updated_at desc
      limit ${limit}
    `;
    return rows as unknown as ContactRow[];
  });
}

export async function searchContacts(
  userId: string,
  tenantId: string,
  query: string
): Promise<ContactRow[]> {
  const pattern = `%${query.trim()}%`;
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, full_name, phone_number, email, pipeline_stage::text as pipeline_stage,
             lead_score, estimated_value_dkk::float as estimated_value_dkk,
             ai_auto_reply_enabled, shared_memory_summary,
             preferred_language, sentiment_score::float as sentiment_score,
             created_at, updated_at
      from contacts
      where tenant_id = ${tenantId}
        and (
          full_name ilike ${pattern}
          or phone_number ilike ${pattern}
          or email ilike ${pattern}
        )
      order by updated_at desc
      limit 5
    `;
    return rows as unknown as ContactRow[];
  });
}

/**
 * One contact, by id. RLS decides whether this caller is even visible, so no
 * tenant filter is written here — a cross-tenant id simply returns null.
 */
export const getContact = cache(async function getContact(
  userId: string,
  contactId: string,
): Promise<ContactRow | null> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, full_name, phone_number, email, pipeline_stage::text as pipeline_stage,
             lead_score, estimated_value_dkk::float as estimated_value_dkk,
             ai_auto_reply_enabled, shared_memory_summary,
             preferred_language, sentiment_score::float as sentiment_score,
             created_at, updated_at
      from contacts
      where id = ${contactId}
      limit 1
    `;
    return (rows[0] as unknown as ContactRow) ?? null;
  });
});

export interface CallLogRow {
  id: string;
  room_name: string;
  status: string;
  created_at: string;
  duration_seconds: number;
  recording_url: string | null;
  recording_status: 'ok' | 'failed' | 'skipped' | null;
  recording_error: string | null;
  recording_bytes: number | null;
  transcript_full: Array<{ role: string; content: string }>;
}

/**
 * Calls for one contact, newest first.
 *
 * `transcript_full` and `recording_url` are the two things that make a voice
 * call reviewable: what was said, and the audio itself. Before this existed the
 * worker wrote neither, so a finished call left no evidence in the portal.
 */
export async function listCallsForContact(
  userId: string,
  contactId: string,
  limit = 10
): Promise<CallLogRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, room_name, status::text as status, created_at, duration_seconds,
             recording_url, recording_status, recording_error,
             recording_bytes::float8 as recording_bytes,
             transcript_full
      from call_logs
      where contact_id = ${contactId}
      order by created_at desc
      limit ${limit}
    `;
    return rows as unknown as CallLogRow[];
  });
}

export interface ProjectEstimateRow {
  id: string;
  project_type: string;
  scope_details: string;
  square_meters: number | null;
  estimated_min_dkk: number;
  estimated_max_dkk: number;
  estimated_value_dkk: number;
  followup_notes: string;
  estimated_hours_min: number | null;
  estimated_hours_max: number | null;
  calendar_days_min: number | null;
  calendar_days_max: number | null;
  contingency_min_dkk: number | null;
  contingency_max_dkk: number | null;
  risk_factors_json: Array<{
    key?: string;
    labelDa?: string;
    triggeredByVideo?: boolean;
    minExtraIncVatDkk?: number;
    maxExtraIncVatDkk?: number;
    extraDays?: number;
  }>;
  vat_included: boolean;
  unit_breakdown_json: Record<string, unknown> | null;
  created_at: string;
}

export async function listProjectEstimates(
  userId: string,
  contactId: string,
  limit = 20,
): Promise<ProjectEstimateRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, project_type, scope_details,
             square_meters::float8 as square_meters,
             estimated_min_dkk::float8 as estimated_min_dkk,
             estimated_max_dkk::float8 as estimated_max_dkk,
             estimated_value_dkk::float8 as estimated_value_dkk,
             followup_notes,
             estimated_hours_min::float8 as estimated_hours_min,
             estimated_hours_max::float8 as estimated_hours_max,
             calendar_days_min, calendar_days_max,
             contingency_min_dkk::float8 as contingency_min_dkk,
             contingency_max_dkk::float8 as contingency_max_dkk,
             risk_factors_json, vat_included, unit_breakdown_json, created_at
      from project_estimates
      where contact_id = ${contactId}
      order by created_at desc
      limit ${limit}
    `;
    return rows as unknown as ProjectEstimateRow[];
  });
}

export interface InspectionRequestRow {
  id: string;
  requested_time_text: string;
  address: string;
  notes: string;
  status: string;
  created_at: string;
}

export async function listInspectionRequests(
  userId: string,
  contactId: string,
  limit = 20,
): Promise<InspectionRequestRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, requested_time_text, address, notes, status, created_at
      from inspection_requests
      where contact_id = ${contactId}
      order by created_at desc
      limit ${limit}
    `;
    return rows as unknown as InspectionRequestRow[];
  });
}

export interface ContactMediaRow {
  id: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  description: string;
  media_kind: string;
  ai_model: string | null;
  ai_inspection_json: Record<string, unknown> | null;
  created_at: string;
}

export async function listContactMedia(
  userId: string,
  contactId: string,
  limit = 20,
): Promise<ContactMediaRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, file_name, mime_type, file_size_bytes::bigint, description,
             media_kind, ai_model, ai_inspection_json, created_at
        from public.contact_media
       where contact_id = ${contactId}
       order by created_at desc
       limit ${limit}
    `;
    return rows as unknown as ContactMediaRow[];
  });
}

export interface GoogleReviewRow {
  id: string;
  job_id: string | null;
  rating: number;
  feedback_text: string;
  status: string;
  platform: string;
  verification_method: string;
  is_verified_experience: boolean;
  google_link_offered: boolean;
  created_at: string;
}

export async function listContactReviews(
  userId: string,
  contactId: string,
  limit = 20,
): Promise<GoogleReviewRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, job_id, rating::float8, feedback_text, status, platform,
             verification_method, is_verified_experience, google_link_offered,
             created_at
        from public.google_reviews
       where contact_id = ${contactId}
       order by created_at desc
       limit ${limit}
    `;
    return rows as unknown as GoogleReviewRow[];
  });
}

export interface ServiceJobRow {
  id: string;
  tenant_id: string;
  contact_id: string;
  quote_id: string | null;
  title: string;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  completed_at: string | null;
  completed_by: string | null;
  created_at: string;
  updated_at: string;
}

export async function listServiceJobs(
  userId: string,
  contactId: string,
  limit = 20,
): Promise<ServiceJobRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, tenant_id, contact_id, quote_id, title, status,
             completed_at, completed_by, created_at, updated_at
        from public.service_jobs
       where contact_id = ${contactId}
       order by completed_at desc nulls last, created_at desc
       limit ${limit}
    `;
    return rows as unknown as ServiceJobRow[];
  });
}

export interface ContractorQuoteRow {
  id: string;
  tenant_id: string;
  contact_id: string;
  source_estimate_id: string | null;
  version_number: number;
  quote_kind: 'reviewed_estimate' | 'formal_offer';
  status: 'draft' | 'published' | 'accepted' | 'withdrawn' | 'superseded' | 'expired';
  trade_category: 'construction' | 'technical_installation';
  title: string;
  scope_summary: string;
  contractor_name: string;
  cvr_number: string;
  contractor_contact: string;
  payment_terms: string;
  personalized_pricing_disclosed: boolean;
  base_ex_vat_dkk: number;
  vat_rate: number;
  total_inc_vat_dkk: number;
  line_items_json: unknown[];
  reviewed_by_user_id: string | null;
  reviewed_at: string | null;
  published_at: string | null;
  expires_at: string | null;
  accepted_at: string | null;
  accepted_cta_label: string | null;
  early_start_requested: boolean;
  early_start_acknowledged: boolean;
  withdrawal_status: 'none' | 'active' | 'withdrawn' | 'lost_on_completion';
  withdrawn_at: string | null;
  completed_at: string | null;
  completed_work_percent?: number | null;
  receipt_acknowledged_at?: string | null;
  accepted_snapshot_json: Record<string, unknown> | null;
  accepted_artifact_sha256: string | null;
  created_at: string;
  updated_at: string;
}

export async function listContractorQuotes(
  userId: string,
  contactId: string,
  limit = 20,
): Promise<ContractorQuoteRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, tenant_id, contact_id, source_estimate_id, version_number,
             quote_kind, status, trade_category, title, scope_summary,
             contractor_name, cvr_number, contractor_contact, payment_terms,
             personalized_pricing_disclosed,
             base_ex_vat_dkk::float8 as base_ex_vat_dkk,
             vat_rate::float8 as vat_rate,
             total_inc_vat_dkk::float8 as total_inc_vat_dkk,
             line_items_json, reviewed_by_user_id, reviewed_at, published_at,
             expires_at, accepted_at, accepted_cta_label,
             early_start_requested, early_start_acknowledged,
             withdrawal_status, withdrawn_at, completed_at,
             (to_jsonb(contractor_quotes)->>'completed_work_percent')::int as completed_work_percent,
             to_jsonb(contractor_quotes)->>'receipt_acknowledged_at' as receipt_acknowledged_at,
             accepted_snapshot_json, accepted_artifact_sha256,
             created_at, updated_at
        from public.contractor_quotes
       where contact_id = ${contactId}
       order by version_number desc, created_at desc
       limit ${limit}
    `;
    return rows as unknown as ContractorQuoteRow[];
  });
}

export async function getContractorQuote(
  userId: string,
  quoteId: string,
): Promise<ContractorQuoteRow | null> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, tenant_id, contact_id, source_estimate_id, version_number,
             quote_kind, status, trade_category, title, scope_summary,
             contractor_name, cvr_number, contractor_contact, payment_terms,
             personalized_pricing_disclosed,
             base_ex_vat_dkk::float8 as base_ex_vat_dkk,
             vat_rate::float8 as vat_rate,
             total_inc_vat_dkk::float8 as total_inc_vat_dkk,
             line_items_json, reviewed_by_user_id, reviewed_at, published_at,
             expires_at, accepted_at, accepted_cta_label,
             early_start_requested, early_start_acknowledged,
             withdrawal_status, withdrawn_at, completed_at,
             (to_jsonb(contractor_quotes)->>'completed_work_percent')::int as completed_work_percent,
             to_jsonb(contractor_quotes)->>'receipt_acknowledged_at' as receipt_acknowledged_at,
             accepted_snapshot_json, accepted_artifact_sha256,
             created_at, updated_at
        from public.contractor_quotes
       where id = ${quoteId}
       limit 1
    `;
    return (rows[0] as unknown as ContractorQuoteRow) ?? null;
  });
}

export interface QuoteOverrunAlertRow {
  id: string;
  tenant_id: string;
  contact_id: string;
  reviewed_quote_id: string;
  reviewed_version: number;
  baseline_inc_vat_dkk: number;
  revised_inc_vat_dkk: number;
  overrun_pct: number;
  idempotency_key: string;
  status: 'open' | 'acknowledged' | 'customer_notified';
  created_at: string;
}

export async function listQuoteOverrunAlerts(
  userId: string,
  contactId: string,
  limit = 20,
): Promise<QuoteOverrunAlertRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, tenant_id, contact_id, reviewed_quote_id, reviewed_version,
             baseline_inc_vat_dkk::float8 as baseline_inc_vat_dkk,
             revised_inc_vat_dkk::float8 as revised_inc_vat_dkk,
             overrun_pct::float8 as overrun_pct,
             idempotency_key, status, created_at
        from public.quote_overrun_alerts
       where contact_id = ${contactId}
       order by created_at desc
       limit ${limit}
    `;
    return rows as unknown as QuoteOverrunAlertRow[];
  });
}

/** Conversation history for one contact, oldest first (reads like a chat). */
export interface MessageRow {
  id: string;
  direction: string;
  sender: string;
  content: string;
  created_at: string;
}

export async function listMessages(
  userId: string,
  contactId: string,
  limit = 50
): Promise<MessageRow[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, direction, sender, content, created_at
      from (
        select id, direction::text as direction, sender::text as sender, content, created_at
        from messages
        where contact_id = ${contactId}
        order by created_at desc
        limit ${limit}
      ) recent
      order by created_at asc
    `;
    return rows as unknown as MessageRow[];
  });
}

export interface TenantOverview {
  contacts: number;
  pipeline_dkk: number;
  booked: number;
  /** Open escalations with urgency >= 4 (the emergency banner). */
  dire: number;
  /** Every open escalation, so a capped Today list is never shown as the total. */
  open_escalations?: number;
  calls: number;
  messages: number;
}

export interface AgentConfig {
  customer_system_prompt: string;
  copilot_system_prompt: string;
  greeting_script: string | null;
  voice_id: string | null;
  stt_language: string;
  escalation_policy: Record<string, unknown>;
  updated_at: string;
}

export async function getAgentConfig(
  userId: string,
  tenantId: string
): Promise<AgentConfig | null> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select customer_system_prompt, copilot_system_prompt, greeting_script,
             voice_id, stt_language, escalation_policy, updated_at
      from tenant_agent_config
      where tenant_id = ${tenantId}
      limit 1
    `;
    return (rows[0] as unknown as AgentConfig) ?? null;
  });
}

export interface KnowledgeItem {
  id: string;
  category: string;
  title: string;
  content: string;
  priority: number;
  is_active: boolean;
}

export async function listKnowledge(userId: string, tenantId: string): Promise<KnowledgeItem[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, category, title, content, priority, is_active
      from knowledge_items
      where tenant_id = ${tenantId}
      order by priority desc, category, title
    `;
    return rows as unknown as KnowledgeItem[];
  });
}

export interface HistoryEntry {
  id: string;
  customer_system_prompt: string;
  changed_at: string;
}

export interface PublicCallContext {
  contact: {
    id: string;
    tenant_id: string;
    full_name: string | null;
    phone_number: string | null;
    preferred_language: string;
  };
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    reception_mode: string;
    flynumber_did: string | null;
    default_language: string;
  };
}

/**
 * Public, unauthenticated lookup for a customer who opened a call link.
 *
 * Uses the same single-contact RLS capability as public chat. It deliberately
 * returns the minimum needed to render the call UI: never prompts, never
 * pricing, never other contacts.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getPublicCallContext(contactId: string): Promise<PublicCallContext | null> {
  if (!UUID_RE.test(contactId)) return null;
  return withPublicContact(contactId, async (tx) => {
    const rows = await tx`
      select c.id, c.tenant_id, c.full_name, c.phone_number,
             c.preferred_language, c.ai_auto_reply_enabled,
             t.name, t.slug, t.status, t.reception_mode, t.flynumber_did,
             t.default_language::text as default_language
      from contacts c
      join tenants t on t.id = c.tenant_id
      where c.id = ${contactId} and c.tenant_id = t.id and t.status = 'active'
      limit 1
    `;

    const row = rows[0];
    if (!row) return null;

    return {
      contact: {
        id: row.id as string,
        tenant_id: row.tenant_id as string,
        full_name: (row.full_name as string | null) ?? null,
        phone_number: (row.phone_number as string | null) ?? null,
        preferred_language: (row.preferred_language as string) ?? 'da',
      },
      tenant: {
        id: row.tenant_id as string,
        name: row.name as string,
        slug: row.slug as string,
        status: row.status as string,
        reception_mode: row.reception_mode as string,
        flynumber_did: row.flynumber_did as string | null,
        default_language: row.default_language as string,
      },
    };
  });
}

export async function listConfigHistory(
  userId: string,
  tenantId: string,
  limit = 10
): Promise<HistoryEntry[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, customer_system_prompt, changed_at
      from agent_config_history
      where tenant_id = ${tenantId}
      order by changed_at desc
      limit ${limit}
    `;
    return rows as unknown as HistoryEntry[];
  });
}

export interface OpenEscalation {
  id: string;
  contact_id: string | null;
  contact_name: string | null;
  channel: string;
  reason: string;
  urgency: number;
  briefing: string;
  n8n_status: string;
  created_at: string;
  /** Only selected by lookups that need to explain a stale case link. */
  status?: string;
}

export async function listOpenEscalations(
  userId: string,
  tenantId: string,
  limit = 5,
): Promise<OpenEscalation[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select e.id, e.contact_id, c.full_name as contact_name,
             e.channel, e.reason, e.urgency, e.briefing, e.n8n_status, e.created_at
      from conversation_escalations e
      left join contacts c on c.id = e.contact_id
      where e.tenant_id = ${tenantId} and e.status <> 'resolved'
      order by e.urgency desc, e.created_at desc
      limit ${limit}
    `;
    return rows as unknown as OpenEscalation[];
  });
}

export async function getTenantOverview(userId: string, tenantId: string): Promise<TenantOverview> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select
        (select count(*)::int from contacts where tenant_id = ${tenantId}) as contacts,
        (select coalesce(sum(estimated_value_dkk), 0)::float from contacts
           where tenant_id = ${tenantId} and pipeline_stage <> 'closed_lost') as pipeline_dkk,
        (select count(*)::int from contacts
           where tenant_id = ${tenantId} and pipeline_stage = 'booked') as booked,
        (select count(*)::int from conversation_escalations
           where tenant_id = ${tenantId} and status <> 'resolved' and urgency >= 4) as dire,
        (select count(*)::int from conversation_escalations
           where tenant_id = ${tenantId} and status <> 'resolved') as open_escalations,
        (select count(*)::int from call_logs where tenant_id = ${tenantId}) as calls,
        (select count(*)::int from messages where tenant_id = ${tenantId}) as messages
    `;
    return rows[0] as unknown as TenantOverview;
  });
}

export async function getOpenEscalationForContact(
  userId: string,
  tenantId: string,
  escalationId: string,
  contactId: string,
): Promise<OpenEscalation | null> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select e.id, e.contact_id, c.full_name as contact_name,
             e.channel, e.reason, e.urgency, e.briefing, e.n8n_status, e.created_at
      from conversation_escalations e
      left join contacts c on c.id = e.contact_id
      where e.id = ${escalationId}::uuid
        and e.tenant_id = ${tenantId}
        and e.contact_id = ${contactId}
        and e.status <> 'resolved'
    `;
    return (rows[0] as unknown as OpenEscalation) ?? null;
  });
}

/**
 * Any escalation of the tenant, open or resolved. Used only to explain a stale
 * case link without leaking another tenant's records.
 */
export async function getEscalationForTenant(
  userId: string,
  tenantId: string,
  escalationId: string,
): Promise<OpenEscalation | null> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select e.id, e.contact_id, c.full_name as contact_name,
             e.channel, e.reason, e.urgency, e.briefing, e.n8n_status, e.status, e.created_at
      from conversation_escalations e
      left join contacts c on c.id = e.contact_id
      where e.id = ${escalationId}::uuid
        and e.tenant_id = ${tenantId}
    `;
    return (rows[0] as unknown as OpenEscalation) ?? null;
  });
}

export interface SimulatorHistory {
  contact: {
    id: string;
    full_name: string | null;
    phone_number: string | null;
    shared_memory_summary: string | null;
  } | null;
  messages: Array<{
    id: string;
    sender: string;
    channel: string;
    content: string;
    created_at: string;
  }>;
  estimates: Array<{
    id: string;
    project_type: string | null;
    estimated_min_dkk: number | null;
    estimated_max_dkk: number | null;
    created_at: string;
  }>;
}

/** One customer's converged history for the receptionist lab (memory, talks, estimates). */
export async function getSimulatorCustomerHistory(
  userId: string,
  tenantId: string,
  contactId: string,
): Promise<SimulatorHistory> {
  return withUser(userId, async (tx) => {
    const [contact] = await tx`
      select id, full_name, phone_number, shared_memory_summary
        from contacts
       where id = ${contactId}::uuid and tenant_id = ${tenantId}
    `;
    if (!contact) return { contact: null, messages: [], estimates: [] };
    const messages = await tx`
      select id, sender, channel, content, created_at
        from messages
       where contact_id = ${contactId}::uuid and tenant_id = ${tenantId}
       order by created_at desc
       limit 12
    `;
    const estimates = await tx`
      select id, project_type, estimated_min_dkk, estimated_max_dkk, created_at
        from project_estimates
       where contact_id = ${contactId}::uuid and tenant_id = ${tenantId}
       order by created_at desc
       limit 5
    `;
    return {
      contact: contact as unknown as SimulatorHistory['contact'],
      messages: (messages as unknown as SimulatorHistory['messages']).slice().reverse(),
      estimates: estimates as unknown as SimulatorHistory['estimates'],
    };
  });
}

export interface ShowcasePricingReviewSummary {
  id: string;
  tenant_id: string;
  workspace_slug: string;
  company_name: string;
  prospect_name: string | null;
  preferred_channel: 'sms' | 'call' | 'email';
  contact_value: string;
  preferred_time_window: string | null;
  proposed_price_dkk: number;
  negotiated: boolean;
  request_type: 'standard_offer' | 'callback';
  summary: string;
  status: 'pending_review' | 'approved' | 'invoiced' | 'declined';
  created_at: string;
}

export async function listShowcasePricingReviews(
  userId: string,
  limit = 20,
): Promise<ShowcasePricingReviewSummary[]> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      select id, tenant_id, workspace_slug, company_name, prospect_name,
             preferred_channel, contact_value, preferred_time_window,
             proposed_price_dkk, negotiated,
             coalesce(request_type, 'standard_offer') as request_type,
             summary, status, created_at
        from public.showcase_pricing_reviews
       order by created_at desc
       limit ${limit}
    `;
    return rows as unknown as ShowcasePricingReviewSummary[];
  });
}

export interface AgencyNotificationFlag {
  id: string;
  kind: 'escalation' | 'capability_gap';
  tenant_id: string;
  company_name: string;
  slug: string;
  summary: string;
  urgency: number;
  created_at: string;
}

export async function listAgencyNotificationFlags(
  userId: string,
  limit = 12,
): Promise<AgencyNotificationFlag[]> {
  return withUser(userId, async (tx) => {
    const [escalations, gaps, humanRequests] = await Promise.all([
      tx`
        select e.id::text as id,
               'escalation'::text as kind,
               e.tenant_id::text as tenant_id,
               t.name as company_name,
               t.slug as slug,
               coalesce(nullif(trim(e.briefing), ''), e.reason, 'Escalated conversation') as summary,
               coalesce(e.urgency, 2)::int as urgency,
               e.created_at::text as created_at
          from conversation_escalations e
          join tenants t on t.id = e.tenant_id
         where e.status <> 'resolved'
         order by e.urgency desc, e.created_at desc
         limit ${limit}
      `,
      tx`
        select p.id::text as id,
               'capability_gap'::text as kind,
               p.tenant_id::text as tenant_id,
               t.name as company_name,
               t.slug as slug,
               p.unresolved_question as summary,
               case when p.last_action = 'capability_gap_flagged' then 3 else 1 end as urgency,
               p.updated_at::text as created_at
          from public.prospect_sessions p
          join tenants t on t.id = p.tenant_id
         where p.unresolved_question is not null
           and trim(p.unresolved_question) <> ''
           and p.expires_at > now()
         order by p.updated_at desc
         limit ${limit}
      `.catch(() => []),
      tx`
        select m.id::text as id,
               'escalation'::text as kind,
               m.tenant_id::text as tenant_id,
               t.name as company_name,
               t.slug as slug,
               left(coalesce(parent.body, m.body), 240) as summary,
               3::int as urgency,
               m.created_at::text as created_at
          from agency_client_messages m
          join tenants t on t.id = m.tenant_id
          left join lateral (
            select c.body
              from agency_client_messages c
             where c.tenant_id = m.tenant_id
               and c.sender_role = 'client'
               and c.created_at <= m.created_at
             order by c.created_at desc
             limit 1
          ) parent on true
         where m.metadata->>'needsAgencyInput' = 'true'
           and not exists (
             select 1
               from agency_client_messages reply
              where reply.tenant_id = m.tenant_id
                and reply.sender_role = 'agency'
                and reply.created_at > m.created_at
           )
         order by m.created_at desc
         limit ${limit}
      `.catch(() => []),
    ]);

    const combined = [
      ...(escalations as unknown as AgencyNotificationFlag[]),
      ...(gaps as unknown as AgencyNotificationFlag[]),
      ...(humanRequests as unknown as AgencyNotificationFlag[]),
    ];
    return combined
      .sort((a, b) => b.urgency - a.urgency || b.created_at.localeCompare(a.created_at))
      .slice(0, limit);
  });
}

