import { createHash } from 'node:crypto';
import type postgres from 'postgres';
import { toMessage, type MessageRow } from './client-chat';
import { adminSql, jsonb } from '@/lib/db/client';
import type { UnitEconomicsQuoteResult, VideoInspectionResult } from '@/contracts/unit-economics';
import type {
  EconomicProfileRecord,
  FleetCostRecord,
  LaborRoleRecord,
  SubcontractorRateRecord,
  SupplierMaterialRecord,
  TenantCostLedger,
  TradeTemplateRecord,
} from '@/lib/quotes/unit-economics-engine';

/**
 * Server-owned estimate/inspection history. No browser or portal code imports
 * this module, and migrations intentionally define no client INSERT policy for
 * either table. The chat route reaches these writes only after authentication-
 * independent contact lookup, Zod validation, and deterministic catalog pricing.
 */

export async function recordChatEstimate({
  tenantId,
  contactId,
  catalogItemId,
  projectType,
  scopeDetails,
  squareMeters,
  minimum,
  maximum,
  midpoint,
  followupNotes,
  unitEconomics,
}: {
  tenantId: string;
  contactId: string;
  catalogItemId: string;
  projectType: string;
  scopeDetails: string;
  squareMeters: number | null;
  minimum: number;
  maximum: number;
  midpoint: number;
  followupNotes: string;
  unitEconomics?: UnitEconomicsQuoteResult | null;
}): Promise<string> {
  return adminSql.begin(async (tx) => {
    const rows = await tx`
      insert into project_estimates (
        tenant_id, contact_id, call_log_id, project_type, scope_details,
        square_meters, estimated_min_dkk, estimated_max_dkk,
        estimated_value_dkk, followup_notes,
        estimated_hours_min, estimated_hours_max,
        calendar_days_min, calendar_days_max,
        contingency_min_dkk, contingency_max_dkk,
        risk_factors_json, vat_included, unit_breakdown_json
      )
      select ${tenantId}, ${contactId}, null, ${projectType}, ${scopeDetails},
             ${squareMeters}, ${minimum}, ${maximum}, ${midpoint}, ${followupNotes},
             ${unitEconomics?.duration.estimatedHoursMin ?? null},
             ${unitEconomics?.duration.estimatedHoursMax ?? null},
             ${unitEconomics?.duration.calendarDaysMin ?? null},
             ${unitEconomics?.duration.calendarDaysMax ?? null},
             ${unitEconomics?.riskAndContingency.contingencyMinIncVatDkk ?? null},
             ${unitEconomics?.riskAndContingency.contingencyMaxIncVatDkk ?? null},
             ${jsonb(unitEconomics?.riskAndContingency.riskFactors ?? [])}::jsonb,
             ${true},
             ${unitEconomics ? jsonb(unitEconomics) : null}::jsonb
      where exists (
        select 1 from contacts where id = ${contactId} and tenant_id = ${tenantId}
      )
      returning id
    `;
    if (!rows[0]) throw new Error('Estimate contact is outside the tenant');
    const estimateId = rows[0].id as string;

    if (unitEconomics) {
      const [calc] = await tx`
        insert into quote_calculations (
          tenant_id, estimate_id, template_id, engine_version,
          inputs_json, line_items_json,
          cost_materials_dkk, cost_labor_dkk, cost_fleet_dkk, cost_subcontractor_dkk, total_cogs_dkk,
          target_gross_margin, projected_gross_profit_dkk,
          quoted_ex_vat_min_dkk, quoted_ex_vat_max_dkk,
          quoted_inc_vat_min_dkk, quoted_inc_vat_max_dkk,
          contingency_inc_vat_min_dkk, contingency_inc_vat_max_dkk,
          estimated_hours_min, estimated_hours_max,
          calendar_days_min, calendar_days_max, risk_factors_json
        ) values (
          ${tenantId}, ${estimateId}, ${unitEconomics.templateId}, ${unitEconomics.engineVersion},
          ${jsonb({ catalogItemId, scopeValue: unitEconomics.scopeValue, roundtripKm: unitEconomics.roundtripKm, isEmergency: unitEconomics.isEmergency })}::jsonb,
          ${jsonb(unitEconomics.lineItems)}::jsonb,
          ${unitEconomics.costsExVatDkk.materials},
          ${unitEconomics.costsExVatDkk.labor},
          ${unitEconomics.costsExVatDkk.fleet},
          ${unitEconomics.costsExVatDkk.subcontractors},
          ${unitEconomics.costsExVatDkk.totalCogs},
          ${unitEconomics.economics.targetGrossMargin},
          ${unitEconomics.economics.projectedGrossProfitDkk},
          ${unitEconomics.economics.sellPriceExVatMinDkk},
          ${unitEconomics.economics.sellPriceExVatMaxDkk},
          ${unitEconomics.economics.sellPriceIncVatMinDkk},
          ${unitEconomics.economics.sellPriceIncVatMaxDkk},
          ${unitEconomics.riskAndContingency.contingencyMinIncVatDkk},
          ${unitEconomics.riskAndContingency.contingencyMaxIncVatDkk},
          ${unitEconomics.duration.estimatedHoursMin},
          ${unitEconomics.duration.estimatedHoursMax},
          ${unitEconomics.duration.calendarDaysMin},
          ${unitEconomics.duration.calendarDaysMax},
          ${jsonb(unitEconomics.riskAndContingency.riskFactors)}::jsonb
        )
        returning id
      `;
      if (calc?.id) {
        await tx`
          update project_estimates set calculation_id = ${calc.id} where id = ${estimateId}
        `;
      }
    }

    const summary =
      `Overslag: ${projectType} (${minimum.toFixed(0)}-${maximum.toFixed(0)} DKK inkl. moms` +
      (unitEconomics ? `, ${unitEconomics.duration.estimatedHoursMin}-${unitEconomics.duration.estimatedHoursMax} timer` : '') +
      `). Omfang: ${scopeDetails}. Noter: ${followupNotes}`;
    await tx`
      update contacts
         set estimated_value_dkk = ${midpoint},
             pipeline_stage = case
               when pipeline_stage in ('new_lead', 'contacted', 'qualified')
               then 'qualified'::pipeline_stage else pipeline_stage end,
             lead_score = greatest(lead_score, 85),
             shared_memory_summary = left(
               concat_ws(E'\n', nullif(shared_memory_summary, ''), ${summary}::text),
               12000
             ),
             updated_at = now()
       where id = ${contactId} and tenant_id = ${tenantId}
    `;
    await tx`
      insert into ui_command_events (tenant_id, command_type, payload)
      values (
        ${tenantId}, 'PROJECT_ESTIMATE_RECORDED',
        ${JSON.stringify({ contactId, catalogItemId, estimatedValueDkk: midpoint })}::jsonb
      )
    `;
    return rows[0].id as string;
  });
}

export async function requestChatInspection({
  tenantId,
  contactId,
  requestedTimeText,
  address,
  notes,
}: {
  tenantId: string;
  contactId: string;
  requestedTimeText: string;
  address: string;
  notes: string;
}): Promise<string> {
  return adminSql.begin(async (tx) => {
    const rows = await tx`
      insert into inspection_requests (
        tenant_id, contact_id, call_log_id, requested_time_text, address, notes, status
      )
      select ${tenantId}, ${contactId}, null, ${requestedTimeText}, ${address}, ${notes}, 'requested'
      where exists (
        select 1 from contacts where id = ${contactId} and tenant_id = ${tenantId}
      )
      returning id
    `;
    if (!rows[0]) throw new Error('Inspection contact is outside the tenant');

    await tx`
      insert into ui_command_events (tenant_id, command_type, payload)
      values (
        ${tenantId}, 'INSPECTION_REQUESTED',
        ${JSON.stringify({ contactId, status: 'requested' })}::jsonb
      )
    `;
    return rows[0].id as string;
  });
}

export interface ActiveWebhookTarget {
  id: string;
  tenant_id: string | null;
  url: string;
  signing_secret: string;
}

export async function listActiveWebhooksForDispatch(
  tenantId: string,
  eventType: string
): Promise<ActiveWebhookTarget[]> {
  const rows = await adminSql`
    select id, tenant_id, url, signing_secret
    from public.webhooks
    where is_active = true
      and (tenant_id = ${tenantId}::uuid or tenant_id is null)
      and ${eventType} = any(events)
  `;
  return rows as unknown as ActiveWebhookTarget[];
}

export async function recordWebhookDeliverySystem({
  webhookId,
  tenantId,
  eventType,
  statusCode,
  success,
  error,
  payload,
}: {
  webhookId: string;
  tenantId: string | null;
  eventType: string;
  statusCode: number | null;
  success: boolean;
  error: string | null;
  payload: unknown;
}): Promise<void> {
  await adminSql`
    insert into public.scoped_webhook_deliveries (
      webhook_id, tenant_id, event_type, status_code, success, error, payload
    ) values (
      ${webhookId}::uuid,
      ${tenantId}::uuid,
      ${eventType},
      ${statusCode},
      ${success},
      ${error ? error.slice(0, 500) : null},
      ${JSON.stringify(payload)}::jsonb
    )
  `;
}

export async function getAgencyTenantRecord(): Promise<Record<string, unknown> | null> {
  const rows = await adminSql`
    select t.id, t.name, t.slug, t.owner_name, t.owner_phone, t.owner_email,
           t.default_language::text as default_language, t.status,
           cfg.greeting_script, cfg.voice_id
    from tenants t
    left join tenant_agent_config cfg on cfg.tenant_id = t.id
    order by t.created_at asc
    limit 1
  `;
  return rows[0] ?? null;
}

export async function getTenantBySlugRecord(slug: string): Promise<Record<string, unknown> | null> {
  const rows = await adminSql`
    select t.id, t.name, t.slug, t.owner_name, t.owner_phone, t.owner_email,
           t.default_language::text as default_language, t.status, t.workspace_type,
           cfg.greeting_script, cfg.voice_id
    from tenants t
    left join tenant_agent_config cfg on cfg.tenant_id = t.id
    where t.slug = ${slug} and t.status = 'active'
    limit 1
  `;
  return rows[0] ?? null;
}

export async function getActivePortalTenantRecord(): Promise<Record<string, unknown> | null> {
  const rows = await adminSql`
    select t.id, t.name, t.slug, t.owner_name, t.owner_phone, t.owner_email,
           t.default_language::text as default_language, t.status,
           cfg.greeting_script, cfg.voice_id
    from tenants t
    left join tenant_agent_config cfg on cfg.tenant_id = t.id
    where t.status = 'active'
    order by t.name asc
    limit 1
  `;
  return rows[0] ?? null;
}

export async function getTenantHoursRecord(workspaceId: string): Promise<Record<string, { open: string; close: string; closed: boolean }> | null> {
  const rows = await adminSql`
    select business_hours from tenants where id = ${workspaceId}::uuid limit 1
  `;
  return (rows[0]?.business_hours as Record<string, { open: string; close: string; closed: boolean }>) ?? null;
}

interface CatalogFact {
  id: string;
  service?: string;
  price_dkk?: number;
  unit?: string;
  name?: string;
  unit_dkk?: number;
  description?: string;
}

export interface StoredKnowledgeFact {
  id: string;
  title: string;
  content: string;
  category: string | null;
}

export async function getTenantKnowledgeRecord(workspaceId: string): Promise<{
  active_broadcast_message: string | null;
  pricing_catalog: CatalogFact[] | null;
  knowledge_items: StoredKnowledgeFact[];
}> {
  const [rows, kbRows] = await Promise.all([
    adminSql`
      select pricing_catalog, active_broadcast_message from tenants where id = ${workspaceId}::uuid limit 1
    `,
    adminSql`
      select id, title, content, category
        from public.knowledge_items
       where tenant_id = ${workspaceId}::uuid
         and is_active = true
       order by priority desc, category, title
       limit 80
    `.catch(() => []),
  ]);
  return {
    active_broadcast_message: (rows[0]?.active_broadcast_message as string) ?? null,
    pricing_catalog: (rows[0]?.pricing_catalog as CatalogFact[]) ?? null,
    knowledge_items: (kbRows as unknown as Array<Record<string, unknown>>).map((r) => ({
      id: String(r.id),
      title: String(r.title ?? ''),
      content: String(r.content ?? ''),
      category: r.category ? String(r.category) : null,
    })),
  };
}

export async function getTenantByIdRecord(id: string): Promise<Record<string, unknown> | null> {
  const rows = await adminSql`
    select t.id, t.name, t.slug, t.owner_name, t.owner_phone, t.owner_email,
           t.default_language::text as default_language, t.status,
           cfg.greeting_script, cfg.voice_id
    from tenants t
    left join tenant_agent_config cfg on cfg.tenant_id = t.id
    where t.id = ${id}::uuid
    limit 1
  `;
  return rows[0] ?? null;
}

export async function listAllTenantsRecord(): Promise<Array<Record<string, unknown>>> {
  const rows = await adminSql`
    select t.id, t.name, t.slug, t.owner_name, t.owner_phone, t.owner_email,
           t.default_language::text as default_language, t.status,
           cfg.greeting_script, cfg.voice_id
    from tenants t
    left join tenant_agent_config cfg on cfg.tenant_id = t.id
    where t.status = 'active'
    order by t.name asc
  `;
  return rows as unknown as Array<Record<string, unknown>>;
}

export async function getPublicBookingInvite(bookingId: string) {
  const rows = await adminSql`
    select b.id, b.tenant_id, b.topic, b.label, b.start_iso, b.end_iso, b.ics_uid,
           b.attendee_name, b.attendee_email,
           t.name as tenant_name, t.owner_name, t.owner_email
      from public.calendar_bookings b
      join public.tenants t on t.id = b.tenant_id
     where b.id = ${bookingId}
     limit 1
  `;
  return rows[0] ?? null;
}

export async function recordContactMediaFile(input: {
  fileId: string;
  tenantId: string;
  contactId: string;
  filePath: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  description: string;
  mediaKind?: 'image' | 'video';
}) {
  const [row] = await adminSql`
    insert into public.contact_media (
      id, tenant_id, contact_id, file_path, file_name, mime_type, file_size_bytes, description, media_kind
    ) values (
      ${input.fileId}, ${input.tenantId}, ${input.contactId}, ${input.filePath},
      ${input.fileName}, ${input.mimeType}, ${input.fileSizeBytes}, ${input.description}, ${input.mediaKind ?? 'image'}
    )
    returning id, tenant_id, contact_id, file_name, mime_type, file_size_bytes, description, media_kind, created_at
  `;
  return row;
}

export async function saveContactMediaInspectionRecord(input: {
  mediaId: string;
  tenantId: string;
  contactId: string;
  model: string;
  inspection: VideoInspectionResult;
}) {
  await adminSql`
    update public.contact_media
       set ai_inspection_json = ${jsonb(input.inspection)}::jsonb,
           ai_model = ${input.model},
           ai_analyzed_at = now()
     where id = ${input.mediaId}
       and tenant_id = ${input.tenantId}
       and contact_id = ${input.contactId}
  `;

  const noteLine = `[MEDIA-INSPEKTION ${input.model}]: ${input.inspection.danish_customer_summary}`;
  await adminSql`
    update public.contacts
       set shared_memory_summary = left(
             concat_ws(E'\n', nullif(shared_memory_summary, ''), ${noteLine}::text),
             12000
           ),
           pipeline_stage = case
             when ${input.inspection.active_emergency_detected} then 'dire_escalated'::pipeline_stage
             else pipeline_stage
           end,
           updated_at = now()
     where id = ${input.contactId} and tenant_id = ${input.tenantId}
  `;
}

export async function listRecentContactMediaInspectionsRecord(tenantId: string, contactId: string) {
  const rows = await adminSql`
    select id, media_kind, mime_type, description, ai_inspection_json, ai_model, ai_analyzed_at
      from public.contact_media
     where tenant_id = ${tenantId}
       and contact_id = ${contactId}
       and ai_inspection_json is not null
     order by created_at desc
     limit 5
  `;
  return rows as unknown as Array<{
    id: string;
    media_kind: string;
    mime_type: string;
    description: string;
    ai_inspection_json: VideoInspectionResult;
    ai_model: string | null;
    ai_analyzed_at: string | null;
  }>;
}

export async function getContactMediaFileRecord(id: string) {
  const [row] = await adminSql`
    select id, tenant_id, contact_id, file_path, file_name, mime_type, file_size_bytes
      from public.contact_media
     where id = ${id}
     limit 1
  `;
  return row ?? null;
}

export async function getTenantReviewInfoRecord(tenantId: string, contactId: string) {
  const [tenant] = await adminSql`
    select id, name, owner_name, owner_email, google_review_url
      from public.tenants
     where id = ${tenantId}
     limit 1
  `;
  const [contact] = await adminSql`
    select id, full_name
      from public.contacts
     where id = ${contactId} and tenant_id = ${tenantId}
     limit 1
  `;
  return { tenant: tenant ?? null, contact: contact ?? null };
}

export async function getTenantAndContactForMediaEscalationRecord(tenantId: string, contactId: string) {
  const [tenant] = await adminSql`
    select id, name, slug, owner_name, owner_phone, owner_email
      from public.tenants
     where id = ${tenantId}
     limit 1
  `;
  const [contact] = await adminSql`
    select id, full_name, phone_number, email
      from public.contacts
     where id = ${contactId} and tenant_id = ${tenantId}
     limit 1
  `;
  if (!tenant || !contact) return null;
  return {
    tenant: tenant as unknown as {
      id: string;
      name: string;
      slug: string;
      owner_name: string;
      owner_phone: string;
      owner_email: string;
    },
    contact: contact as unknown as {
      id: string;
      full_name: string | null;
      phone_number: string | null;
      email: string | null;
    },
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ServiceJobRecord {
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

export interface ReviewOptOutSummary {
  id: string;
  purpose: string;
  channel: string;
  normalized_endpoint: string;
  revoked_at: string;
  reason: string;
}

export interface CompletedServiceJobReviewCheck {
  contactExists: boolean;
  job: ServiceJobRecord | null;
  optedOut: boolean;
  revocation: ReviewOptOutSummary | null;
}

export interface NeutralReviewSubmissionRecord {
  id: string;
  tenant_id: string;
  contact_id: string;
  job_id: string | null;
  rating: number;
  feedback_text: string;
  status: 'submitted_neutral';
  platform: string;
  verification_method: string;
  is_verified_experience: boolean;
  google_link_offered: boolean;
  created_at: string;
}

/**
 * Verifies an explicitly completed service_jobs row (never inferred from contacts.pipeline_stage)
 * and checks tenant-isolated review opt-out suppression in marketing_consent_revocations.
 */
export async function getCompletedServiceJobForReviewRecord(
  tenantId: string,
  contactId: string,
  jobId?: string,
): Promise<CompletedServiceJobReviewCheck> {
  if (!UUID_RE.test(tenantId) || !UUID_RE.test(contactId)) {
    return { contactExists: false, job: null, optedOut: false, revocation: null };
  }
  if (jobId !== undefined && !UUID_RE.test(jobId)) {
    return { contactExists: false, job: null, optedOut: false, revocation: null };
  }

  const [contact] = await adminSql`
    select id, phone_number, email
      from public.contacts
     where id = ${contactId}::uuid
       and tenant_id = ${tenantId}::uuid
     limit 1
  `;
  if (!contact) {
    return { contactExists: false, job: null, optedOut: false, revocation: null };
  }

  const [jobRow] = jobId
    ? await adminSql`
        select id, tenant_id, contact_id, quote_id, title, status,
               completed_at, completed_by, created_at, updated_at
          from public.service_jobs
         where id = ${jobId}::uuid
           and tenant_id = ${tenantId}::uuid
           and contact_id = ${contactId}::uuid
           and status = 'completed'
           and completed_at is not null
         limit 1
      `
    : await adminSql`
        select id, tenant_id, contact_id, quote_id, title, status,
               completed_at, completed_by, created_at, updated_at
          from public.service_jobs
         where tenant_id = ${tenantId}::uuid
           and contact_id = ${contactId}::uuid
           and status = 'completed'
           and completed_at is not null
         order by completed_at desc, created_at desc
         limit 1
      `;

  const [revocationRow] = await adminSql`
    select r.id, r.purpose, r.channel, r.normalized_endpoint, r.revoked_at, r.reason
      from public.marketing_consent_revocations r
     where r.tenant_id = ${tenantId}::uuid
       and r.purpose in ('review_invite', 'all')
       and (
         r.contact_id = ${contactId}::uuid
         or (
           ${(contact.phone_number as string | null) ?? null}::text is not null
           and r.normalized_endpoint = public.normalize_consent_endpoint('sms', ${(contact.phone_number as string | null) ?? null}::text)
         )
         or (
           ${(contact.email as string | null) ?? null}::text is not null
           and r.normalized_endpoint = public.normalize_consent_endpoint('email', ${(contact.email as string | null) ?? null}::text)
         )
       )
     order by r.revoked_at desc
     limit 1
  `;

  return {
    contactExists: true,
    job: (jobRow as unknown as ServiceJobRecord | undefined) ?? null,
    optedOut: Boolean(revocationRow),
    revocation: (revocationRow as unknown as ReviewOptOutSummary | undefined) ?? null,
  };
}

/**
 * Persists a neutral completion-gated review submission without any rating threshold filtering.
 */
export async function recordNeutralReviewSubmission(input: {
  tenantId: string;
  contactId: string;
  jobId?: string | null;
  rating: number;
  feedbackText?: string;
  platform?: string;
  isVerifiedExperience?: boolean;
  verificationMethod?: string;
  googleLinkOffered?: boolean;
}): Promise<NeutralReviewSubmissionRecord> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.contactId)) {
    throw new Error('Invalid tenantId or contactId');
  }
  if (input.jobId && !UUID_RE.test(input.jobId)) {
    throw new Error('Invalid jobId');
  }

  const jobId = input.jobId ?? null;
  const isVerifiedExperience = input.isVerifiedExperience ?? Boolean(jobId);
  const verificationMethod = input.verificationMethod ?? (jobId ? 'completed_service_job' : 'unverified');
  const feedbackText = input.feedbackText ?? '';
  const platform = input.platform ?? 'web';
  const googleLinkOffered = input.googleLinkOffered ?? true;

  if (!jobId && isVerifiedExperience) {
    throw new Error('Verified review experience requires a completed service job');
  }

  const [row] = jobId
    ? await adminSql`
        insert into public.google_reviews (
          tenant_id, contact_id, job_id, rating, feedback_text, status, platform,
          verification_method, is_verified_experience, google_link_offered
        )
        select ${input.tenantId}::uuid,
               ${input.contactId}::uuid,
               sj.id,
               ${input.rating},
               ${feedbackText},
               'submitted_neutral',
               ${platform},
               ${verificationMethod},
               ${isVerifiedExperience},
               ${googleLinkOffered}
          from public.service_jobs sj
         where sj.id = ${jobId}::uuid
           and sj.tenant_id = ${input.tenantId}::uuid
           and sj.contact_id = ${input.contactId}::uuid
           and sj.status = 'completed'
           and sj.completed_at is not null
        returning id, tenant_id, contact_id, job_id, rating::float8 as rating,
                  feedback_text, status, platform, verification_method,
                  is_verified_experience, google_link_offered, created_at
      `
    : await adminSql`
        insert into public.google_reviews (
          tenant_id, contact_id, job_id, rating, feedback_text, status, platform,
          verification_method, is_verified_experience, google_link_offered
        )
        select ${input.tenantId}::uuid,
               ${input.contactId}::uuid,
               null,
               ${input.rating},
               ${feedbackText},
               'submitted_neutral',
               ${platform},
               ${verificationMethod},
               ${isVerifiedExperience},
               ${googleLinkOffered}
          from public.contacts c
         where c.id = ${input.contactId}::uuid
           and c.tenant_id = ${input.tenantId}::uuid
        returning id, tenant_id, contact_id, job_id, rating::float8 as rating,
                  feedback_text, status, platform, verification_method,
                  is_verified_experience, google_link_offered, created_at
      `;

  if (!row) {
    throw new Error(
      jobId
        ? 'Completed service job not found for this contact and tenant'
        : 'Contact does not belong to tenant',
    );
  }

  return row as unknown as NeutralReviewSubmissionRecord;
}

export async function getTenantPricingCatalogRecord(tenantId: string) {
  const [row] = await adminSql`
    select pricing_catalog
      from public.tenants
     where id = ${tenantId}
     limit 1
  `;
  return row?.pricing_catalog ?? null;
}

export async function recordBallparkQuoteEstimate(input: {
  tenantId: string;
  contactId: string;
  projectType: string;
  scopeDetails: string;
  squareMeters: number | null;
  minDkkWithVat: number;
  maxDkkWithVat: number;
  midpointWithVat: number;
  notes: string;
  unitEconomics?: UnitEconomicsQuoteResult | null;
}) {
  const [inserted] = await adminSql`
    insert into public.project_estimates (
      tenant_id, contact_id, call_log_id, project_type, scope_details,
      square_meters, estimated_min_dkk, estimated_max_dkk, estimated_value_dkk, followup_notes,
      estimated_hours_min, estimated_hours_max,
      calendar_days_min, calendar_days_max,
      contingency_min_dkk, contingency_max_dkk,
      risk_factors_json, vat_included, unit_breakdown_json
    )
    select ${input.tenantId}, ${input.contactId}, null, ${input.projectType}, ${input.scopeDetails},
           ${input.squareMeters}, ${input.minDkkWithVat}, ${input.maxDkkWithVat}, ${input.midpointWithVat}, ${input.notes},
           ${input.unitEconomics?.duration.estimatedHoursMin ?? null},
           ${input.unitEconomics?.duration.estimatedHoursMax ?? null},
           ${input.unitEconomics?.duration.calendarDaysMin ?? null},
           ${input.unitEconomics?.duration.calendarDaysMax ?? null},
           ${input.unitEconomics?.riskAndContingency.contingencyMinIncVatDkk ?? null},
           ${input.unitEconomics?.riskAndContingency.contingencyMaxIncVatDkk ?? null},
           ${jsonb(input.unitEconomics?.riskAndContingency.riskFactors ?? [])}::jsonb,
           ${true},
           ${input.unitEconomics ? jsonb(input.unitEconomics) : null}::jsonb
     where exists (
       select 1 from public.contacts where id = ${input.contactId} and tenant_id = ${input.tenantId}
     )
    returning id
  `;
  if (!inserted) throw new Error('Estimate contact is outside the tenant');
  const estimateId = inserted.id as string;

  if (input.unitEconomics) {
    const ue = input.unitEconomics;
    const [calc] = await adminSql`
      insert into public.quote_calculations (
        tenant_id, estimate_id, template_id, engine_version,
        inputs_json, line_items_json,
        cost_materials_dkk, cost_labor_dkk, cost_fleet_dkk, cost_subcontractor_dkk, total_cogs_dkk,
        target_gross_margin, projected_gross_profit_dkk,
        quoted_ex_vat_min_dkk, quoted_ex_vat_max_dkk,
        quoted_inc_vat_min_dkk, quoted_inc_vat_max_dkk,
        contingency_inc_vat_min_dkk, contingency_inc_vat_max_dkk,
        estimated_hours_min, estimated_hours_max,
        calendar_days_min, calendar_days_max, risk_factors_json
      ) values (
        ${input.tenantId}, ${estimateId}, ${ue.templateId}, ${ue.engineVersion},
        ${jsonb({ catalogItemId: ue.catalogItemId, scopeValue: ue.scopeValue, roundtripKm: ue.roundtripKm, isEmergency: ue.isEmergency })}::jsonb,
        ${jsonb(ue.lineItems)}::jsonb,
        ${ue.costsExVatDkk.materials},
        ${ue.costsExVatDkk.labor},
        ${ue.costsExVatDkk.fleet},
        ${ue.costsExVatDkk.subcontractors},
        ${ue.costsExVatDkk.totalCogs},
        ${ue.economics.targetGrossMargin},
        ${ue.economics.projectedGrossProfitDkk},
        ${ue.economics.sellPriceExVatMinDkk},
        ${ue.economics.sellPriceExVatMaxDkk},
        ${ue.economics.sellPriceIncVatMinDkk},
        ${ue.economics.sellPriceIncVatMaxDkk},
        ${ue.riskAndContingency.contingencyMinIncVatDkk},
        ${ue.riskAndContingency.contingencyMaxIncVatDkk},
        ${ue.duration.estimatedHoursMin},
        ${ue.duration.estimatedHoursMax},
        ${ue.duration.calendarDaysMin},
        ${ue.duration.calendarDaysMax},
        ${jsonb(ue.riskAndContingency.riskFactors)}::jsonb
      )
      returning id
    `;
    if (calc?.id) {
      await adminSql`
        update public.project_estimates set calculation_id = ${calc.id} where id = ${estimateId}
      `;
    }
  }

  await adminSql`
    update public.contacts
       set estimated_value_dkk = ${input.midpointWithVat},
           pipeline_stage = case
             when ${Boolean(input.unitEconomics?.isEmergency)} then 'dire_escalated'::pipeline_stage
             when pipeline_stage in ('new_lead', 'contacted') then 'qualified'::pipeline_stage
             else pipeline_stage
           end,
           lead_score = greatest(lead_score, 85),
           updated_at = now()
     where id = ${input.contactId} and tenant_id = ${input.tenantId}
  `;

  return estimateId;
}


export async function getContactTenantIdRecord(contactId: string): Promise<string | null> {
  const rows = await adminSql`
    select tenant_id from public.contacts where id = ${contactId} limit 1
  `;
  return rows.length > 0 ? (rows[0].tenant_id as string) : null;
}

function parseJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

export async function loadTenantCostLedgerRecord(tenantId: string): Promise<TenantCostLedger | null> {
  const [profiles, materials, laborRoles, fleetProfiles, subcontractors, templates] = await Promise.all([
    adminSql`
      select vat_rate::float8, default_target_gross_margin::float8,
             default_material_markup_pct::float8, default_waste_factor_pct::float8,
             default_subcontractor_markup_pct::float8, overhead_allocation_pct::float8,
             default_contingency_pct::float8, uncertainty_band_pct::float8,
             billable_hours_per_day::float8, emergency_overtime_multiplier::float8
        from public.tenant_economic_profiles
       where tenant_id = ${tenantId} and is_active = true
       order by version desc
       limit 1
    `,
    adminSql`
      select supplier_name, supplier_sku, canonical_category, name, base_unit,
             net_unit_cost_dkk::float8, default_waste_pct::float8
        from public.supplier_materials
       where tenant_id = ${tenantId} and is_active = true
       order by effective_from desc, created_at desc
    `,
    adminSql`
      select role_code, role_name, base_hourly_wage_dkk::float8,
             effective_billable_cost_per_hour_dkk::float8,
             utilization_rate::float8,
             overtime_multiplier::float8,
             true as prefer_ok25_decomposition
        from public.labor_roles
       where tenant_id = ${tenantId} and is_active = true
    `,
    adminSql`
      select vehicle_class, label, fixed_dispatch_fee_dkk::float8,
             variable_dkk_per_km::float8, parking_toll_default_dkk::float8
        from public.fleet_cost_profiles
       where tenant_id = ${tenantId} and is_active = true
    `,
    adminSql`
      select rate_code, label, unit, unit_cost_ex_vat_dkk::float8,
             markup_pct_override::float8
        from public.subcontractor_rates
       where tenant_id = ${tenantId} and is_active = true
    `,
    adminSql`
      select id, catalog_item_id, name, trade_type, pricing_unit,
             default_scope_value::float8, min_scope_value::float8, max_scope_value::float8,
             bom_material_rules, labor_rules, fleet_rules, subcontractor_rules,
             curing_days_base, lead_time_days_base, inclusions_da, exclusions_da,
             risk_adders, emergency_supported, min_charge_ex_vat_dkk::float8,
             target_gross_margin_override::float8
        from public.trade_job_templates
       where tenant_id = ${tenantId} and is_active = true
    `,
  ]);

  if (templates.length === 0) return null;

  const profileRow = (profiles[0] as unknown as EconomicProfileRecord | undefined) ?? {
    vat_rate: 0.25,
    default_target_gross_margin: 0.30,
    default_material_markup_pct: 0.15,
    default_waste_factor_pct: 0.08,
    default_subcontractor_markup_pct: 0.12,
    overhead_allocation_pct: 0.05,
    default_contingency_pct: 0.15,
    uncertainty_band_pct: 0.10,
    billable_hours_per_day: 6.5,
    emergency_overtime_multiplier: 2.0,
  };

  return {
    profile: profileRow,
    materials: materials as unknown as SupplierMaterialRecord[],
    laborRoles: laborRoles as unknown as LaborRoleRecord[],
    fleetProfiles: fleetProfiles as unknown as FleetCostRecord[],
    subcontractors: subcontractors as unknown as SubcontractorRateRecord[],
    templates: (templates as unknown as Array<Record<string, unknown>>).map((row) => ({
      id: String(row.id),
      catalog_item_id: String(row.catalog_item_id),
      name: String(row.name),
      trade_type: String(row.trade_type),
      pricing_unit: row.pricing_unit as TradeTemplateRecord['pricing_unit'],
      default_scope_value: Number(row.default_scope_value),
      min_scope_value: Number(row.min_scope_value),
      max_scope_value: Number(row.max_scope_value),
      bom_material_rules: parseJsonField(row.bom_material_rules, []),
      labor_rules: parseJsonField(row.labor_rules, []),
      fleet_rules: parseJsonField(row.fleet_rules, {}),
      subcontractor_rules: parseJsonField(row.subcontractor_rules, []),
      curing_days_base: Number(row.curing_days_base ?? 0),
      lead_time_days_base: Number(row.lead_time_days_base ?? 0),
      inclusions_da: String(row.inclusions_da ?? ''),
      exclusions_da: String(row.exclusions_da ?? ''),
      risk_adders: parseJsonField(row.risk_adders, []),
      emergency_supported: Boolean(row.emergency_supported),
      min_charge_ex_vat_dkk: Number(row.min_charge_ex_vat_dkk ?? 0),
      target_gross_margin_override:
        row.target_gross_margin_override === null ? null : Number(row.target_gross_margin_override),
    })),
  };
}

export interface ActiveQuotePricingLessonRecord {
  id: string;
  catalogItemId: string | null;
  mistakeSummary: string;
  correctionRule: string;
  adjustmentPct: number;
  fixedAdderExVatDkk: number;
}

/**
 * Loads active contractor-taught quote pricing lessons for a tenant so future
 * Web, Chat, and Voice quotes deterministically apply learned adjustments.
 * Gracefully falls back to [] if migration 0033 has not yet been applied.
 */
export async function listActiveQuoteLessonsRecord(
  tenantId: string,
): Promise<ActiveQuotePricingLessonRecord[]> {
  if (!UUID_RE.test(tenantId)) return [];
  const rows = await adminSql`
    select id,
           catalog_item_id,
           mistake_summary,
           correction_rule,
           adjustment_pct::float8 as adjustment_pct,
           fixed_adder_ex_vat_dkk::float8 as fixed_adder_ex_vat_dkk
      from public.quote_pricing_lessons
     where tenant_id = ${tenantId}::uuid
       and is_active = true
     order by created_at desc
     limit 25
  `.catch(() => []);
  return (rows as unknown as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    catalogItemId: row.catalog_item_id ? String(row.catalog_item_id) : null,
    mistakeSummary: String(row.mistake_summary ?? ''),
    correctionRule: String(row.correction_rule ?? ''),
    adjustmentPct: Number(row.adjustment_pct ?? 0),
    fixedAdderExVatDkk: Number(row.fixed_adder_ex_vat_dkk ?? 0),
  }));
}

export async function recordScheduleFollowupsAdmin(
  tenantId: string,
  contactId: string,
  step1Iso: string,
  payload1: Record<string, unknown>,
  step2Iso: string,
  payload2: Record<string, unknown>,
  channel: 'sms' | 'whatsapp' = 'sms',
) {
  // Delegates to the single fail-closed PostgreSQL rule (0028): cancels stale pending rows
  // and inserts step 1 & 2 ONLY when an active matching consent grant exists for the
  // current tenant, contact, purpose, channel, and normalized endpoint.
  const rows = await adminSql`
    select id, tenant_id, contact_id, purpose, step, channel, destination_endpoint,
           consent_grant_id, scheduled_at, status, claimed_at, claim_token,
           delivery_attempt_at, delivered_at, provider_message_id, suppression_reason,
           payload, created_at, updated_at
      from public.schedule_quote_followups(
        ${tenantId}::uuid,
        ${contactId}::uuid,
        ${channel}::varchar,
        ${step1Iso}::timestamptz,
        ${jsonb(payload1 as postgres.JSONValue)}::jsonb,
        ${step2Iso}::timestamptz,
        ${jsonb(payload2 as postgres.JSONValue)}::jsonb,
        'quote_followup'::varchar
      )
  `;

  return rows;
}

export async function recordCancelPendingFollowupsAdmin(
  tenantId: string,
  contactId: string,
  reason: string,
): Promise<number> {
  const rows = await adminSql`
    update public.followup_sequences
       set status = 'cancelled',
           payload = payload || ${jsonb({ cancellation_reason: reason, cancelled_at: new Date().toISOString() })}::jsonb,
           updated_at = now()
     where tenant_id = ${tenantId}
       and contact_id = ${contactId}
       and status = 'pending'
    returning id
  `;
  return rows.length;
}

export async function recordSweepPendingFollowups(limit = 50) {
  // Claim-only sweep: public.claim_due_followups locks due rows with FOR UPDATE SKIP LOCKED,
  // suppresses legacy/unconsented/revoked rows, and returns ONLY currently authorized rows
  // transitioned to status='claimed' (never 'sent' without a delivery receipt).
  const rows = await adminSql`
    select id, tenant_id, contact_id, purpose, step, channel, destination_endpoint,
           consent_grant_id, scheduled_at, status, claimed_at, claim_token,
           suppression_reason, payload, created_at, updated_at
      from public.claim_due_followups(${limit})
  `;
  return rows;
}

export async function recordFollowupDeliveryResult(input: {
  followupId: string;
  claimToken: string;
  outcome: 'attempted' | 'sent' | 'failed' | 'suppressed';
  providerMessageId?: string | null;
  error?: string | null;
}) {
  const [row] = await adminSql`
    select id, tenant_id, contact_id, purpose, step, channel, destination_endpoint,
           consent_grant_id, scheduled_at, status, claimed_at, claim_token,
           delivery_attempt_at, delivered_at, provider_message_id, suppression_reason,
           payload, created_at, updated_at
      from public.record_followup_delivery_result(
        ${input.followupId}::uuid,
        ${input.claimToken}::uuid,
        ${input.outcome}::varchar,
        ${input.providerMessageId ?? null}::text,
        ${input.error ?? null}::text
      )
  `;
  return row ?? null;
}

/** Only reply to the authenticated user's persisted message. Derive its scope in SQL. */
export async function recordPortalCopilotReply(
  messageId: string, userId: string, body: string,
  attachments: postgres.JSONValue[], metadata: postgres.JSONValue,
) {
  const [row] = await adminSql`
    with _cfg as (
      select set_config('app.is_agency', 'true', true)
    ), reply as (
      insert into public.agency_client_messages
        (tenant_id, contact_id, sender_role, sender_ref, channel, kind, body, attachments, metadata)
      select m.tenant_id, m.contact_id, 'ai_copilot', null, 'web_chat', 'message',
             ${body}, ${jsonb(attachments)}, ${jsonb(metadata)}
        from public.agency_client_messages m
        left join public.agency_client_chat_state s on s.tenant_id = m.tenant_id
       cross join _cfg
       where m.id = ${messageId} and m.sender_role = 'client' and m.sender_ref = ${userId}
         and coalesce(s.ai_enabled, true)
      returning *
    ), mirror as (
      insert into public.client_chat_messages
        (id, tenant_id, contact_id, sender_role, channel, kind, body, attachments, metadata, created_at)
      select id, tenant_id, contact_id, sender_role::text, channel, kind::text, body, attachments, metadata, created_at
        from reply
    )
    select * from reply
  `;
  return row ? toMessage(row as unknown as MessageRow) : null;
}

export async function insertQuoteFollowupConsentGrantRecord(input: {
  tenantId: string;
  contactId: string;
  channel: 'sms' | 'whatsapp';
  expectedEndpoint?: string | null;
  normalizeEndpoint: (channel: 'sms' | 'whatsapp', raw: string | null | undefined) => string | null;
  renderWording: (input: { contractorName: string; channel: 'sms' | 'whatsapp'; copyVersion?: string }) => {
    copyVersion: string;
    contractorName: string;
    renderedWording: string;
    withdrawalNotice: string;
  };
  copyVersion?: string;
  authMechanism: 'authenticated_session' | 'signed_customer_link' | 'voice_recorded_opt_in';
  source: string;
  metadata?: Record<string, unknown>;
}) {
  const [scopeRow] = await adminSql`
    select t.name as tenant_name,
           c.phone_number as contact_phone
      from public.contacts c
      join public.tenants t on t.id = c.tenant_id
     where c.id = ${input.contactId}
       and c.tenant_id = ${input.tenantId}
     limit 1
  `;

  if (!scopeRow) {
    throw new Error('Contact does not belong to tenant');
  }

  const currentEndpoint = input.normalizeEndpoint(
    input.channel,
    scopeRow.contact_phone as string | null,
  );
  if (!currentEndpoint) {
    throw new Error('Contact has no valid phone number for consent endpoint binding');
  }

  if (input.expectedEndpoint) {
    const normalizedExpected = input.normalizeEndpoint(input.channel, input.expectedEndpoint);
    if (!normalizedExpected || normalizedExpected !== currentEndpoint) {
      throw new Error('Consent endpoint does not match contact current phone number');
    }
  }

  const copy = input.renderWording({
    contractorName: String(scopeRow.tenant_name),
    channel: input.channel,
    copyVersion: input.copyVersion,
  });

  const [grant] = await adminSql`
    insert into public.marketing_consent_grants (
      tenant_id,
      contact_id,
      purpose,
      channel,
      normalized_endpoint,
      contractor_name,
      copy_version,
      rendered_wording,
      withdrawal_notice,
      auth_mechanism,
      source,
      metadata
    ) values (
      ${input.tenantId},
      ${input.contactId},
      'quote_followup',
      ${input.channel},
      ${currentEndpoint},
      ${copy.contractorName},
      ${copy.copyVersion},
      ${copy.renderedWording},
      ${copy.withdrawalNotice},
      ${input.authMechanism},
      ${input.source},
      ${jsonb((input.metadata ?? {}) as Record<string, string | number | boolean | null>)}::jsonb
    )
    returning id, tenant_id, contact_id, purpose, channel, normalized_endpoint,
              contractor_name, copy_version, rendered_wording, withdrawal_notice,
              auth_mechanism, source, granted_at, last_used_at
  `;

  return grant;
}

export async function insertQuoteFollowupRevocationRecord(input: {
  tenantId: string;
  contactId?: string | null;
  endpoint?: string | null;
  channel: 'sms' | 'whatsapp' | 'all';
  revocationSource: string;
  reason?: string;
  idempotencyKey?: string | null;
  normalizeEndpoint: (channel: 'sms' | 'whatsapp' | 'all', raw: string | null | undefined) => string | null;
}) {
  let resolvedContactId = input.contactId ?? null;
  let normalizedEndpoint = input.normalizeEndpoint(input.channel, input.endpoint);

  if (resolvedContactId) {
    const [contact] = await adminSql`
      select id, phone_number
        from public.contacts
       where id = ${resolvedContactId}
         and tenant_id = ${input.tenantId}
       limit 1
    `;
    if (!contact) {
      throw new Error('Contact does not belong to tenant');
    }
    const contactEndpoint = input.normalizeEndpoint(
      input.channel,
      contact.phone_number as string | null,
    );
    if (normalizedEndpoint && contactEndpoint && normalizedEndpoint !== contactEndpoint) {
      throw new Error('Revocation endpoint does not match contact');
    }
    normalizedEndpoint = normalizedEndpoint ?? contactEndpoint;
  } else if (normalizedEndpoint) {
    const [contact] = await adminSql`
      select id
        from public.contacts
       where tenant_id = ${input.tenantId}
         and public.normalize_consent_endpoint('sms', phone_number) = ${normalizedEndpoint}
       limit 1
    `;
    resolvedContactId = (contact?.id as string | undefined) ?? null;
  }

  if (!normalizedEndpoint) {
    throw new Error('A valid phone endpoint or contact with phone is required for opt-out');
  }

  if (input.idempotencyKey) {
    const [inserted] = await adminSql`
      insert into public.marketing_consent_revocations (
        tenant_id,
        contact_id,
        purpose,
        channel,
        normalized_endpoint,
        revocation_source,
        reason,
        idempotency_key
      ) values (
        ${input.tenantId},
        ${resolvedContactId},
        'quote_followup',
        ${input.channel},
        ${normalizedEndpoint},
        ${input.revocationSource},
        ${input.reason ?? 'customer_opt_out'},
        ${input.idempotencyKey}
      )
      on conflict (tenant_id, idempotency_key)
        where idempotency_key is not null
        do nothing
      returning id, tenant_id, contact_id, grant_id, purpose, channel,
                normalized_endpoint, revocation_source, reason, revoked_at
    `;

    if (inserted) {
      return { revocation: inserted, idempotentReplay: false };
    }

    const [existing] = await adminSql`
      select id, tenant_id, contact_id, grant_id, purpose, channel,
             normalized_endpoint, revocation_source, reason, revoked_at
        from public.marketing_consent_revocations
       where tenant_id = ${input.tenantId}
         and idempotency_key = ${input.idempotencyKey}
       limit 1
    `;
    if (existing) {
      return { revocation: existing, idempotentReplay: true };
    }
  }

  const [revocation] = await adminSql`
    insert into public.marketing_consent_revocations (
      tenant_id,
      contact_id,
      purpose,
      channel,
      normalized_endpoint,
      revocation_source,
      reason,
      idempotency_key
    ) values (
      ${input.tenantId},
      ${resolvedContactId},
      'quote_followup',
      ${input.channel},
      ${normalizedEndpoint},
      ${input.revocationSource},
      ${input.reason ?? 'customer_opt_out'},
      null
    )
    returning id, tenant_id, contact_id, grant_id, purpose, channel,
              normalized_endpoint, revocation_source, reason, revoked_at
  `;

  return { revocation, idempotentReplay: false };
}

function normalizeReviewOptOutEndpoint(
  channel: 'sms' | 'whatsapp' | 'email' | 'web' | 'all',
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  let value = String(raw).trim();
  if (!value) return null;

  if (channel === 'sms' || channel === 'whatsapp') {
    if (value.startsWith('00')) value = `+${value.slice(2)}`;
    const digits = value.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) return null;
    return `+${digits}`;
  }

  if (channel === 'email' || value.includes('@')) {
    const lower = value.toLowerCase();
    return lower.indexOf('@') > 0 ? lower : null;
  }

  if (!/[a-z]/i.test(value)) {
    const normalizedPhone = value.startsWith('00') ? `+${value.slice(2)}` : value;
    const digits = normalizedPhone.replace(/\D/g, '');
    if (digits.length >= 7 && digits.length <= 15) {
      return `+${digits}`;
    }
  }

  return value.length >= 3 ? value : null;
}

export interface ReviewOptOutRevocationRecord {
  id: string;
  tenant_id: string;
  contact_id: string | null;
  grant_id: string | null;
  purpose: string;
  channel: string;
  normalized_endpoint: string;
  revocation_source: string;
  reason: string;
  revoked_at: string;
}

/**
 * Idempotently records a review invitation opt-out into marketing_consent_revocations
 * with purpose = 'review_invite' (or 'all') strictly scoped to tenantId.
 */
export async function insertReviewOptOutRevocationRecord(input: {
  tenantId: string;
  contactId?: string | null;
  endpoint?: string | null;
  channel?: 'sms' | 'whatsapp' | 'email' | 'web' | 'all';
  purpose?: 'review_invite' | 'all';
  revocationSource?: string;
  reason?: string;
  idempotencyKey?: string | null;
}): Promise<{ revocation: ReviewOptOutRevocationRecord; idempotentReplay: boolean }> {
  if (!UUID_RE.test(input.tenantId)) {
    throw new Error('Invalid tenantId');
  }
  const channel = input.channel ?? 'all';
  const purpose = input.purpose ?? 'review_invite';
  const revocationSource = input.revocationSource ?? 'review_opt_out';
  const reason = input.reason ?? 'customer_opt_out';

  let resolvedContactId = input.contactId ?? null;
  let normalizedEndpoint = normalizeReviewOptOutEndpoint(channel, input.endpoint);

  if (resolvedContactId) {
    if (!UUID_RE.test(resolvedContactId)) {
      throw new Error('Invalid contactId');
    }
    const [contact] = await adminSql`
      select id, phone_number, email
        from public.contacts
       where id = ${resolvedContactId}::uuid
         and tenant_id = ${input.tenantId}::uuid
       limit 1
    `;
    if (!contact) {
      throw new Error('Contact does not belong to tenant');
    }
    const phoneEndpoint = normalizeReviewOptOutEndpoint('sms', contact.phone_number as string | null);
    const emailEndpoint = normalizeReviewOptOutEndpoint('email', contact.email as string | null);
    normalizedEndpoint = normalizedEndpoint ?? phoneEndpoint ?? emailEndpoint ?? `contact:${resolvedContactId}`;
  } else if (normalizedEndpoint) {
    const [contact] = await adminSql`
      select id
        from public.contacts
       where tenant_id = ${input.tenantId}::uuid
         and (
           public.normalize_consent_endpoint('sms', phone_number) = ${normalizedEndpoint}
           or public.normalize_consent_endpoint('email', email) = ${normalizedEndpoint}
         )
       limit 1
    `;
    resolvedContactId = (contact?.id as string | undefined) ?? null;
  }

  if (!normalizedEndpoint || normalizedEndpoint.trim().length < 3) {
    throw new Error('A valid endpoint or contact is required for review opt-out');
  }

  if (input.idempotencyKey) {
    const [inserted] = await adminSql`
      insert into public.marketing_consent_revocations (
        tenant_id, contact_id, purpose, channel, normalized_endpoint,
        revocation_source, reason, idempotency_key
      ) values (
        ${input.tenantId}::uuid,
        ${resolvedContactId}::uuid,
        ${purpose},
        ${channel},
        ${normalizedEndpoint},
        ${revocationSource},
        ${reason},
        ${input.idempotencyKey}
      )
      on conflict (tenant_id, idempotency_key)
        where idempotency_key is not null
        do nothing
      returning id, tenant_id, contact_id, grant_id, purpose, channel,
                normalized_endpoint, revocation_source, reason, revoked_at
    `;

    if (inserted) {
      return {
        revocation: inserted as unknown as ReviewOptOutRevocationRecord,
        idempotentReplay: false,
      };
    }

    const [existing] = await adminSql`
      select id, tenant_id, contact_id, grant_id, purpose, channel,
             normalized_endpoint, revocation_source, reason, revoked_at
        from public.marketing_consent_revocations
       where tenant_id = ${input.tenantId}::uuid
         and idempotency_key = ${input.idempotencyKey}
       limit 1
    `;
    if (existing) {
      return {
        revocation: existing as unknown as ReviewOptOutRevocationRecord,
        idempotentReplay: true,
      };
    }
  }

  const [revocation] = await adminSql`
    insert into public.marketing_consent_revocations (
      tenant_id, contact_id, purpose, channel, normalized_endpoint,
      revocation_source, reason, idempotency_key
    ) values (
      ${input.tenantId}::uuid,
      ${resolvedContactId}::uuid,
      ${purpose},
      ${channel},
      ${normalizedEndpoint},
      ${revocationSource},
      ${reason},
      null
    )
    returning id, tenant_id, contact_id, grant_id, purpose, channel,
              normalized_endpoint, revocation_source, reason, revoked_at
  `;

  return {
    revocation: revocation as unknown as ReviewOptOutRevocationRecord,
    idempotentReplay: false,
  };
}

// ---------------------------------------------------------------------------
// Formal Offer Lifecycle, Overrun Alerts & Privacy Retention (0029)
// ---------------------------------------------------------------------------

export type ContractorQuoteKind = 'reviewed_estimate' | 'formal_offer';
export type ContractorQuoteStatus =
  | 'draft'
  | 'published'
  | 'accepted'
  | 'withdrawn'
  | 'superseded'
  | 'expired';
export type TradeCategory = 'construction' | 'technical_installation';
export type WithdrawalStatus = 'none' | 'active' | 'withdrawn' | 'lost_on_completion';

export const FORMAL_OFFER_ACCEPT_CTA_LABEL = 'Godkend tilbud med betalingspligt' as const;

export interface ContractorQuoteLineItem {
  label: string;
  quantity?: number;
  unit?: string;
  amountExVatDkk: number;
  category?: string;
}

export interface ComplaintBoardDescriptor {
  tradeCategory: TradeCategory;
  name: string;
  url: string;
}

export function getComplaintBoardForTrade(tradeCategory: TradeCategory): ComplaintBoardDescriptor {
  if (tradeCategory === 'technical_installation') {
    return {
      tradeCategory,
      name: 'Ankenævnet for Tekniske Installationer',
      url: 'https://www.el-vvs-anke.dk/',
    };
  }
  return {
    tradeCategory: 'construction',
    name: 'Byggeriets Ankenævn',
    url: 'https://www.byggerietsankenaevn.dk/',
  };
}

export interface AcceptedOfferSnapshot {
  snapshotVersion: number;
  quoteId: string;
  tenantId: string;
  contactId: string;
  versionNumber: number;
  quoteKind: ContractorQuoteKind;
  tradeCategory: TradeCategory;
  complaintBoard: ComplaintBoardDescriptor;
  title: string;
  scopeSummary: string;
  contractorName: string;
  cvrNumber: string;
  contractorContact: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  paymentTerms: string;
  personalizedPricingDisclosed: boolean;
  baseExVatDkk: number;
  vatRate: number;
  totalIncVatDkk: number;
  lineItems: unknown[];
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  expiresAt: string | null;
  acceptedAt: string;
  acceptedCtaLabel: string;
  earlyStartRequested: boolean;
  earlyStartAcknowledged: boolean;
  withdrawalNoticeDays: number;
  withdrawalStatus: 'active';
}

export interface ContractorQuoteRecord {
  id: string;
  tenant_id: string;
  contact_id: string;
  source_estimate_id: string | null;
  version_number: number;
  quote_kind: ContractorQuoteKind;
  status: ContractorQuoteStatus;
  trade_category: TradeCategory;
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
  withdrawal_status: WithdrawalStatus;
  withdrawn_at: string | null;
  completed_at: string | null;
  accepted_snapshot_json: AcceptedOfferSnapshot | null;
  accepted_artifact_sha256: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicFormalOfferRecord extends ContractorQuoteRecord {
  tenant_name: string;
  tenant_slug: string;
  owner_name: string;
  owner_email: string;
  owner_phone: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
}

export interface QuoteOverrunAlertRecord {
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

export interface PrivacyRetentionPurgeResult {
  media_purged: number;
  calls_anonymized: number;
  consent_grants_purged: number;
}

export class OfferTransitionError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 409) {
    super(message);
    this.name = 'OfferTransitionError';
    this.statusCode = statusCode;
  }
}


function mapContractorQuoteRow(row: Record<string, unknown>): ContractorQuoteRecord {
  return {
    ...(row as unknown as ContractorQuoteRecord),
    version_number: Number(row.version_number),
    base_ex_vat_dkk: Number(row.base_ex_vat_dkk),
    vat_rate: Number(row.vat_rate),
    total_inc_vat_dkk: Number(row.total_inc_vat_dkk),
    line_items_json: parseJsonField(row.line_items_json, []),
    accepted_snapshot_json: parseJsonField<AcceptedOfferSnapshot | null>(row.accepted_snapshot_json, null),
  };
}

export async function createContractorQuoteRecord(input: {
  tenantId: string;
  contactId: string;
  sourceEstimateId?: string | null;
  quoteKind: ContractorQuoteKind;
  tradeCategory?: TradeCategory;
  title: string;
  scopeSummary: string;
  contractorName?: string;
  cvrNumber?: string;
  contractorContact?: string;
  paymentTerms?: string;
  personalizedPricingDisclosed?: boolean;
  baseExVatDkk: number;
  vatRate?: number;
  totalIncVatDkk?: number;
  lineItems?: unknown[];
  reviewedByUserId?: string | null;
  expiresAt?: string | null;
}): Promise<ContractorQuoteRecord> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.contactId)) {
    throw new OfferTransitionError('Invalid tenantId or contactId', 400);
  }
  if (input.sourceEstimateId && !UUID_RE.test(input.sourceEstimateId)) {
    throw new OfferTransitionError('Invalid sourceEstimateId', 400);
  }
  if (input.reviewedByUserId && !UUID_RE.test(input.reviewedByUserId)) {
    throw new OfferTransitionError('Invalid reviewedByUserId', 400);
  }

  const vatRate = input.vatRate ?? 0.25;
  const baseExVatDkk = Math.round(input.baseExVatDkk * 100) / 100;
  const totalIncVatDkk =
    input.totalIncVatDkk !== undefined
      ? Math.round(input.totalIncVatDkk * 100) / 100
      : Math.round(baseExVatDkk * (1 + vatRate) * 100) / 100;

  if (baseExVatDkk < 0 || totalIncVatDkk < 0 || vatRate < 0 || vatRate > 0.5) {
    throw new OfferTransitionError('Invalid quote monetary amounts or VAT rate', 400);
  }

  const tradeCategory: TradeCategory = input.tradeCategory ?? 'construction';
  const paymentTerms = input.paymentTerms ?? 'Netto 14 dage efter aflevering';
  const personalizedPricingDisclosed = Boolean(input.personalizedPricingDisclosed);
  const lineItems = (input.lineItems ?? []) as postgres.JSONValue;
  const sourceEstimateId = input.sourceEstimateId ?? null;
  const reviewedByUserId = input.reviewedByUserId ?? null;

  const [row] = await adminSql`
    insert into public.contractor_quotes (
      tenant_id, contact_id, source_estimate_id, version_number,
      quote_kind, status, trade_category, title, scope_summary,
      contractor_name, cvr_number, contractor_contact, payment_terms,
      personalized_pricing_disclosed, base_ex_vat_dkk, vat_rate, total_inc_vat_dkk,
      line_items_json, reviewed_by_user_id, reviewed_at, expires_at
    )
    select c.tenant_id,
           c.id,
           ${sourceEstimateId}::uuid,
           coalesce((
             select max(q.version_number)
               from public.contractor_quotes q
              where q.tenant_id = c.tenant_id
                and q.contact_id = c.id
           ), 0) + 1,
           ${input.quoteKind},
           'draft',
           ${tradeCategory},
           ${input.title},
           ${input.scopeSummary},
           coalesce(nullif(btrim(${input.contractorName ?? ''}::text), ''), t.name),
           coalesce(${input.cvrNumber ?? ''}::text, ''),
           coalesce(
             nullif(btrim(${input.contractorContact ?? ''}::text), ''),
             concat_ws(' · ', nullif(t.owner_email, ''), nullif(t.owner_phone, ''))
           ),
           ${paymentTerms},
           ${personalizedPricingDisclosed},
           ${baseExVatDkk},
           ${vatRate},
           ${totalIncVatDkk},
           ${jsonb(lineItems)}::jsonb,
           ${reviewedByUserId}::uuid,
           case when ${reviewedByUserId}::uuid is not null then now() else null end,
           ${input.expiresAt ?? null}::timestamptz
      from public.contacts c
      join public.tenants t on t.id = c.tenant_id
     where c.id = ${input.contactId}::uuid
       and c.tenant_id = ${input.tenantId}::uuid
       and (
         ${sourceEstimateId}::uuid is null
         or exists (
           select 1
             from public.project_estimates pe
            where pe.id = ${sourceEstimateId}::uuid
              and pe.tenant_id = c.tenant_id
              and pe.contact_id = c.id
         )
       )
    returning
      id, tenant_id, contact_id, source_estimate_id, version_number,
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
      accepted_snapshot_json, accepted_artifact_sha256,
      created_at, updated_at
  `;

  if (!row) {
    throw new OfferTransitionError('Contact or source estimate does not belong to tenant', 403);
  }
  return mapContractorQuoteRow(row as Record<string, unknown>);
}

export async function publishContractorQuoteRecord(input: {
  tenantId: string;
  quoteId: string;
  reviewedByUserId: string;
  expiresAt?: string | null;
  contractorContact?: string | null;
}): Promise<ContractorQuoteRecord> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.quoteId) || !UUID_RE.test(input.reviewedByUserId)) {
    throw new OfferTransitionError('Invalid tenantId, quoteId, or reviewedByUserId', 400);
  }

  const [row] = await adminSql`
    with target as (
      select id, tenant_id, contact_id, quote_kind
        from public.contractor_quotes
       where id = ${input.quoteId}::uuid
         and tenant_id = ${input.tenantId}::uuid
         and status = 'draft'
         and exists (
           select 1 from public.users u where u.id = ${input.reviewedByUserId}::uuid and u.is_active
         )
       limit 1
    ),
    supersede as (
      update public.contractor_quotes q
         set status = 'superseded',
             updated_at = now()
        from target t
       where q.tenant_id = t.tenant_id
         and q.contact_id = t.contact_id
         and q.quote_kind = t.quote_kind
         and q.status = 'published'
         and q.id <> t.id
    )
    update public.contractor_quotes q
       set status = 'published',
           reviewed_by_user_id = ${input.reviewedByUserId}::uuid,
           reviewed_at = coalesce(q.reviewed_at, now()),
           published_at = now(),
           contractor_contact = coalesce(nullif(btrim(${input.contractorContact ?? ''}::text), ''), q.contractor_contact),
           expires_at = coalesce(${input.expiresAt ?? null}::timestamptz, q.expires_at, now() + interval '30 days'),
           updated_at = now()
      from target t
     where q.id = t.id
       and q.tenant_id = t.tenant_id
    returning
      q.id, q.tenant_id, q.contact_id, q.source_estimate_id, q.version_number,
      q.quote_kind, q.status, q.trade_category, q.title, q.scope_summary,
      q.contractor_name, q.cvr_number, q.contractor_contact, q.payment_terms,
      q.personalized_pricing_disclosed,
      q.base_ex_vat_dkk::float8 as base_ex_vat_dkk,
      q.vat_rate::float8 as vat_rate,
      q.total_inc_vat_dkk::float8 as total_inc_vat_dkk,
      q.line_items_json, q.reviewed_by_user_id, q.reviewed_at, q.published_at,
      q.expires_at, q.accepted_at, q.accepted_cta_label,
      q.early_start_requested, q.early_start_acknowledged,
      q.withdrawal_status, q.withdrawn_at, q.completed_at,
      q.accepted_snapshot_json, q.accepted_artifact_sha256,
      q.created_at, q.updated_at
  `;

  if (!row) {
    const [existing] = await adminSql`
      select status from public.contractor_quotes
       where id = ${input.quoteId}::uuid and tenant_id = ${input.tenantId}::uuid
       limit 1
    `;
    if (!existing) {
      throw new OfferTransitionError('Contractor quote not found', 404);
    }
    throw new OfferTransitionError(
      `Only draft quotes can be published (current status: ${String(existing.status)})`,
      409,
    );
  }

  return mapContractorQuoteRow(row as Record<string, unknown>);
}

export async function getPublicFormalOfferByTokenRecord(input: {
  tenantId: string;
  contactId: string;
  quoteId: string;
  versionNumber?: number;
}): Promise<PublicFormalOfferRecord | null> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.contactId) || !UUID_RE.test(input.quoteId)) {
    return null;
  }

  const [row] = await adminSql`
    select q.id, q.tenant_id, q.contact_id, q.source_estimate_id, q.version_number,
           q.quote_kind, q.status, q.trade_category, q.title, q.scope_summary,
           q.contractor_name, q.cvr_number, q.contractor_contact, q.payment_terms,
           q.personalized_pricing_disclosed,
           q.base_ex_vat_dkk::float8 as base_ex_vat_dkk,
           q.vat_rate::float8 as vat_rate,
           q.total_inc_vat_dkk::float8 as total_inc_vat_dkk,
           q.line_items_json, q.reviewed_by_user_id, q.reviewed_at, q.published_at,
           q.expires_at, q.accepted_at, q.accepted_cta_label,
           q.early_start_requested, q.early_start_acknowledged,
           q.withdrawal_status, q.withdrawn_at, q.completed_at,
           q.accepted_snapshot_json, q.accepted_artifact_sha256,
           q.created_at, q.updated_at,
           t.name as tenant_name, t.slug as tenant_slug,
           t.owner_name, t.owner_email, t.owner_phone,
           c.full_name as contact_name, c.email as contact_email, c.phone_number as contact_phone
      from public.contractor_quotes q
      join public.tenants t on t.id = q.tenant_id
      join public.contacts c on c.id = q.contact_id and c.tenant_id = q.tenant_id
     where q.id = ${input.quoteId}::uuid
       and q.tenant_id = ${input.tenantId}::uuid
       and q.contact_id = ${input.contactId}::uuid
       and q.quote_kind = 'formal_offer'
       and (${input.versionNumber ?? null}::int is null or q.version_number = ${input.versionNumber ?? null}::int)
     limit 1
  `;

  if (!row) return null;
  const base = mapContractorQuoteRow(row as Record<string, unknown>);
  return {
    ...base,
    tenant_name: String(row.tenant_name),
    tenant_slug: String(row.tenant_slug),
    owner_name: String(row.owner_name),
    owner_email: String(row.owner_email),
    owner_phone: String(row.owner_phone),
    contact_name: (row.contact_name as string | null) ?? null,
    contact_email: (row.contact_email as string | null) ?? null,
    contact_phone: (row.contact_phone as string | null) ?? null,
  };
}

/**
 * Atomically accepts a published, non-expired, human-reviewed formal offer,
 * freezing an immutable accepted_snapshot_json + SHA256 digest and binding
 * the exact CTA label 'Godkend tilbud med betalingspligt'.
 */
export async function acceptContractorQuoteRecord(input: {
  tenantId: string;
  contactId: string;
  quoteId: string;
  expectedVersionNumber?: number;
  acceptedCtaLabel?: string;
  earlyStartRequested?: boolean;
  earlyStartAcknowledged?: boolean;
}): Promise<ContractorQuoteRecord> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.contactId) || !UUID_RE.test(input.quoteId)) {
    throw new OfferTransitionError('Invalid tenantId, contactId, or quoteId', 400);
  }

  const ctaLabel = input.acceptedCtaLabel?.trim() ?? '';
  if (ctaLabel !== FORMAL_OFFER_ACCEPT_CTA_LABEL) {
    throw new OfferTransitionError(
      `Invalid acceptance CTA label; expected "${FORMAL_OFFER_ACCEPT_CTA_LABEL}"`,
      400,
    );
  }

  const earlyStartRequested = Boolean(input.earlyStartRequested);
  const earlyStartAcknowledged = Boolean(input.earlyStartAcknowledged);
  if (earlyStartRequested && !earlyStartAcknowledged) {
    throw new OfferTransitionError(
      'Early start request requires explicit acknowledgment of withdrawal rules',
      400,
    );
  }
  if (!earlyStartRequested && earlyStartAcknowledged) {
    throw new OfferTransitionError(
      'Early start acknowledgment cannot be set without requesting early start',
      400,
    );
  }

  const candidate = await getPublicFormalOfferByTokenRecord({
    tenantId: input.tenantId,
    contactId: input.contactId,
    quoteId: input.quoteId,
    versionNumber: input.expectedVersionNumber,
  });

  if (!candidate) {
    throw new OfferTransitionError('Formal offer not found for this contact and tenant', 404);
  }
  if (candidate.status === 'draft') {
    throw new OfferTransitionError('Draft offer cannot be accepted before contractor review and publish', 403);
  }
  if (candidate.status === 'accepted') {
    throw new OfferTransitionError('Formal offer has already been accepted', 409);
  }
  if (candidate.status === 'superseded') {
    throw new OfferTransitionError('Formal offer version has been superseded', 409);
  }
  if (candidate.status === 'withdrawn') {
    throw new OfferTransitionError('Formal offer has been withdrawn', 409);
  }
  if (candidate.status === 'expired' || (candidate.expires_at && new Date(candidate.expires_at).getTime() <= Date.now())) {
    throw new OfferTransitionError('Formal offer has expired', 410);
  }
  if (candidate.status !== 'published' || !candidate.reviewed_at) {
    throw new OfferTransitionError('Formal offer is not in an acceptable published state', 409);
  }

  const acceptedAtIso = new Date().toISOString();
  const snapshot: AcceptedOfferSnapshot = {
    snapshotVersion: 1,
    quoteId: candidate.id,
    tenantId: candidate.tenant_id,
    contactId: candidate.contact_id,
    versionNumber: candidate.version_number,
    quoteKind: candidate.quote_kind,
    tradeCategory: candidate.trade_category,
    complaintBoard: getComplaintBoardForTrade(candidate.trade_category),
    title: candidate.title,
    scopeSummary: candidate.scope_summary,
    contractorName: candidate.contractor_name,
    cvrNumber: candidate.cvr_number,
    contractorContact: candidate.contractor_contact,
    customerName: candidate.contact_name,
    customerEmail: candidate.contact_email,
    customerPhone: candidate.contact_phone,
    paymentTerms: candidate.payment_terms,
    personalizedPricingDisclosed: candidate.personalized_pricing_disclosed,
    baseExVatDkk: candidate.base_ex_vat_dkk,
    vatRate: candidate.vat_rate,
    totalIncVatDkk: candidate.total_inc_vat_dkk,
    lineItems: candidate.line_items_json,
    reviewedByUserId: candidate.reviewed_by_user_id,
    reviewedAt: candidate.reviewed_at,
    publishedAt: candidate.published_at,
    expiresAt: candidate.expires_at,
    acceptedAt: acceptedAtIso,
    acceptedCtaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
    earlyStartRequested,
    earlyStartAcknowledged,
    withdrawalNoticeDays: 14,
    withdrawalStatus: 'active',
  };

  const artifactSha256 = createHash('sha256')
    .update(JSON.stringify(snapshot))
    .digest('hex');

  const [updated] = await adminSql`
    update public.contractor_quotes
       set status = 'accepted',
           accepted_at = ${acceptedAtIso}::timestamptz,
           accepted_cta_label = ${FORMAL_OFFER_ACCEPT_CTA_LABEL},
           early_start_requested = ${earlyStartRequested},
           early_start_acknowledged = ${earlyStartAcknowledged},
           withdrawal_status = 'active',
           accepted_snapshot_json = ${jsonb(snapshot as unknown as postgres.JSONValue)}::jsonb,
           accepted_artifact_sha256 = ${artifactSha256},
           updated_at = now()
     where id = ${input.quoteId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and contact_id = ${input.contactId}::uuid
       and quote_kind = 'formal_offer'
       and status = 'published'
       and version_number = ${candidate.version_number}
       and reviewed_at is not null
       and (expires_at is null or expires_at > now())
    returning
      id, tenant_id, contact_id, source_estimate_id, version_number,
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
      accepted_snapshot_json, accepted_artifact_sha256,
      created_at, updated_at
  `;

  if (!updated) {
    throw new OfferTransitionError('Formal offer acceptance conflicted with a concurrent update', 409);
  }

  return mapContractorQuoteRow(updated as Record<string, unknown>);
}

/**
 * Records a timely consumer withdrawal within the 14-day statutory window.
 * Cannot override 'lost_on_completion' and is protected from subsequent completion
 * by the PostgreSQL guard_contractor_quotes_lifecycle() trigger.
 */
export async function recordCustomerWithdrawalRecord(input: {
  tenantId: string;
  quoteId: string;
  contactId?: string;
  withdrawnAt?: string;
}): Promise<ContractorQuoteRecord> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.quoteId)) {
    throw new OfferTransitionError('Invalid tenantId or quoteId', 400);
  }
  if (input.contactId && !UUID_RE.test(input.contactId)) {
    throw new OfferTransitionError('Invalid contactId', 400);
  }

  const effectiveWithdrawnAt = input.withdrawnAt ?? new Date().toISOString();

  const [updated] = await adminSql`
    update public.contractor_quotes
       set status = 'withdrawn',
           withdrawal_status = 'withdrawn',
           withdrawn_at = ${effectiveWithdrawnAt}::timestamptz,
           updated_at = now()
     where id = ${input.quoteId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and (${input.contactId ?? null}::uuid is null or contact_id = ${input.contactId ?? null}::uuid)
       and status = 'accepted'
       and withdrawal_status = 'active'
       and accepted_at is not null
       and ${effectiveWithdrawnAt}::timestamptz >= accepted_at
       and ${effectiveWithdrawnAt}::timestamptz <= accepted_at + interval '14 days'
    returning
      id, tenant_id, contact_id, source_estimate_id, version_number,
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
      accepted_snapshot_json, accepted_artifact_sha256,
      created_at, updated_at
  `;

  if (!updated) {
    const [existing] = await adminSql`
      select status, withdrawal_status, accepted_at
        from public.contractor_quotes
       where id = ${input.quoteId}::uuid
         and tenant_id = ${input.tenantId}::uuid
         and (${input.contactId ?? null}::uuid is null or contact_id = ${input.contactId ?? null}::uuid)
       limit 1
    `;
    if (!existing) {
      throw new OfferTransitionError('Formal offer not found', 404);
    }
    if (existing.withdrawal_status === 'withdrawn') {
      throw new OfferTransitionError('Formal offer has already been withdrawn', 409);
    }
    if (existing.withdrawal_status === 'lost_on_completion') {
      throw new OfferTransitionError(
        'Withdrawal right was lost upon full service completion with prior early-start consent',
        409,
      );
    }
    if (existing.status !== 'accepted' || !existing.accepted_at) {
      throw new OfferTransitionError('Only accepted formal offers can be withdrawn', 409);
    }
    throw new OfferTransitionError('14-day statutory withdrawal window has expired', 409);
  }

  return mapContractorQuoteRow(updated as Record<string, unknown>);
}

/**
 * Marks accepted formal offer work as completed.
 * Never overrides a timely withdrawal; transitions withdrawal_status to
 * 'lost_on_completion' ONLY when both early_start_requested and
 * early_start_acknowledged were affirmatively recorded at acceptance.
 */
export async function completeContractorQuoteWorkRecord(input: {
  tenantId: string;
  quoteId: string;
  completedAt?: string | null;
}): Promise<ContractorQuoteRecord> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.quoteId)) {
    throw new OfferTransitionError('Invalid tenantId or quoteId', 400);
  }

  const effectiveCompletedAt = input.completedAt ?? new Date().toISOString();

  const [updated] = await adminSql`
    update public.contractor_quotes
       set completed_at = ${effectiveCompletedAt}::timestamptz,
           withdrawal_status = case
             when early_start_requested = true and early_start_acknowledged = true
             then 'lost_on_completion'
             else withdrawal_status
           end,
           updated_at = now()
     where id = ${input.quoteId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and status = 'accepted'
       and withdrawal_status <> 'withdrawn'
    returning
      id, tenant_id, contact_id, source_estimate_id, version_number,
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
      accepted_snapshot_json, accepted_artifact_sha256,
      created_at, updated_at
  `;

  if (!updated) {
    const [existing] = await adminSql`
      select status, withdrawal_status from public.contractor_quotes
       where id = ${input.quoteId}::uuid and tenant_id = ${input.tenantId}::uuid
       limit 1
    `;
    if (!existing) {
      throw new OfferTransitionError('Formal offer not found', 404);
    }
    if (existing.withdrawal_status === 'withdrawn' || existing.status === 'withdrawn') {
      throw new OfferTransitionError('Timely consumer withdrawal cannot be overridden by completion', 409);
    }
    throw new OfferTransitionError('Only accepted formal offers can be completed', 409);
  }

  return mapContractorQuoteRow(updated as Record<string, unknown>);
}

/**
 * Evaluates a revised total against a contractor-reviewed estimate (never an AI ballpark)
 * on the same VAT-inclusive DKK basis. Triggers and idempotently persists a
 * quote_overrun_alerts row strictly when overrun > 15%.
 */
export async function createOrGetOverrunAlertRecord(input: {
  tenantId: string;
  contactId?: string;
  reviewedQuoteId: string;
  revisedIncVatDkk?: number;
  revisedExVatDkk?: number;
  idempotencyKey?: string;
}): Promise<{
  triggered: boolean;
  baselineIncVatDkk: number;
  revisedIncVatDkk: number;
  overrunPct: number;
  reviewedVersion: number;
  alert: QuoteOverrunAlertRecord | null;
  idempotentReplay: boolean;
}> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.reviewedQuoteId)) {
    throw new OfferTransitionError('Invalid tenantId or reviewedQuoteId', 400);
  }
  if (input.contactId && !UUID_RE.test(input.contactId)) {
    throw new OfferTransitionError('Invalid contactId', 400);
  }

  const [quote] = await adminSql`
    select id, tenant_id, contact_id, version_number, quote_kind, reviewed_at,
           vat_rate::float8 as vat_rate,
           total_inc_vat_dkk::float8 as total_inc_vat_dkk
      from public.contractor_quotes
     where id = ${input.reviewedQuoteId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and (${input.contactId ?? null}::uuid is null or contact_id = ${input.contactId ?? null}::uuid)
     limit 1
  `;

  if (!quote) {
    throw new OfferTransitionError('Reviewed baseline quote not found', 404);
  }
  if (quote.quote_kind !== 'reviewed_estimate' || !quote.reviewed_at) {
    throw new OfferTransitionError(
      'Overrun baseline must be a contractor-reviewed estimate, not an unreviewed draft or AI indication',
      409,
    );
  }

  const baselineIncVatDkk = Number(quote.total_inc_vat_dkk);
  if (!(baselineIncVatDkk > 0)) {
    throw new OfferTransitionError('Reviewed baseline total must be greater than zero', 400);
  }

  let revisedIncVatDkk: number;
  if (typeof input.revisedIncVatDkk === 'number' && Number.isFinite(input.revisedIncVatDkk)) {
    revisedIncVatDkk = Math.round(input.revisedIncVatDkk * 100) / 100;
  } else if (typeof input.revisedExVatDkk === 'number' && Number.isFinite(input.revisedExVatDkk)) {
    revisedIncVatDkk = Math.round(input.revisedExVatDkk * (1 + Number(quote.vat_rate)) * 100) / 100;
  } else {
    throw new OfferTransitionError('revisedIncVatDkk or revisedExVatDkk is required', 400);
  }

  if (revisedIncVatDkk < 0) {
    throw new OfferTransitionError('Revised total cannot be negative', 400);
  }

  // Exact integer øre comparison matching evaluateEstimateOverrunAlert (strictly > +15.00%)
  const baselineOre = Math.round(baselineIncVatDkk * 100);
  const revisedOre = Math.round(revisedIncVatDkk * 100);
  const overrunTriggered = revisedOre * 10_000 > baselineOre * 11_500;
  const overrunPct = Math.round((((revisedOre - baselineOre) / baselineOre) * 100) * 10000) / 10000;
  const reviewedVersion = Number(quote.version_number);

  if (!overrunTriggered) {
    return {
      triggered: false,
      baselineIncVatDkk,
      revisedIncVatDkk,
      overrunPct,
      reviewedVersion,
      alert: null,
      idempotentReplay: false,
    };
  }

  const idempotencyKey =
    input.idempotencyKey?.trim() ||
    `overrun:${quote.id}:v${reviewedVersion}:${revisedIncVatDkk.toFixed(2)}`;

  const [inserted] = await adminSql`
    insert into public.quote_overrun_alerts (
      tenant_id, contact_id, reviewed_quote_id, reviewed_version,
      baseline_inc_vat_dkk, revised_inc_vat_dkk, overrun_pct, idempotency_key, status
    ) values (
      ${quote.tenant_id}::uuid,
      ${quote.contact_id}::uuid,
      ${quote.id}::uuid,
      ${reviewedVersion},
      ${baselineIncVatDkk},
      ${revisedIncVatDkk},
      ${overrunPct},
      ${idempotencyKey},
      'open'
    )
    on conflict (tenant_id, reviewed_quote_id, reviewed_version, idempotency_key)
      do nothing
    returning
      id, tenant_id, contact_id, reviewed_quote_id, reviewed_version,
      baseline_inc_vat_dkk::float8 as baseline_inc_vat_dkk,
      revised_inc_vat_dkk::float8 as revised_inc_vat_dkk,
      overrun_pct::float8 as overrun_pct,
      idempotency_key, status, created_at
  `;

  if (inserted) {
    return {
      triggered: true,
      baselineIncVatDkk,
      revisedIncVatDkk,
      overrunPct,
      reviewedVersion,
      alert: inserted as unknown as QuoteOverrunAlertRecord,
      idempotentReplay: false,
    };
  }

  const [existing] = await adminSql`
    select
      id, tenant_id, contact_id, reviewed_quote_id, reviewed_version,
      baseline_inc_vat_dkk::float8 as baseline_inc_vat_dkk,
      revised_inc_vat_dkk::float8 as revised_inc_vat_dkk,
      overrun_pct::float8 as overrun_pct,
      idempotency_key, status, created_at
      from public.quote_overrun_alerts
     where tenant_id = ${quote.tenant_id}::uuid
       and reviewed_quote_id = ${quote.id}::uuid
       and reviewed_version = ${reviewedVersion}
       and idempotency_key = ${idempotencyKey}
     limit 1
  `;

  return {
    triggered: true,
    baselineIncVatDkk,
    revisedIncVatDkk,
    overrunPct,
    reviewedVersion,
    alert: (existing as unknown as QuoteOverrunAlertRecord | undefined) ?? null,
    idempotentReplay: true,
  };
}

/**
 * Lists expired, unheld contact_media file paths prior to DB purge so storage
 * cleanup can unlink raw files consistently.
 */
export async function listExpiredUnheldMediaFilesRecord(
  asOfIso?: string,
): Promise<Array<{ id: string; tenant_id: string; file_path: string }>> {
  const rows = asOfIso
    ? await adminSql`
        select id, tenant_id, file_path
          from public.contact_media
         where purged_at is null
           and legal_hold = false
           and retention_expires_at is not null
           and retention_expires_at <= ${asOfIso}::timestamptz
           and file_path <> '[PURGED]'
      `
    : await adminSql`
        select id, tenant_id, file_path
          from public.contact_media
         where purged_at is null
           and legal_hold = false
           and retention_expires_at is not null
           and retention_expires_at <= now()
           and file_path <> '[PURGED]'
      `;
  return rows as unknown as Array<{ id: string; tenant_id: string; file_path: string }>;
}

/**
 * Runs the owner-only PostgreSQL retention purge (0029), purging expired unheld
 * media payloads, anonymizing expired call transcripts/recordings, and pruning
 * expired revoked consent grants while keeping suppression records intact.
 */
export async function listExpiredUnheldCallRecordingsRecord(
  asOfIso?: string,
): Promise<Array<{ id: string; tenant_id: string; recording_path: string }>> {
  const rows = asOfIso
    ? await adminSql`
        select c.id, c.tenant_id, c.recording_path
          from public.call_logs c
         where c.created_at + interval '90 days' <= ${asOfIso}::timestamptz
           and c.recording_path is not null
           and not exists (
             select 1 from public.contact_media m
              where m.contact_id = c.contact_id and m.legal_hold = true
           )
      `
    : await adminSql`
        select c.id, c.tenant_id, c.recording_path
          from public.call_logs c
         where c.created_at + interval '90 days' <= now()
           and c.recording_path is not null
           and not exists (
             select 1 from public.contact_media m
              where m.contact_id = c.contact_id and m.legal_hold = true
           )
      `;
  return rows as unknown as Array<{ id: string; tenant_id: string; recording_path: string }>;
}

export async function runPrivacyRetentionPurgeRecord(
  asOfIso?: string,
  skipMediaIds: string[] = [],
  skipCallIds: string[] = [],
): Promise<PrivacyRetentionPurgeResult> {
  const [row] = asOfIso
    ? await adminSql`
        select media_purged, calls_anonymized, consent_grants_purged
          from public.purge_expired_privacy_records(${asOfIso}::timestamptz, ${skipMediaIds}::uuid[], ${skipCallIds}::uuid[])
      `
    : await adminSql`
        select media_purged, calls_anonymized, consent_grants_purged
          from public.purge_expired_privacy_records(now(), ${skipMediaIds}::uuid[], ${skipCallIds}::uuid[])
      `;

  return {
    media_purged: Number(row?.media_purged ?? 0),
    calls_anonymized: Number(row?.calls_anonymized ?? 0),
    consent_grants_purged: Number(row?.consent_grants_purged ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Public Showcase Auto-Lead Capture & Call Persistence
// ---------------------------------------------------------------------------

export async function upsertShowcaseLeadRecord(input: {
  tenantId: string;
  sessionId?: string;
  fullName: string;
  hasExplicitName: boolean;
  phoneNumber: string | null;
  preferredLanguage: 'da' | 'en';
  preferredChannel?: string;
  pipelineStage: 'new_lead' | 'contacted' | 'qualified' | 'dire_escalated';
  leadScore: number;
  memorySummary: string;
}): Promise<{ contactId: string; fullName: string; pipelineStage: string; leadScore: number }> {
  if (!UUID_RE.test(input.tenantId)) {
    throw new Error('Invalid tenantId');
  }
  const sessionTag = input.sessionId ? `[session:${input.sessionId.slice(0, 48)}]` : null;
  const cleanSummary =
    sessionTag && !input.memorySummary.includes(sessionTag)
      ? `${sessionTag} ${input.memorySummary}`.slice(0, 4000)
      : input.memorySummary.slice(0, 4000);

  let existingId: string | null = null;
  if (sessionTag) {
    const bySession = await adminSql`
      select id from public.contacts
       where tenant_id = ${input.tenantId}::uuid
         and coalesce(shared_memory_summary, '') like ${`%${sessionTag}%`}
       order by updated_at desc
       limit 1
    `;
    existingId = (bySession[0]?.id as string | undefined) ?? null;
  }
  if (!existingId && input.phoneNumber) {
    const byPhone = await adminSql`
      select id from public.contacts
       where tenant_id = ${input.tenantId}::uuid
         and phone_number = ${input.phoneNumber}
       order by updated_at desc
       limit 1
    `;
    existingId = (byPhone[0]?.id as string | undefined) ?? null;
  }

  if (existingId) {
    const [updated] = await adminSql`
      update public.contacts
         set full_name = case
               when ${input.hasExplicitName} then ${input.fullName.slice(0, 120)}
               else coalesce(nullif(full_name, ''), ${input.fullName.slice(0, 120)})
             end,
             phone_number = coalesce(${input.phoneNumber}, phone_number),
             pipeline_stage = case
               when ${input.pipelineStage} = 'dire_escalated' then 'dire_escalated'::pipeline_stage
               when pipeline_stage in ('new_lead', 'contacted') and ${input.pipelineStage} = 'qualified' then 'qualified'::pipeline_stage
               when pipeline_stage = 'new_lead' and ${input.pipelineStage} = 'contacted' then 'contacted'::pipeline_stage
               else pipeline_stage
             end,
             lead_score = greatest(coalesce(lead_score, 0), ${input.leadScore}),
             shared_memory_summary = left(${cleanSummary}, 12000),
             updated_at = now()
       where id = ${existingId}::uuid
         and tenant_id = ${input.tenantId}::uuid
      returning id, full_name, pipeline_stage::text as pipeline_stage, lead_score
    `;
    return {
      contactId: String(updated.id),
      fullName: String(updated.full_name ?? input.fullName),
      pipelineStage: String(updated.pipeline_stage ?? input.pipelineStage),
      leadScore: Number(updated.lead_score ?? input.leadScore),
    };
  }

  const [inserted] = await adminSql`
    insert into public.contacts (
      tenant_id, full_name, phone_number, preferred_language, preferred_channel,
      pipeline_stage, lead_score, shared_memory_summary
    ) values (
      ${input.tenantId}::uuid,
      ${input.fullName.slice(0, 120)},
      ${input.phoneNumber},
      ${input.preferredLanguage},
      ${input.preferredChannel ?? 'voice_instant_webrtc'},
      ${input.pipelineStage}::pipeline_stage,
      ${input.leadScore},
      ${cleanSummary}
    )
    returning id, full_name, pipeline_stage::text as pipeline_stage, lead_score
  `;

  return {
    contactId: String(inserted.id),
    fullName: String(inserted.full_name ?? input.fullName),
    pipelineStage: String(inserted.pipeline_stage ?? input.pipelineStage),
    leadScore: Number(inserted.lead_score ?? input.leadScore),
  };
}

export async function recordShowcaseCallRecord(input: {
  tenantId: string;
  tenantSlug: string;
  sessionId?: string;
  fullName: string;
  hasExplicitName: boolean;
  phoneNumber: string | null;
  preferredLanguage: 'da' | 'en';
  pipelineStage: 'new_lead' | 'contacted' | 'qualified' | 'dire_escalated';
  leadScore: number;
  memorySummary: string;
  durationSeconds: number;
  summary: string;
  transcript: unknown[];
}): Promise<{ contactId: string; callLogId: string | null }> {
  const lead = await upsertShowcaseLeadRecord({
    tenantId: input.tenantId,
    sessionId: input.sessionId,
    fullName: input.fullName,
    hasExplicitName: input.hasExplicitName,
    phoneNumber: input.phoneNumber,
    preferredLanguage: input.preferredLanguage,
    pipelineStage: input.pipelineStage,
    leadScore: input.leadScore,
    memorySummary: input.memorySummary,
  });

  const roomName = `showcase_${input.tenantSlug}_${(input.sessionId || Date.now().toString(36)).slice(0, 32)}`;
  const [callRow] = await adminSql`
    insert into public.call_logs (
      tenant_id, contact_id, room_name, channel, status,
      duration_seconds, summary, transcript_full
    ) values (
      ${input.tenantId}::uuid,
      ${lead.contactId}::uuid,
      ${roomName},
      'voice_instant_webrtc',
      'completed'::call_status,
      ${input.durationSeconds},
      ${input.summary.slice(0, 1500)},
      ${jsonb(input.transcript as postgres.JSONValue)}::jsonb
    )
    on conflict (room_name) do update
      set duration_seconds = excluded.duration_seconds,
          summary = excluded.summary,
          transcript_full = excluded.transcript_full,
          updated_at = now()
    returning id
  `.catch(() => []);

  return {
    contactId: lead.contactId,
    callLogId: callRow?.id ? String(callRow.id) : null,
  };
}

/**
 * Loads prior conversation memory and recent customer messages for a contact
 * so multimodal photo/video inspection has full property context and can
 * politely check contrasts against what the customer previously claimed.
 */
export async function getContactConversationContextRecord(
  tenantId: string,
  contactId: string,
): Promise<{
  sharedMemorySummary: string;
  recentCustomerMessages: string[];
}> {
  if (!UUID_RE.test(tenantId) || !UUID_RE.test(contactId)) {
    return { sharedMemorySummary: '', recentCustomerMessages: [] };
  }
  const [contactRows, messageRows] = await Promise.all([
    adminSql`
      select shared_memory_summary
        from public.contacts
       where id = ${contactId}::uuid
         and tenant_id = ${tenantId}::uuid
       limit 1
    `.catch(() => []),
    adminSql`
      select content
        from public.messages
       where tenant_id = ${tenantId}::uuid
         and contact_id = ${contactId}::uuid
         and sender = 'customer'
       order by created_at desc
       limit 6
    `.catch(() => []),
  ]);

  return {
    sharedMemorySummary: String(contactRows[0]?.shared_memory_summary ?? ''),
    recentCustomerMessages: (messageRows as unknown as Array<Record<string, unknown>>)
      .map((r) => String(r.content ?? '').trim())
      .filter(Boolean)
      .reverse(),
  };
}

function normalizeE164PhoneForSharedMemory(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = String(raw).trim();
  if (!value) return null;
  if (value.startsWith('00')) value = `+${value.slice(2)}`;
  const digits = value.replace(/\D/g, '');
  if (digits.length === 8) return `+45${digits}`;
  if (digits.length >= 7 && digits.length <= 15) return `+${digits}`;
  return null;
}

/**
 * Resolves or creates a tenant-scoped contact for an embedded website widget
 * or external messaging channel (SMS, Facebook Messenger, Instagram DM, WhatsApp).
 *
 * Shared Memory Bridge:
 * - Matches by normalized E.164 phone number FIRST so website/platform visitors
 *   who previously called (or call later) automatically share one contact row,
 *   one `shared_memory_summary`, and one cross-channel `messages` history.
 * - Falls back to a scoped `[visitor:<key>]` tag when anonymous so every
 *   website visitor stays strictly isolated until they share their phone number.
 */
export async function resolvePublicVisitorContactRecord(input: {
  tenantId: string;
  visitorKey: string;
  phoneNumber?: string | null;
  email?: string | null;
  fullName?: string | null;
  preferredChannel?: 'web_chat' | 'sms' | 'messenger' | 'whatsapp' | 'instagram' | 'email';
  language?: 'da' | 'en';
}): Promise<{
  contactId: string;
  linkedExistingPhoneContact: boolean;
  phoneNumber: string | null;
  preferredChannel: string;
}> {
  if (!UUID_RE.test(input.tenantId)) {
    throw new Error('Invalid tenantId');
  }
  const cleanKey = input.visitorKey.replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 80);
  if (!cleanKey) {
    throw new Error('Invalid visitorKey');
  }
  const visitorTag = `[visitor:${cleanKey}]`;
  const normalizedPhone = normalizeE164PhoneForSharedMemory(input.phoneNumber);
  const cleanEmail = input.email?.trim().toLowerCase().slice(0, 200) || null;
  const cleanName = input.fullName?.trim().slice(0, 120) || null;
  const channelPreference = input.preferredChannel ?? 'web_chat';
  const dbPreferredChannel = channelPreference === 'sms' ? 'sms' : 'web_chat';
  const language = input.language === 'en' ? 'en' : 'da';

  let existingByPhone: { id: string; phone_number: string | null } | null = null;
  if (normalizedPhone) {
    const rows = await adminSql`
      select id, phone_number
        from public.contacts
       where tenant_id = ${input.tenantId}::uuid
         and (
           phone_number = ${normalizedPhone}
           or (
             case
               when regexp_replace(coalesce(phone_number, ''), '[^0-9]', '', 'g') like '00%'
               then '+' || substr(regexp_replace(coalesce(phone_number, ''), '[^0-9]', '', 'g'), 3)
               when length(regexp_replace(coalesce(phone_number, ''), '[^0-9]', '', 'g')) = 8
               then '+45' || regexp_replace(coalesce(phone_number, ''), '[^0-9]', '', 'g')
               else '+' || regexp_replace(coalesce(phone_number, ''), '[^0-9]', '', 'g')
             end
           ) = ${normalizedPhone}
         )
       order by updated_at desc
       limit 1
    `;
    if (rows[0]?.id) {
      existingByPhone = {
        id: String(rows[0].id),
        phone_number: (rows[0].phone_number as string | null) ?? normalizedPhone,
      };
    }
  }

  let existingByVisitor: { id: string; phone_number: string | null } | null = null;
  const visitorRows = await adminSql`
    select id, phone_number
      from public.contacts
     where tenant_id = ${input.tenantId}::uuid
       and coalesce(shared_memory_summary, '') like ${`%${visitorTag}%`}
     order by updated_at desc
     limit 1
  `;
  if (visitorRows[0]?.id) {
    existingByVisitor = {
      id: String(visitorRows[0].id),
      phone_number: (visitorRows[0].phone_number as string | null) ?? null,
    };
  }

  const target = existingByPhone ?? existingByVisitor;
  if (target) {
    const channelNote =
      channelPreference !== 'web_chat'
        ? `Foretrukken kanal: ${channelPreference}`
        : null;
    await adminSql`
      update public.contacts
         set phone_number = coalesce(${normalizedPhone}, phone_number),
             email = coalesce(${cleanEmail}, email),
             full_name = coalesce(nullif(full_name, ''), ${cleanName}),
             shared_memory_summary = left(
               concat_ws(
                 E'\n',
                 nullif(shared_memory_summary, ''),
                 case
                   when coalesce(shared_memory_summary, '') like ${`%${visitorTag}%`} then null
                   else ${visitorTag}::text
                 end,
                 ${channelNote}::text
               ),
               12000
             ),
             updated_at = now()
       where id = ${target.id}::uuid
         and tenant_id = ${input.tenantId}::uuid
    `;
    return {
      contactId: target.id,
      linkedExistingPhoneContact: Boolean(existingByPhone),
      phoneNumber: normalizedPhone ?? target.phone_number,
      preferredChannel: channelPreference,
    };
  }

  const initialSummary = [
    visitorTag,
    channelPreference !== 'web_chat' ? `Foretrukken kanal: ${channelPreference}` : null,
  ]
    .filter(Boolean)
    .join(' ');

  const [inserted] = await adminSql`
    insert into public.contacts (
      tenant_id, full_name, phone_number, email, preferred_language, preferred_channel,
      pipeline_stage, lead_score, shared_memory_summary
    ) values (
      ${input.tenantId}::uuid,
      ${cleanName},
      ${normalizedPhone},
      ${cleanEmail},
      ${language},
      ${dbPreferredChannel}::channel_type,
      'new_lead'::pipeline_stage,
      40,
      ${initialSummary}
    )
    returning id, phone_number
  `;

  return {
    contactId: String(inserted.id),
    linkedExistingPhoneContact: false,
    phoneNumber: (inserted.phone_number as string | null) ?? normalizedPhone,
    preferredChannel: channelPreference,
  };
}

export interface ShowcasePricingReviewInput {
  tenantId: string;
  workspaceSlug: string;
  companyName: string;
  prospectName?: string | null;
  preferredChannel: 'sms' | 'call' | 'email';
  contactValue: string;
  preferredTimeWindow?: string | null;
  proposedPriceDkk: number;
  negotiated: boolean;
  modules: string[];
  summary: string;
  dossier: Record<string, unknown>;
}

/**
 * Persists a 1-glance Gagan pricing-approval dossier from the public demo
 * Owner Setup Assistant. Enforces the 7,500 DKK hard floor before write.
 */
export async function recordShowcasePricingReview(
  input: ShowcasePricingReviewInput,
): Promise<{ id: string; createdAt: string; proposedPriceDkk: number }> {
  if (!UUID_RE.test(input.tenantId)) {
    throw new Error('Invalid tenantId');
  }
  const price = Math.round(input.proposedPriceDkk);
  if (!Number.isFinite(price) || price < 7500) {
    throw new Error('Proposed price cannot be below the 7,500 DKK monthly floor');
  }

  const [row] = await adminSql`
    insert into public.showcase_pricing_reviews (
      tenant_id,
      workspace_slug,
      company_name,
      prospect_name,
      preferred_channel,
      contact_value,
      preferred_time_window,
      proposed_price_dkk,
      negotiated,
      modules_json,
      summary,
      dossier_json
    ) values (
      ${input.tenantId}::uuid,
      ${input.workspaceSlug.slice(0, 120)},
      ${input.companyName.slice(0, 180)},
      ${input.prospectName ? input.prospectName.slice(0, 120) : null},
      ${input.preferredChannel},
      ${input.contactValue.slice(0, 180)},
      ${input.preferredTimeWindow ? input.preferredTimeWindow.slice(0, 120) : null},
      ${price},
      ${Boolean(input.negotiated)},
      ${jsonb(input.modules as postgres.JSONValue)}::jsonb,
      ${input.summary.slice(0, 1200)},
      ${jsonb(input.dossier as postgres.JSONValue)}::jsonb
    )
    returning id, created_at, proposed_price_dkk
  `;

  if (!row?.id) {
    throw new Error('Failed to store pricing review dossier');
  }

  return {
    id: String(row.id),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    proposedPriceDkk: Number(row.proposed_price_dkk),
  };
}

