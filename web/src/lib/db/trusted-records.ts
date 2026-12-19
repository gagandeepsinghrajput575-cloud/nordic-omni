import { customerCategories } from '../ai/retrieval';
import { moneyDkk } from '../quotes/money';
import { buildConfirmationFromFrozenSnapshot } from '@/lib/quotes/frozen-confirmation';
import { buildCustomerFacingLineItems, detectPersonalizedPricingUsed, reconcileQuoteAmounts } from '@/lib/quotes/offer-integrity';
import path from 'node:path';
import type postgres from 'postgres';
import { toMessage, type MessageRow } from './client-chat';
import { adminSql, jsonb } from '@/lib/db/client';
import {
  generateProspectToken,
  hashProspectToken,
  type ObservedTestCallSummary,
  type ProspectSessionState,
  type ProspectTurn,
} from '@/lib/showcase/prospect-offer';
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
import {
  evaluateVisitorMatch,
  mergeProjectScope,
  normalizeProjectScope,
  type ProjectScopeState,
} from '@/lib/identity/customer-linking';
import { evaluateWithdrawalEligibility } from '@/lib/quotes/quote-compliance';

/**
 * Server-owned estimate/inspection history. No browser or portal code imports
 * this module, and migrations intentionally define no client INSERT policy for
 * either table. The chat route reaches these writes only after authentication-
 * independent contact lookup, Zod validation, and deterministic catalog pricing.
 */

export async function recordChatEstimate({
  tenantId,
  contactId,
  projectId = null,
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
  projectId?: string | null;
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
    if (projectId) {
      const [owned] = await tx`
        select id from public.customer_projects
        where tenant_id = ${tenantId}::uuid and contact_id = ${contactId}::uuid
          and id = ${projectId}::uuid for share
      `;
      if (!owned) throw new Error('Project does not belong to this customer');
    }
    // Pre-0042 schemas have no project_id column (and no customer_projects table).
    // Mirror requestChatInspection: try the project-linked write in a savepoint,
    // then fall back to the legacy insert instead of aborting the whole turn.
    const isMissingRelationOrColumn = (err: unknown): boolean => {
      const code = (err as { code?: string } | null)?.code;
      return code === '42703' || code === '42P01' || code === '42P10';
    };

    const insertEstimate = (db: typeof tx, withProjectColumn: boolean) =>
      withProjectColumn && projectId
        ? db`
            insert into project_estimates (
              tenant_id, contact_id, project_id, call_log_id, project_type, scope_details,
              square_meters, estimated_min_dkk, estimated_max_dkk,
              estimated_value_dkk, followup_notes,
              estimated_hours_min, estimated_hours_max,
              calendar_days_min, calendar_days_max,
              contingency_min_dkk, contingency_max_dkk,
              risk_factors_json, vat_included, unit_breakdown_json
            )
            select ${tenantId}, ${contactId}, ${projectId}::uuid, null, ${projectType}, ${scopeDetails},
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
          `
        : db`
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

    const rows = projectId
      ? await tx
          .savepoint(async (sp) => insertEstimate(sp, true))
          .catch(async (err: unknown) => {
            if (!isMissingRelationOrColumn(err)) throw err;
            return insertEstimate(tx, false);
          })
      : await insertEstimate(tx, false);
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

    if (projectId) {
      await tx
        .savepoint(async (sp) => {
          await sp`
            update public.customer_projects
               set project_type = coalesce(nullif(${projectType}, ''), project_type),
                   estimated_min_dkk = ${minimum},
                   estimated_max_dkk = ${maximum},
                   estimated_value_dkk = ${midpoint},
                   pipeline_stage = case
                     when pipeline_stage in ('new_lead', 'contacted', 'qualified')
                     then 'qualified'::pipeline_stage else pipeline_stage end,
                   updated_at = now()
             where id = ${projectId}::uuid
               and tenant_id = ${tenantId}::uuid
               and contact_id = ${contactId}::uuid
          `;
        })
        .catch(() => undefined);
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
             shared_memory_summary = right(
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
        ${JSON.stringify({ contactId, projectId, catalogItemId, estimatedValueDkk: midpoint })}::jsonb
      )
    `;
    return rows[0].id as string;
  });
}

export async function requestChatInspection({
  tenantId,
  contactId,
  projectId = null,
  requestedTimeText,
  address,
  notes,
}: {
  tenantId: string;
  contactId: string;
  projectId?: string | null;
  requestedTimeText: string;
  address: string;
  notes: string;
}): Promise<string> {
  return adminSql.begin(async (tx) => {
    if (projectId) {
      const [owned] = await tx`
        select id from public.customer_projects
        where tenant_id = ${tenantId}::uuid and contact_id = ${contactId}::uuid
          and id = ${projectId}::uuid for share
      `;
      if (!owned) throw new Error('Project does not belong to this customer');
    }
    const cleanTime = requestedTimeText.trim();
    const cleanAddress = address.trim();
    const cleanNotes = notes.trim();

    // Serialize concurrent retries per (tenant, contact, project) so even schemas
    // without migrations 0041/0042 create at most one pending visit per project.
    await tx`select pg_advisory_xact_lock(hashtext(${`inspection:${tenantId}:${contactId}:${projectId ?? 'none'}`}))`;

    const isMissingConstraintOrColumn = (err: unknown): boolean => {
      const code = (err as { code?: string } | null)?.code;
      return code === '42703' || code === '42P10';
    };

    const lockedManualUpsert = async (withProjectColumn: boolean) => {
      const existingRows = withProjectColumn && projectId
        ? await tx`
            select id, requested_time_text, address, notes
              from inspection_requests
             where tenant_id = ${tenantId}
               and contact_id = ${contactId}
               and project_id = ${projectId}::uuid
               and status = 'requested'
             order by updated_at desc, created_at desc
             limit 1
             for update
          `
        : withProjectColumn
          ? await tx`
              select id, requested_time_text, address, notes
                from inspection_requests
               where tenant_id = ${tenantId}
                 and contact_id = ${contactId}
                 and project_id is null
                 and status = 'requested'
               order by updated_at desc, created_at desc
               limit 1
               for update
            `
          : await tx`
              select id, requested_time_text, address, notes
                from inspection_requests
               where tenant_id = ${tenantId}
                 and contact_id = ${contactId}
                 and status = 'requested'
               order by updated_at desc, created_at desc
               limit 1
               for update
            `;

      if (existingRows[0]?.id) {
        return tx`
          update inspection_requests
             set requested_time_text = coalesce(nullif(${cleanTime}, ''), requested_time_text),
                 address = coalesce(nullif(${cleanAddress}, ''), address),
                 notes = case
                   when ${cleanNotes} = '' then notes
                   when notes = '' then ${cleanNotes}
                   when position(${cleanNotes} in notes) > 0 then notes
                   else left(notes || E'\n' || ${cleanNotes}, 2000)
                 end,
                 updated_at = now()
           where id = ${String(existingRows[0].id)}::uuid
             and tenant_id = ${tenantId}
          returning id, false as inserted
        `;
      }

      if (withProjectColumn) {
        return tx`
          insert into inspection_requests (
            tenant_id, contact_id, project_id, call_log_id, requested_time_text, address, notes, status
          )
          select ${tenantId}, ${contactId}, ${projectId}::uuid, null, ${cleanTime}, ${cleanAddress}, ${cleanNotes}, 'requested'
          where exists (
            select 1 from contacts where id = ${contactId} and tenant_id = ${tenantId}
          )
          returning id, true as inserted
        `;
      }

      return tx`
        insert into inspection_requests (
          tenant_id, contact_id, call_log_id, requested_time_text, address, notes, status
        )
        select ${tenantId}, ${contactId}, null, ${cleanTime}, ${cleanAddress}, ${cleanNotes}, 'requested'
        where exists (
          select 1 from contacts where id = ${contactId} and tenant_id = ${tenantId}
        )
        returning id, true as inserted
      `;
    };

    const rows = projectId
      ? await tx
          .savepoint(async (sp) =>
            sp`
              insert into inspection_requests (
                tenant_id, contact_id, project_id, call_log_id, requested_time_text, address, notes, status
              )
              select ${tenantId}, ${contactId}, ${projectId}::uuid, null, ${cleanTime}, ${cleanAddress}, ${cleanNotes}, 'requested'
              where exists (
                select 1 from contacts where id = ${contactId} and tenant_id = ${tenantId}
              )
              on conflict (tenant_id, contact_id, project_id) where status = 'requested' and project_id is not null
              do update set
                requested_time_text = coalesce(nullif(excluded.requested_time_text, ''), inspection_requests.requested_time_text),
                address = coalesce(nullif(excluded.address, ''), inspection_requests.address),
                notes = case
                  when excluded.notes = '' then inspection_requests.notes
                  when inspection_requests.notes = '' then excluded.notes
                  when position(excluded.notes in inspection_requests.notes) > 0 then inspection_requests.notes
                  else left(inspection_requests.notes || E'\n' || excluded.notes, 2000)
                end,
                updated_at = now()
              returning id, (xmax = 0) as inserted
            `,
          )
          .catch(async (err: unknown) => {
            if (!isMissingConstraintOrColumn(err)) throw err;
            const code = (err as { code?: string } | null)?.code;
            return lockedManualUpsert(code !== '42703');
          })
      : await tx
          .savepoint(async (sp) =>
            sp`
              insert into inspection_requests (
                tenant_id, contact_id, call_log_id, requested_time_text, address, notes, status
              )
              select ${tenantId}, ${contactId}, null, ${cleanTime}, ${cleanAddress}, ${cleanNotes}, 'requested'
              where exists (
                select 1 from contacts where id = ${contactId} and tenant_id = ${tenantId}
              )
              on conflict (tenant_id, contact_id) where status = 'requested' and project_id is null
              do update set
                requested_time_text = coalesce(nullif(excluded.requested_time_text, ''), inspection_requests.requested_time_text),
                address = coalesce(nullif(excluded.address, ''), inspection_requests.address),
                notes = case
                  when excluded.notes = '' then inspection_requests.notes
                  when inspection_requests.notes = '' then excluded.notes
                  when position(excluded.notes in inspection_requests.notes) > 0 then inspection_requests.notes
                  else left(inspection_requests.notes || E'\n' || excluded.notes, 2000)
                end,
                updated_at = now()
              returning id, (xmax = 0) as inserted
            `,
          )
          .catch(async (err: unknown) => {
            if (!isMissingConstraintOrColumn(err)) throw err;
            // Pre-0042 schema fallback (0041 unique index on (tenant_id, contact_id) where status = 'requested').
            return tx
              .savepoint(async (sp2) =>
                sp2`
                  insert into inspection_requests (
                    tenant_id, contact_id, call_log_id, requested_time_text, address, notes, status
                  )
                  select ${tenantId}, ${contactId}, null, ${cleanTime}, ${cleanAddress}, ${cleanNotes}, 'requested'
                  where exists (
                    select 1 from contacts where id = ${contactId} and tenant_id = ${tenantId}
                  )
                  on conflict (tenant_id, contact_id) where status = 'requested'
                  do update set
                    requested_time_text = coalesce(nullif(excluded.requested_time_text, ''), inspection_requests.requested_time_text),
                    address = coalesce(nullif(excluded.address, ''), inspection_requests.address),
                    notes = case
                      when excluded.notes = '' then inspection_requests.notes
                      when inspection_requests.notes = '' then excluded.notes
                      when position(excluded.notes in inspection_requests.notes) > 0 then inspection_requests.notes
                      else left(inspection_requests.notes || E'\n' || excluded.notes, 2000)
                    end,
                    updated_at = now()
                  returning id, (xmax = 0) as inserted
                `,
              )
              .catch(async (err2: unknown) => {
                if (!isMissingConstraintOrColumn(err2)) throw err2;
                // Pre-0041 schema fallback (no partial unique index yet; serialized by pg_advisory_xact_lock).
                return lockedManualUpsert(false);
              });
          });
    if (!rows[0]) throw new Error('Inspection contact is outside the tenant');

    await tx`
      insert into ui_command_events (tenant_id, command_type, payload)
      values (
        ${tenantId}, 'INSPECTION_REQUESTED',
        ${JSON.stringify({ contactId, projectId, status: 'requested', deduplicated: !rows[0].inserted })}::jsonb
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
           t.default_language::text as default_language, t.status, t.workspace_type, t.ai_auto_reply_default,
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
  vat_included?: boolean;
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
         and category in ${adminSql(customerCategories.filter(category => category !== 'researched_resource'))}
       order by priority desc, category, title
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

/**
 * Stores a media path that is portable between machines.
 *
 * The uploader writes under `<cwd>/data/media/...`, but storing that absolute
 * path baked the developer's home directory into the database
 * (`/Users/<name>/.../web/data/media/...`). Existing readers resolve the stored
 * value against `process.cwd()`, so a cwd-relative path like
 * `data/media/<tenant>/<contact>/<file>` keeps working on every host while
 * containing no machine-specific prefix.
 */
export function toStoredMediaPath(filePath: string, cwd: string = process.cwd()): string {
  const mediaRoot = path.resolve(cwd, 'data', 'media');
  const resolved = path.resolve(cwd, filePath);
  if (resolved === mediaRoot || resolved.startsWith(mediaRoot + path.sep)) {
    return path.relative(cwd, resolved).split(path.sep).join('/');
  }
  return filePath;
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
      ${input.fileId}, ${input.tenantId}, ${input.contactId}, ${toStoredMediaPath(input.filePath)},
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
       set shared_memory_summary = right(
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
             feriepenge_pct::float8,
             sh_fritvalg_pct::float8,
             employer_pension_pct::float8,
             social_atp_aubi_dkk_per_hour::float8,
             -- Only decompose when a stored wage and the stored payroll
             -- components exist; never hardcode the preference.
             (
               base_hourly_wage_dkk is not null
               and feriepenge_pct is not null
               and sh_fritvalg_pct is not null
               and employer_pension_pct is not null
             ) as prefer_ok25_decomposition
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
    // Stored feriepenge/SH-fritvalg/employer-pension/utilization values now flow
    // into the OK25 decomposition. social_atp_aubi_dkk_per_hour and a stored
    // trade agreement have no consumer in LaborRoleRecord (the engine infers the
    // agreement from role_code and the generated effective rate already includes
    // ATP/AUBI), so mapping them onto another field would double count.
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
  durableConfirmationDeliveredAtIso?: string;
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
  confirmationEmail?: string;
  confirmationPhone?: string;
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
  receipt_acknowledged_at: string | null;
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
  projectId?: string | null;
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
  idempotencyKey?: string | null;
}): Promise<ContractorQuoteRecord & { idempotentReplay?: boolean }> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.contactId)) {
    throw new OfferTransitionError('Invalid tenantId or contactId', 400);
  }
  if (input.projectId && !UUID_RE.test(input.projectId)) {
    throw new OfferTransitionError('Invalid projectId', 400);
  }
  if (input.sourceEstimateId && !UUID_RE.test(input.sourceEstimateId)) {
    throw new OfferTransitionError('Invalid sourceEstimateId', 400);
  }
  if (input.reviewedByUserId && !UUID_RE.test(input.reviewedByUserId)) {
    throw new OfferTransitionError('Invalid reviewedByUserId', 400);
  }

  const vatRate = input.vatRate ?? 0.25;
  const baseExVatDkk = moneyDkk(input.baseExVatDkk);
  const totalIncVatDkk =
    input.totalIncVatDkk !== undefined
      ? moneyDkk(input.totalIncVatDkk)
      : moneyDkk(baseExVatDkk, vatRate);

  if (baseExVatDkk < 0 || totalIncVatDkk < 0 || vatRate < 0 || vatRate > 0.5) {
    throw new OfferTransitionError('Invalid quote monetary amounts or VAT rate', 400);
  }

  const tradeCategory: TradeCategory = input.tradeCategory ?? 'construction';
  const paymentTerms = input.paymentTerms ?? 'Netto 14 dage efter aflevering';
  const personalizedPricingDisclosed = Boolean(input.personalizedPricingDisclosed);
  const lineItems = (input.lineItems ?? []) as postgres.JSONValue;
  const sourceEstimateId = input.sourceEstimateId ?? null;
  const reviewedByUserId = input.reviewedByUserId ?? null;
  const cleanIdemKey = input.idempotencyKey?.trim().slice(0, 200) || null;

  return adminSql.begin(async (tx) => {
    // Serialize concurrent idempotency-key retries across the tenant before acquiring the per-contact lock.
    if (cleanIdemKey) {
      await tx`select pg_advisory_xact_lock(hashtext(${`${input.tenantId}:idem:${cleanIdemKey}`}))`;
    }
    // Serialize concurrent version allocation per (tenant, contact) to prevent version_number races.
    await tx`select pg_advisory_xact_lock(hashtext(${`${input.tenantId}:${input.contactId}`}))`;

    let projectId = input.projectId ?? null;
    if (sourceEstimateId) {
      const [estimate] = await tx`
        select to_jsonb(pe)->>'project_id' as project_id from public.project_estimates pe
         where pe.id = ${sourceEstimateId}::uuid and pe.contact_id = ${input.contactId}::uuid
           and pe.tenant_id = ${input.tenantId}::uuid for share
      `;
      if (!estimate || (projectId && estimate.project_id && estimate.project_id !== projectId)) {
        throw new OfferTransitionError('Estimate does not match this customer or project', 400);
      }
      projectId = projectId ?? (estimate.project_id ? String(estimate.project_id) : null);
    }
    if (projectId) {
      const [project] = await tx`
        select id from public.customer_projects
        where id = ${projectId}::uuid and tenant_id = ${input.tenantId}::uuid
          and contact_id = ${input.contactId}::uuid for share
      `;
      if (!project) throw new OfferTransitionError('Project does not belong to this customer', 400);
    }

    let idempotencyColumnAvailable = true;
    if (cleanIdemKey) {
      const existingLookup = await tx
        .savepoint(async (sp) => {
          const [row] = await sp`
            select
              id, tenant_id, contact_id, project_id, source_estimate_id, version_number,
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
              from public.contractor_quotes
             where tenant_id = ${input.tenantId}::uuid
               and idempotency_key = ${cleanIdemKey}
             limit 1
          `;
          return { supported: true as const, existing: row ?? null };
        })
        .catch((err: unknown) => {
          const code = (err as { code?: string } | null)?.code;
          if (code === '42703') {
            return { supported: false as const, existing: null };
          }
          throw err;
        });
      idempotencyColumnAvailable = existingLookup.supported;
      if (!idempotencyColumnAvailable) {
        throw new OfferTransitionError('Retry-safe quote creation requires database migration 0042.', 409);
      }
      const existing = existingLookup.existing;
      if (existing) {
        if (String(existing.contact_id) !== input.contactId) {
          throw new OfferTransitionError(
            'Idempotency key is already bound to a different contact',
            409,
          );
        }
        const [match] = await tx`
          select id from public.contractor_quotes
           where id = ${existing.id}::uuid
             and tenant_id = ${input.tenantId}::uuid
             and project_id is not distinct from ${projectId}::uuid
             and source_estimate_id is not distinct from ${sourceEstimateId}::uuid
             and quote_kind = ${input.quoteKind} and trade_category = ${tradeCategory}
             and title = ${input.title} and scope_summary = ${input.scopeSummary}
             and base_ex_vat_dkk = ${baseExVatDkk} and vat_rate = ${vatRate}
             and total_inc_vat_dkk = ${totalIncVatDkk} and line_items_json = ${jsonb(lineItems)}::jsonb
             and payment_terms = ${paymentTerms} and personalized_pricing_disclosed = ${personalizedPricingDisclosed}
             and cvr_number = ${input.cvrNumber ?? ''}
             and (${!input.contractorName} or contractor_name = ${input.contractorName?.trim() ?? ''})
             and (${!input.contractorContact} or contractor_contact = ${input.contractorContact?.trim() ?? ''})
             and (${!input.expiresAt} or expires_at = ${input.expiresAt ?? null}::timestamptz)
        `;
        if (!match) throw new OfferTransitionError('This retry key belongs to a different quote payload', 409);
        return {
          ...mapContractorQuoteRow(existing as Record<string, unknown>),
          idempotentReplay: true,
        };
      }
    }

    const [row] = projectId || (cleanIdemKey && idempotencyColumnAvailable)
      ? await tx`
          insert into public.contractor_quotes (
            tenant_id, contact_id, project_id, source_estimate_id, version_number,
            quote_kind, status, trade_category, title, scope_summary,
            contractor_name, cvr_number, contractor_contact, payment_terms,
            personalized_pricing_disclosed, base_ex_vat_dkk, vat_rate, total_inc_vat_dkk,
            line_items_json, reviewed_by_user_id, reviewed_at, expires_at, idempotency_key
          )
          select c.tenant_id,
                 c.id,
                 ${projectId}::uuid,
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
                 ${input.expiresAt ?? null}::timestamptz,
                 ${cleanIdemKey}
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
        `
      : await tx`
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
    return {
      ...mapContractorQuoteRow(row as Record<string, unknown>),
      idempotentReplay: false,
    };
  });
}

/**
 * Edits an unpublished draft formal offer or reviewed estimate in place.
 * Published, accepted, withdrawn, expired, and superseded offers are immutable.
 */
export async function updateContractorQuoteDraftRecord(input: {
  tenantId: string;
  quoteId: string;
  reviewedByUserId: string;
  reviewOnly?: boolean;
  expectedUpdatedAt?: string;
  title?: string;
  scopeSummary?: string;
  contractorName?: string;
  cvrNumber?: string;
  contractorContact?: string;
  paymentTerms?: string;
  personalizedPricingDisclosed?: boolean;
  baseExVatDkk?: number;
  vatRate?: number;
  totalIncVatDkk?: number;
  lineItems?: unknown[];
  expiresAt?: string | null;
}): Promise<ContractorQuoteRecord> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.quoteId) || !UUID_RE.test(input.reviewedByUserId)) {
    throw new OfferTransitionError('Invalid tenantId, quoteId, or reviewedByUserId', 400);
  }

  const [existing] = await adminSql`
    select id, status, updated_at::text as revision, personalized_pricing_disclosed, line_items_json, total_inc_vat_dkk, base_ex_vat_dkk::float8 as base_ex_vat_dkk, vat_rate::float8 as vat_rate
      from public.contractor_quotes
     where id = ${input.quoteId}::uuid
       and tenant_id = ${input.tenantId}::uuid
     limit 1
  `;
  if (!existing) {
    throw new OfferTransitionError('Contractor quote not found', 404);
  }
  if (existing.status !== 'draft') {
    throw new OfferTransitionError(
      `Only draft quotes can be edited in place (current status: ${String(existing.status)})`,
      409,
    );
  }

  if (input.expectedUpdatedAt && Date.parse(input.expectedUpdatedAt) !== Date.parse(String(existing.revision))) {
    throw new OfferTransitionError('Draft changed. Refresh before continuing.', 409);
  }
  const priceChanged = input.baseExVatDkk !== undefined || input.totalIncVatDkk !== undefined || input.vatRate !== undefined;
  const nextVatRate = input.vatRate ?? Number(existing.vat_rate ?? 0.25);
  const nextBaseExVat =
    input.baseExVatDkk !== undefined
      ? moneyDkk(input.baseExVatDkk)
      : Number(existing.base_ex_vat_dkk);
  const nextTotalIncVat =
    input.totalIncVatDkk !== undefined
      ? moneyDkk(input.totalIncVatDkk)
      : !priceChanged ? Number(existing.total_inc_vat_dkk) : moneyDkk(nextBaseExVat, nextVatRate);

  if (nextBaseExVat < 0 || nextTotalIncVat < 0 || nextVatRate < 0 || nextVatRate > 0.5) {
    throw new OfferTransitionError('Invalid quote monetary amounts or VAT rate', 400);
  }

  const previousItems = parseJsonField<unknown[]>(existing.line_items_json, []);
  const singleLine = previousItems.length === 1 ? previousItems[0] as Record<string, unknown> | null : null;
  const aggregate = singleLine?.quantity === 1 && (singleLine.unit === 'opgave' || singleLine.unit === 'entreprise');
  if (detectPersonalizedPricingUsed(input.lineItems) && !(input.personalizedPricingDisclosed ?? existing.personalized_pricing_disclosed)) {
    throw new OfferTransitionError('Disclose personalized pricing before applying it', 400);
  }
  if (input.lineItems) {
    const submitted = reconcileQuoteAmounts({ baseExVatDkk: nextBaseExVat, vatRate: nextVatRate, totalIncVatDkk: nextTotalIncVat, lineItems: input.lineItems });
    if (!submitted.ok) throw new OfferTransitionError(submitted.issues.map(issue => issue.message).join(' '), 400);
  }
  const items = input.lineItems ? buildCustomerFacingLineItems(input.lineItems, nextTotalIncVat, nextVatRate) : (priceChanged
    ? aggregate
      ? [{ ...singleLine, title: input.title ?? singleLine?.title, unitPriceIncVatDkk: nextTotalIncVat, lineTotalIncVatDkk: nextTotalIncVat }]
      : buildCustomerFacingLineItems(previousItems, nextTotalIncVat, nextVatRate)
    : undefined);
  const check = reconcileQuoteAmounts({
    baseExVatDkk: nextBaseExVat, vatRate: nextVatRate, totalIncVatDkk: nextTotalIncVat,
    lineItems: items ?? parseJsonField<unknown[]>(existing.line_items_json, []),
  });
  if (!check.ok) throw new OfferTransitionError(check.issues.map(issue => issue.message).join(' '), 400);

  const [updated] = await adminSql`
    update public.contractor_quotes
       set title = coalesce(${input.title ?? null}::text, title),
           scope_summary = coalesce(${input.scopeSummary ?? null}::text, scope_summary),
           contractor_name = coalesce(nullif(btrim(${input.contractorName ?? ''}::text), ''), contractor_name),
           cvr_number = coalesce(${input.cvrNumber ?? null}::text, cvr_number),
           contractor_contact = coalesce(nullif(btrim(${input.contractorContact ?? ''}::text), ''), contractor_contact),
           payment_terms = coalesce(${input.paymentTerms ?? null}::text, payment_terms),
           personalized_pricing_disclosed = coalesce(${input.personalizedPricingDisclosed ?? null}::boolean, personalized_pricing_disclosed),
           base_ex_vat_dkk = ${nextBaseExVat},
           vat_rate = ${nextVatRate},
           total_inc_vat_dkk = ${nextTotalIncVat},
           line_items_json = coalesce(${items !== undefined ? jsonb(items as postgres.JSONValue) : null}::jsonb, line_items_json),
           expires_at = case when ${input.expiresAt !== undefined} then ${input.expiresAt ?? null}::timestamptz else expires_at end,
           reviewed_by_user_id = ${input.reviewOnly ? input.reviewedByUserId : null}::uuid,
           reviewed_at = case when ${Boolean(input.reviewOnly)} then now() else null end,
           updated_at = now()
     where id = ${input.quoteId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and status = 'draft'
       and updated_at = ${String(existing.revision)}::timestamptz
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
    throw new OfferTransitionError('Draft quote could not be updated due to a concurrent status change', 409);
  }
  return mapContractorQuoteRow(updated as Record<string, unknown>);
}

export async function publishContractorQuoteRecord(input: {
  tenantId: string;
  quoteId: string;
  reviewedByUserId: string;
  expectedUpdatedAt?: string;
  expiresAt?: string | null;
  contractorContact?: string | null;
}): Promise<ContractorQuoteRecord> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.quoteId) || !UUID_RE.test(input.reviewedByUserId)) {
    throw new OfferTransitionError('Invalid tenantId, quoteId, or reviewedByUserId', 400);
  }

  const row = await adminSql.begin(async (tx) => {
    const [owner] = await tx`select contact_id from public.contractor_quotes
      where id = ${input.quoteId}::uuid and tenant_id = ${input.tenantId}::uuid`;
    if (!owner) throw new OfferTransitionError('Quote not found', 404);
    await tx`select pg_advisory_xact_lock(hashtext(${`${input.tenantId}:${owner.contact_id}`}))`;
    // Lock siblings in one stable order before superseding any published version.
    const siblings = await tx`
      select q.id, q.version_number, q.status, q.quote_kind, q.reviewed_at, q.reviewed_by_user_id,
             q.updated_at::text as revision, to_jsonb(q)->>'project_id' as project_id
        from public.contractor_quotes q
       where q.tenant_id = ${input.tenantId}::uuid
         and q.contact_id = (select contact_id from public.contractor_quotes
                              where id = ${input.quoteId}::uuid and tenant_id = ${input.tenantId}::uuid)
       order by q.id for update
    `;
    const target = siblings.find(row => row.id === input.quoteId);
    if (!target || target.status !== 'draft' || !target.reviewed_at ||
        target.reviewed_by_user_id !== input.reviewedByUserId ||
        (input.expectedUpdatedAt && Date.parse(input.expectedUpdatedAt) !== Date.parse(String(target.revision)))) {
      throw new OfferTransitionError('Quote changed or requires review. Refresh before publishing.', 409);
    }
    if (siblings.some(row => row.project_id === target.project_id && row.quote_kind === target.quote_kind &&
        Number(row.version_number) > Number(target.version_number) && row.status !== 'draft')) {
      throw new OfferTransitionError('A newer version has already been published.', 409);
    }
    if (target.quote_kind === 'formal_offer' && siblings.some(row =>
      row.project_id === target.project_id && row.quote_kind === 'formal_offer' &&
      row.status === 'accepted')) {
      throw new OfferTransitionError('This project already has an accepted offer.', 409);
    }
    // Scope superseding by project_id (0042) so publishing a formal offer for Job B
    // never supersedes Job A's active published formal offer for the same customer.
    // Fall back safely inside a savepoint on pre-0042 schemas without project_id.
    const projectScoped = await tx
      .savepoint(async (sp) => {
        const [published] = await sp`
          with target as (
            select id, tenant_id, contact_id, project_id, quote_kind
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
               and q.project_id is not distinct from t.project_id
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
           where q.id = t.id and q.status = 'draft'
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
        return { ok: true as const, row: published ?? null };
      })
      .catch((err: unknown) => {
        const code = (err as { code?: string } | null)?.code;
        if (code === '42703') {
          return { ok: false as const, row: null };
        }
        throw err;
      });

    if (projectScoped.ok) {
      return projectScoped.row;
    }

    const [legacyPublished] = await tx`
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
       where q.id = t.id and q.status = 'draft'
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
    return legacyPublished ?? null;
  });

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

export async function acknowledgeQuoteReceipt(input: {
  tenantId: string; contactId: string; quoteId: string; versionNumber: number; sha256: string;
}) {
  const [row] = await adminSql`
    update public.contractor_quotes
       set receipt_acknowledged_at = coalesce(receipt_acknowledged_at, clock_timestamp())
     where id = ${input.quoteId}::uuid and tenant_id = ${input.tenantId}::uuid
       and contact_id = ${input.contactId}::uuid and version_number = ${input.versionNumber}
       and accepted_artifact_sha256 = ${input.sha256}
       and quote_kind = 'formal_offer' and status = 'accepted'
       and accepted_at is not null
    returning receipt_acknowledged_at
  `;
  return row?.receipt_acknowledged_at ?? null;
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
           to_jsonb(q)->>'receipt_acknowledged_at' as receipt_acknowledged_at,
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
    receipt_acknowledged_at: row.receipt_acknowledged_at ? String(row.receipt_acknowledged_at) : null,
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
    snapshotVersion: 3,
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
    confirmationEmail: candidate.owner_email ?? "",
    confirmationPhone: candidate.owner_phone ?? "",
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

  const artifactSha256 = buildConfirmationFromFrozenSnapshot(snapshot, candidate.owner_email, candidate.owner_phone).sha256;

  const [updated] = await adminSql.begin(async tx => {
    await tx`select pg_advisory_xact_lock(hashtext(${`${input.tenantId}:${input.contactId}`}))`;
    const [conflict] = await tx`
      select q.id from public.contractor_quotes q
        join public.contractor_quotes target on target.id = ${input.quoteId}::uuid
       where q.tenant_id = ${input.tenantId}::uuid and q.contact_id = ${input.contactId}::uuid
         and q.quote_kind = 'formal_offer' and q.status = 'accepted'
         and (to_jsonb(q)->>'project_id') is not distinct from (to_jsonb(target)->>'project_id')
       limit 1
    `;
    if (conflict) throw new OfferTransitionError('A quote is already accepted for this project', 409);
    return await tx`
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
       and (expires_at is null or expires_at > clock_timestamp())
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
  });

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

  const [quote] = await adminSql`
    select status, withdrawal_status, accepted_at,
           (to_jsonb(contractor_quotes)->>'completed_work_percent')::int as completed_work_percent,
           to_jsonb(contractor_quotes)->>'receipt_acknowledged_at' as receipt_acknowledged_at,
           early_start_requested, early_start_acknowledged, completed_at,
           total_inc_vat_dkk::float8 as total_inc_vat_dkk,
           accepted_snapshot_json
      from public.contractor_quotes
     where id = ${input.quoteId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and (${input.contactId ?? null}::uuid is null or contact_id = ${input.contactId ?? null}::uuid)
     limit 1
  `;
  if (!quote) {
    throw new OfferTransitionError('Formal offer not found', 404);
  }
  if (quote.withdrawal_status === 'withdrawn') {
    throw new OfferTransitionError('Formal offer has already been withdrawn', 409);
  }
  if (quote.withdrawal_status === 'lost_on_completion') {
    throw new OfferTransitionError(
      'Withdrawal right was lost upon full service completion with prior early-start consent',
      409,
    );
  }
  if (quote.status !== 'accepted' || !quote.accepted_at) {
    throw new OfferTransitionError('Only accepted formal offers can be withdrawn', 409);
  }

  const snapshot = parseJsonField<Record<string, unknown>>(quote.accepted_snapshot_json, {});
  const durableDeliveredAtIso = quote.receipt_acknowledged_at ? String(quote.receipt_acknowledged_at) :
    typeof snapshot.durableConfirmationDeliveredAtIso === 'string'
      ? snapshot.durableConfirmationDeliveredAtIso
      : null;
  const completedWorkRatio =
    quote.completed_work_percent != null ? Number(quote.completed_work_percent) / 100 :
    typeof snapshot.completedWorkRatio === 'number' ? snapshot.completedWorkRatio : undefined;
  const acceptedAtIso = new Date(quote.accepted_at as string).toISOString();
  const completedAtIso = quote.completed_at
    ? new Date(quote.completed_at as string).toISOString()
    : null;

  // The 14-day window is the minimum: § 19(4) extends it to 12 months + 14
  // days when the trader never delivered the durable withdrawal notice.
  const eligibility = evaluateWithdrawalEligibility({
    acceptedAtIso,
    durableConfirmationDeliveredAtIso: durableDeliveredAtIso,
    withdrawnAtIso: effectiveWithdrawnAt,
    completedAtIso,
    earlyStartRequested: Boolean(quote.early_start_requested),
    earlyStartAcknowledged: Boolean(quote.early_start_acknowledged),
    completedWorkRatio,
    totalIncVatDkk: Number(quote.total_inc_vat_dkk ?? 0),
  });
  if (!eligibility.withdrawalWindowApplies) {
    throw new OfferTransitionError('The withdrawal right does not apply to this offer', 409);
  }
  if (eligibility.withdrawalLostOnCompletion) {
    throw new OfferTransitionError(
      'Withdrawal right was lost upon full service completion with prior early-start consent',
      409,
    );
  }
  if (!eligibility.timelyWithdrawal) {
    if (Date.parse(effectiveWithdrawnAt) < Date.parse(acceptedAtIso)) {
      throw new OfferTransitionError('Withdrawal cannot predate acceptance', 409);
    }
    throw new OfferTransitionError(
      `Withdrawal window has expired (effective deadline ${eligibility.effectiveDeadlineIso}` +
        `${eligibility.extendedDueToMissingDurableNotice ? ', extended under forbrugeraftaleloven § 19, stk. 4' : ''})`,
      409,
    );
  }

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
       and ${effectiveWithdrawnAt}::timestamptz <= ${eligibility.effectiveDeadlineIso}::timestamptz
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
    throw new OfferTransitionError(
      `Withdrawal could not be recorded; the effective deadline was ${eligibility.effectiveDeadlineIso}`,
      409,
    );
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
               and coalesce(to_jsonb(contractor_quotes)->>'receipt_acknowledged_at',
                            accepted_snapshot_json->>'durableConfirmationDeliveredAtIso')::timestamptz <= ${effectiveCompletedAt}::timestamptz
             then 'lost_on_completion'
             else withdrawal_status
           end,
           updated_at = now()
     where id = ${input.quoteId}::uuid
       and tenant_id = ${input.tenantId}::uuid
       and status = 'accepted'
       and withdrawal_status <> 'withdrawn' and completed_at is null
       and ${effectiveCompletedAt}::timestamptz between accepted_at and clock_timestamp()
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

  if (input.revisedIncVatDkk != null && input.revisedExVatDkk != null) {
    throw new OfferTransitionError('Provide only one VAT basis for the revised amount', 400);
  }
  if ((input.revisedIncVatDkk ?? input.revisedExVatDkk ?? 0) < 0) {
    throw new OfferTransitionError('Revised total cannot be negative', 400);
  }
  let revisedIncVatDkk: number;
  if (typeof input.revisedIncVatDkk === 'number' && Number.isFinite(input.revisedIncVatDkk)) {
    revisedIncVatDkk = moneyDkk(input.revisedIncVatDkk);
  } else if (typeof input.revisedExVatDkk === 'number' && Number.isFinite(input.revisedExVatDkk)) {
    revisedIncVatDkk = moneyDkk(input.revisedExVatDkk, Number(quote.vat_rate));
  } else {
    throw new OfferTransitionError('revisedIncVatDkk or revisedExVatDkk is required', 400);
  }

  if (revisedIncVatDkk < 0) {
    throw new OfferTransitionError('Revised total cannot be negative', 400);
  }

  // Exact integer øre comparison matching evaluateEstimateOverrunAlert (strictly > +15.00%)
  const baselineOre = Math.round(baselineIncVatDkk * 100);
  const revisedOre = Math.round(revisedIncVatDkk * 100);
  const overrunTriggered = BigInt(revisedOre) * 10_000n > BigInt(baselineOre) * 11_500n;
  // UNIT CONTRACT: `quote_overrun_alerts.overrun_pct` and this function's
  // `overrunPct` result are percentage points (15 means +15 %), because the
  // portal renders them directly with a `%` suffix. The compliance helper
  // evaluateEstimateOverrunAlert returns the same ratio as a fraction
  // (0.15 = 15 %) for its threshold math. Convert only at this persistence boundary.
  const overrunFraction = (revisedOre - baselineOre) / baselineOre;
  const overrunPct = Math.round(overrunFraction * 100 * 10000) / 10000;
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
             phone_number = coalesce(nullif(phone_number, ''), ${input.phoneNumber}),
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
  verifiedContactId?: string | null;
  preferredChannel?: 'web_chat' | 'sms' | 'messenger' | 'whatsapp' | 'instagram' | 'email';
  language?: 'da' | 'en';
}): Promise<{
  contactId: string;
  linkedExistingPhoneContact: boolean;
  ambiguousPhoneMatch: boolean;
  mergedAnonymousLead: boolean;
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
  const channelPreference = 'web_chat';
  const language = input.language === 'en' ? 'en' : 'da';

  return adminSql.begin(async (tx) => {
    // Visitor resolution was select-then-insert: two concurrent widget turns could
    // both miss and create duplicate contacts (or 500 on the phone/email unique
    // indexes). Serialize per tenant plus the strongest identity we have.
    await tx`select pg_advisory_xact_lock(hashtext(${`visitor:${input.tenantId}:${normalizedPhone ?? cleanKey}`}))`;

    const isUniqueViolation = (err: unknown): boolean =>
      (err as { code?: string } | null)?.code === '23505';

    let existingByPhone: {
    id: string;
    phoneNumber: string | null;
    email: string | null;
    fullName: string | null;
  } | null = null;
  if (normalizedPhone) {
    const rows = await tx`
      select id, phone_number, email, full_name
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
        phoneNumber: (rows[0].phone_number as string | null) ?? normalizedPhone,
        email: (rows[0].email as string | null) ?? null,
        fullName: (rows[0].full_name as string | null) ?? null,
      };
    }
  }

  // Owner-verified reconnect link: load the verified contact directly even when
  // the homeowner opens `/embed/<slug>?verify=<token>` without re-typing their phone.
  if (!existingByPhone && input.verifiedContactId && UUID_RE.test(input.verifiedContactId)) {
    const verifiedRows = await tx`
      select id, phone_number, email, full_name
        from public.contacts
       where id = ${input.verifiedContactId}::uuid
         and tenant_id = ${input.tenantId}::uuid
       limit 1
    `;
    if (verifiedRows[0]?.id) {
      existingByPhone = {
        id: String(verifiedRows[0].id),
        phoneNumber: (verifiedRows[0].phone_number as string | null) ?? null,
        email: (verifiedRows[0].email as string | null) ?? null,
        fullName: (verifiedRows[0].full_name as string | null) ?? null,
      };
    }
  }

  let existingByVisitor: {
    id: string;
    phoneNumber: string | null;
    email: string | null;
    fullName: string | null;
  } | null = null;
  const visitorRows = await tx`
    select id, phone_number, email, full_name
      from public.contacts
     where tenant_id = ${input.tenantId}::uuid
       and position(${visitorTag} in coalesce(shared_memory_summary, '')) > 0
     order by updated_at desc
     limit 1
  `;
  if (visitorRows[0]?.id) {
    existingByVisitor = {
      id: String(visitorRows[0].id),
      phoneNumber: (visitorRows[0].phone_number as string | null) ?? null,
      email: (visitorRows[0].email as string | null) ?? null,
      fullName: (visitorRows[0].full_name as string | null) ?? null,
    };
  }

  const verifiedOwnership = Boolean(
    existingByPhone &&
    input.verifiedContactId &&
    UUID_RE.test(input.verifiedContactId) &&
    existingByPhone.id === input.verifiedContactId,
  );
  const decision = evaluateVisitorMatch({
    existingByPhone,
    existingByVisitor,
    verifiedOwnership,
  });

  // 1. Confirmed merge: re-parent anonymous widget history onto the confirmed phone contact (zero orphaning).
  if (decision.action === 'merge_confirmed') {
    {
      const sourceId = decision.mergeSourceContactId;
      const targetId = decision.targetContactId;
      const [src] = await tx`
        select shared_memory_summary, email, full_name,
               pipeline_stage::text as pipeline_stage, lead_score,
               estimated_value_dkk::float8 as estimated_value_dkk
          from public.contacts
         where id = ${sourceId}::uuid and tenant_id = ${input.tenantId}::uuid
         limit 1
      `;
      const sourceStage = typeof src?.pipeline_stage === 'string' ? src.pipeline_stage : null;
      const sourceLeadScore = Number(src?.lead_score ?? 0);
      const sourceEstimatedValue = Number(src?.estimated_value_dkk ?? 0);
      await tx`
        update public.messages set contact_id = ${targetId}::uuid
         where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid
      `;
      // Savepoint-isolated so pre-0042 schemas (without customer_projects) never abort the outer transaction (25P02).
      await tx
        .savepoint(async (sp) => {
          await sp`
            update public.customer_projects set contact_id = ${targetId}::uuid, updated_at = now()
             where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid
          `;
        })
        .catch(() => undefined);
      await tx`
        update public.project_estimates set contact_id = ${targetId}::uuid
         where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid
      `;
      // Savepoint-isolated so pending-visit uniqueness conflicts roll back only the savepoint,
      // then supersede any duplicate pending visit on sourceId before moving rows onto targetId.
      const movedVisitsDirectly = await tx
        .savepoint(async (sp) => {
          await sp`
            update public.inspection_requests set contact_id = ${targetId}::uuid, updated_at = now()
             where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid
          `;
          return true;
        })
        .catch(() => false);
      if (!movedVisitsDirectly) {
        await tx
          .savepoint(async (sp) => {
            await sp`
              update public.inspection_requests
                 set status = 'superseded',
                     notes = left(
                       concat_ws(E'\n', nullif(notes, ''), '[Superseded during verified visitor merge]'),
                       2000
                     ),
                     updated_at = now()
               where tenant_id = ${input.tenantId}::uuid
                 and contact_id = ${sourceId}::uuid
                 and status = 'requested'
            `;
            await sp`
              update public.inspection_requests set contact_id = ${targetId}::uuid, updated_at = now()
               where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid
            `;
          })
          .catch(() => undefined);
      }
      await tx`
        update public.contact_media set contact_id = ${targetId}::uuid
         where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid
      `;
      await tx`
        update public.contractor_quotes set contact_id = ${targetId}::uuid, updated_at = now()
         where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid
      `;
      // Re-parent every other contact-owned table consistently. Each runs in its
      // own savepoint so a missing legacy table or a unique collision only skips
      // that table instead of aborting the whole verified merge (25P02).
      for (const statement of [
        () => tx`update public.call_logs set contact_id = ${targetId}::uuid where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid`,
        () => tx`update public.followup_sequences set contact_id = ${targetId}::uuid, updated_at = now() where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid`,
        () => tx`update public.google_reviews set contact_id = ${targetId}::uuid where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid`,
        () => tx`update public.service_jobs set contact_id = ${targetId}::uuid, updated_at = now() where tenant_id = ${input.tenantId}::uuid and contact_id = ${sourceId}::uuid`,
      ]) {
        await tx.savepoint(async () => statement()).catch(() => undefined);
      }
      const sourceSummary = String(src?.shared_memory_summary ?? '').trim();
      await tx`
        update public.contacts
           set email = coalesce(${cleanEmail}, email, ${(src?.email as string | null) ?? null}),
               full_name = coalesce(nullif(full_name, ''), ${cleanName}, nullif(${(src?.full_name as string | null) ?? ''}, '')),
               pipeline_stage = case
                 when pipeline_stage in ('closed_won', 'closed_lost') then pipeline_stage
                 when ${sourceStage}::pipeline_stage = 'dire_escalated' then 'dire_escalated'::pipeline_stage
                 when pipeline_stage = 'dire_escalated' then pipeline_stage
                 when ${sourceStage}::pipeline_stage = 'booked' then 'booked'::pipeline_stage
                 when pipeline_stage = 'booked' then pipeline_stage
                 when ${sourceStage}::pipeline_stage = 'qualified' then 'qualified'::pipeline_stage
                 when pipeline_stage = 'qualified' then pipeline_stage
                 when ${sourceStage}::pipeline_stage = 'contacted' then 'contacted'::pipeline_stage
                 else pipeline_stage
               end,
               lead_score = greatest(lead_score, ${sourceLeadScore}),
               estimated_value_dkk = greatest(coalesce(estimated_value_dkk, 0), ${sourceEstimatedValue}),
               shared_memory_summary = right(
                 concat_ws(
                   E'\n',
                   nullif(shared_memory_summary, ''),
                   nullif(${sourceSummary}, ''),
                   case
                     when position(${visitorTag} in coalesce(shared_memory_summary, '')) > 0 then null
                     else ${visitorTag}::text
                   end
                 ),
                 12000
               ),
               updated_at = now()
         where id = ${targetId}::uuid and tenant_id = ${input.tenantId}::uuid
      `;
      // Keep stub row as archived audit record (zero hard delete) with visitor tag removed so future lookups hit target.
      await tx`
        update public.contacts
           set shared_memory_summary = left(
                 '[Merged into confirmed phone contact] ' || replace(coalesce(shared_memory_summary, ''), ${visitorTag}, ''),
                 12000
               ),
               updated_at = now()
         where id = ${sourceId}::uuid and tenant_id = ${input.tenantId}::uuid
       `;
    }
    return {
      contactId: decision.targetContactId,
      linkedExistingPhoneContact: true,
      ambiguousPhoneMatch: false,
      mergedAnonymousLead: true,
      phoneNumber: normalizedPhone ?? existingByPhone?.phoneNumber ?? null,
      preferredChannel: channelPreference,
    };
  }

  // 2. Ambiguous phone match: keep separate until the visitor confirms! Never attach to the other person's lead.
  if (decision.action === 'keep_separate_ambiguous') {
    if (decision.targetContactId) {
      await tx`
        update public.contacts
           set email = coalesce(nullif(email, ''), ${cleanEmail}),
               full_name = coalesce(nullif(full_name, ''), ${cleanName}),
               updated_at = now()
         where id = ${decision.targetContactId}::uuid
           and tenant_id = ${input.tenantId}::uuid
      `;
      return {
        contactId: decision.targetContactId,
        linkedExistingPhoneContact: false,
        ambiguousPhoneMatch: true,
        mergedAnonymousLead: false,
        phoneNumber: null,
        preferredChannel: channelPreference,
      };
    }
    const separateRows = await tx
      .savepoint(async (sp) => sp`
        insert into public.contacts (
          tenant_id, full_name, phone_number, email, preferred_language, preferred_channel,
          pipeline_stage, lead_score, shared_memory_summary
        ) values (
          ${input.tenantId}::uuid,
          ${cleanName},
          null,
          ${cleanEmail},
          ${language},
          'web_chat'::channel_type,
          'new_lead'::pipeline_stage,
          40,
          ${visitorTag}
        )
        returning id
      `)
      .catch(async (err: unknown) => {
        if (!isUniqueViolation(err)) throw err;
        return tx`
          select id from public.contacts
           where tenant_id = ${input.tenantId}::uuid
             and position(${visitorTag} in coalesce(shared_memory_summary, '')) > 0
           order by updated_at desc
           limit 1
        `;
      });
    if (!separateRows[0]) throw new Error('Visitor contact could not be resolved');
    return {
      contactId: String(separateRows[0].id),
      linkedExistingPhoneContact: false,
      ambiguousPhoneMatch: true,
      mergedAnonymousLead: false,
      phoneNumber: null,
      preferredChannel: channelPreference,
    };
  }

  // 3. Unambiguous existing contact (already linked, verified link on fresh device,
  //    or switching browser context from an established Customer A to verified Customer B without merging).
  if (decision.action === 'use_existing') {
    // An established contact's stored phone/email always wins over unverified
    // visitor input; only empty fields may be filled from the widget.
    const targetPhone = decision.linkedExistingPhoneContact
      ? (existingByPhone?.phoneNumber ?? normalizedPhone ?? null)
      : (existingByVisitor?.phoneNumber ?? normalizedPhone ?? null);
    if (existingByVisitor && existingByVisitor.id !== decision.targetContactId) {
      // Detach only the browser session tag from established Customer A so its history stays untouched
      // and future messages from this browser resolve strictly to verified Customer B.
      await tx`
        update public.contacts
           set shared_memory_summary = btrim(replace(coalesce(shared_memory_summary, ''), ${visitorTag}, ''))
         where id = ${existingByVisitor.id}::uuid
           and tenant_id = ${input.tenantId}::uuid
      `;
    }
    await tx
      .savepoint(async () => tx`
        update public.contacts
           set phone_number = coalesce(nullif(phone_number, ''), ${normalizedPhone})
         where id = ${decision.targetContactId}::uuid
           and tenant_id = ${input.tenantId}::uuid
      `)
      .catch((err: unknown) => {
        // Another contact already owns this phone: never steal it.
        if (!isUniqueViolation(err)) throw err;
      });
    await tx
      .savepoint(async () => tx`
        update public.contacts
           set email = coalesce(nullif(email, ''), ${cleanEmail}),
               full_name = coalesce(nullif(full_name, ''), ${cleanName}),
               shared_memory_summary = right(
                 concat_ws(
                   E'\n',
                   nullif(shared_memory_summary, ''),
                   case
                     when position(${visitorTag} in coalesce(shared_memory_summary, '')) > 0 then null
                     else ${visitorTag}::text
                   end
                 ),
                 12000
               ),
               updated_at = now()
         where id = ${decision.targetContactId}::uuid
           and tenant_id = ${input.tenantId}::uuid
      `)
      .catch(async (err: unknown) => {
        if (!isUniqueViolation(err)) throw err;
        // Email is owned by another contact; still fill the non-unique fields.
        await tx`
          update public.contacts
             set full_name = coalesce(nullif(full_name, ''), ${cleanName}),
                 shared_memory_summary = case
                   when position(${visitorTag} in coalesce(shared_memory_summary, '')) > 0
                     then shared_memory_summary
                   else right(
                     concat_ws(E'\n', nullif(shared_memory_summary, ''), ${visitorTag}::text),
                     12000
                   )
                 end,
                 updated_at = now()
           where id = ${decision.targetContactId}::uuid
             and tenant_id = ${input.tenantId}::uuid
        `;
      });
    return {
      contactId: decision.targetContactId,
      linkedExistingPhoneContact: decision.linkedExistingPhoneContact,
      ambiguousPhoneMatch: false,
      mergedAnonymousLead: false,
      phoneNumber: targetPhone,
      preferredChannel: channelPreference,
    };
  }

  // 4. Brand-new visitor contact.
  const insertedRows = await tx
    .savepoint(async (sp) => sp`
      insert into public.contacts (
        tenant_id, full_name, phone_number, email, preferred_language, preferred_channel,
        pipeline_stage, lead_score, shared_memory_summary
      ) values (
        ${input.tenantId}::uuid,
        ${cleanName},
        ${normalizedPhone},
        ${cleanEmail},
        ${language},
        'web_chat'::channel_type,
        'new_lead'::pipeline_stage,
        40,
        ${visitorTag}
      )
      returning id, phone_number
    `)
    .catch(async (err: unknown) => {
      if (!isUniqueViolation(err)) throw err;
      // A concurrent turn created this phone/visitor first; reuse it instead of 500ing.
      return tx`
        select id, phone_number from public.contacts
         where tenant_id = ${input.tenantId}::uuid
           and (
             (${normalizedPhone}::text is not null and phone_number = ${normalizedPhone})
             or position(${visitorTag} in coalesce(shared_memory_summary, '')) > 0
           )
         order by updated_at desc
         limit 1
      `;
    });
  const inserted = insertedRows[0];
  if (!inserted) throw new Error('Visitor contact could not be resolved');

  return {
    contactId: String(inserted.id),
    linkedExistingPhoneContact: false,
    ambiguousPhoneMatch: false,
    mergedAnonymousLead: false,
    phoneNumber: (inserted.phone_number as string | null) ?? normalizedPhone,
    preferredChannel: channelPreference,
  };
  });
}

export interface CustomerProjectRecord {
  id: string;
  tenant_id: string;
  contact_id: string;
  title: string;
  project_type: string;
  pipeline_stage: string;
  current_scope_json: ProjectScopeState;
  refusals_json: string[];
  estimated_min_dkk: number | null;
  estimated_max_dkk: number | null;
  estimated_value_dkk: number | null;
  status: string;
}

/**
 * Creates or updates a customer's active project row, replacing corrected scope facts
 * (e.g. 8 m² -> 12 m²) cleanly while preserving durable refusals.
 * Falls back gracefully to null if migration 0042 has not yet been applied.
 */
export async function upsertCustomerProjectRecord(input: {
  tenantId: string;
  contactId: string;
  projectId?: string | null;
  title?: string;
  projectType?: string;
  scopePatch?: Partial<ProjectScopeState>;
  refusalsAdded?: string[];
  stage?: string | null;
}): Promise<CustomerProjectRecord | null> {
  if (!UUID_RE.test(input.tenantId) || !UUID_RE.test(input.contactId)) return null;
  const explicitProjectId =
    input.projectId && UUID_RE.test(input.projectId) ? input.projectId : null;
  const projectType = input.projectType?.trim() ?? '';

  const attempt = async (): Promise<CustomerProjectRecord | null> => {
    try {
      return await adminSql.begin(async (tx) => {
        // Serialize every web-side project read-modify-write for one contact so
        // concurrent turns cannot lose a scope patch or insert two active projects.
        await tx`select pg_advisory_xact_lock(hashtext(${`customer_project:${input.tenantId}:${input.contactId}`}))`;

        let existing: Record<string, unknown> | undefined;
        if (explicitProjectId) {
          [existing] = await tx`
            select id, tenant_id, contact_id, title, project_type, pipeline_stage::text as pipeline_stage,
                   current_scope_json, refusals_json,
                   estimated_min_dkk::float8 as estimated_min_dkk,
                   estimated_max_dkk::float8 as estimated_max_dkk,
                   estimated_value_dkk::float8 as estimated_value_dkk,
                   status
              from public.customer_projects
             where id = ${explicitProjectId}::uuid
               and tenant_id = ${input.tenantId}::uuid
               and contact_id = ${input.contactId}::uuid
               and status = 'active'
             limit 1
          `;
        }
        if (!existing) {
          // Prefer the active project that matches this message's project type;
          // otherwise fall back to the most recently touched active project.
          [existing] = await tx`
            select id, tenant_id, contact_id, title, project_type, pipeline_stage::text as pipeline_stage,
                   current_scope_json, refusals_json,
                   estimated_min_dkk::float8 as estimated_min_dkk,
                   estimated_max_dkk::float8 as estimated_max_dkk,
                   estimated_value_dkk::float8 as estimated_value_dkk,
                   status
              from public.customer_projects
             where tenant_id = ${input.tenantId}::uuid
               and contact_id = ${input.contactId}::uuid
               and status = 'active'
             order by
               (${projectType} <> '' and lower(project_type) = lower(${projectType})) desc,
               updated_at desc,
               created_at desc
             limit 1
          `;
        }

        const rawScope = existing?.current_scope_json ?? {};
        const rawRefusals = existing?.refusals_json ?? [];
        const merged = mergeProjectScope(
          parseJsonField<ProjectScopeState>(rawScope, {}),
          {
            ...(input.scopePatch ?? {}),
            ...(input.projectType ? { projectType: input.projectType } : {}),
          },
          parseJsonField<string[]>(rawRefusals, []),
          input.refusalsAdded ?? [],
        );

        if (existing?.id) {
          // Compare-and-swap on the raw jsonb so a concurrent voice-worker write
          // (which does not take this advisory lock) is retried, never overwritten.
          const [updated] = await tx`
            update public.customer_projects
               set title = coalesce(nullif(${input.title ?? ''}::text, ''), title),
                   project_type = coalesce(nullif(${input.projectType ?? ''}::text, ''), project_type),
                   current_scope_json = ${jsonb(merged.scope as unknown as postgres.JSONValue)}::jsonb,
                   refusals_json = ${jsonb(merged.refusals as unknown as postgres.JSONValue)}::jsonb,
                   pipeline_stage = coalesce(${input.stage ?? null}::pipeline_stage, pipeline_stage),
                   updated_at = now()
             where id = ${String(existing.id)}::uuid
               and tenant_id = ${input.tenantId}::uuid
               and status = 'active'
               and current_scope_json = ${jsonb(rawScope as postgres.JSONValue)}::jsonb
               and refusals_json = ${jsonb(rawRefusals as postgres.JSONValue)}::jsonb
             returning id, tenant_id, contact_id, title, project_type, pipeline_stage::text as pipeline_stage,
                       current_scope_json, refusals_json,
                       estimated_min_dkk::float8 as estimated_min_dkk,
                       estimated_max_dkk::float8 as estimated_max_dkk,
                       estimated_value_dkk::float8 as estimated_value_dkk,
                       status
          `;
          if (!updated) return null;
          return {
            ...(updated as unknown as CustomerProjectRecord),
            current_scope_json: normalizeProjectScope(updated.current_scope_json),
            refusals_json: parseJsonField<string[]>(updated.refusals_json, []),
          };
        }

        const [inserted] = await tx`
          insert into public.customer_projects (
            tenant_id, contact_id, title, project_type, pipeline_stage,
            current_scope_json, refusals_json
          ) values (
            ${input.tenantId}::uuid,
            ${input.contactId}::uuid,
            ${input.title ?? input.projectType ?? 'Nyt projekt'},
            ${input.projectType ?? ''},
            ${input.stage ?? 'new_lead'}::pipeline_stage,
            ${jsonb(merged.scope as unknown as postgres.JSONValue)}::jsonb,
            ${jsonb(merged.refusals as unknown as postgres.JSONValue)}::jsonb
          )
          returning id, tenant_id, contact_id, title, project_type, pipeline_stage::text as pipeline_stage,
                    current_scope_json, refusals_json,
                    estimated_min_dkk::float8 as estimated_min_dkk,
                    estimated_max_dkk::float8 as estimated_max_dkk,
                    estimated_value_dkk::float8 as estimated_value_dkk,
                    status
        `;
        if (!inserted) return null;
        return {
          ...(inserted as unknown as CustomerProjectRecord),
          current_scope_json: normalizeProjectScope(inserted.current_scope_json),
          refusals_json: parseJsonField<string[]>(inserted.refusals_json, []),
        };
      });
    } catch {
      return null;
    }
  };

  for (let i = 0; i < 5; i += 1) {
    const result = await attempt();
    if (result) return result;
  }
  return null;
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
  requestType?: 'standard_offer' | 'callback';
  prospectSessionId?: string | null;
  modules: string[];
  summary: string;
  dossier: Record<string, unknown>;
}

/**
 * Persists a 1-glance agency pricing/callback review dossier from the public demo.
 * Enforces the 2,400 DKK ($350 USD receptionist-only) floor and deduplicates open pending requests per prospect session.
 */
export async function recordShowcasePricingReview(
  input: ShowcasePricingReviewInput,
): Promise<{
  id: string;
  createdAt: string;
  proposedPriceDkk: number;
  requestType: 'standard_offer' | 'callback';
  idempotentReplay: boolean;
}> {
  if (!UUID_RE.test(input.tenantId)) {
    throw new Error('Invalid tenantId');
  }
  const price = Math.round(input.proposedPriceDkk);
  if (!Number.isFinite(price) || price < 2400) {
    throw new Error('Proposed price cannot be below the 2,400 DKK monthly floor');
  }
  const requestType: 'standard_offer' | 'callback' =
    input.requestType === 'callback' ? 'callback' : 'standard_offer';
  const sessionId =
    input.prospectSessionId && UUID_RE.test(input.prospectSessionId)
      ? input.prospectSessionId
      : null;

  if (sessionId) {
    const [existing] = await adminSql`
      select id, created_at, proposed_price_dkk, coalesce(request_type, 'standard_offer') as request_type
        from public.showcase_pricing_reviews
       where tenant_id = ${input.tenantId}::uuid
         and prospect_session_id = ${sessionId}::uuid
         and coalesce(request_type, 'standard_offer') = ${requestType}
         and status = 'pending_review'
       order by created_at desc
       limit 1
    `.catch(() => []);
    if (existing?.id) {
      return {
        id: String(existing.id),
        createdAt: new Date(existing.created_at as string | Date).toISOString(),
        proposedPriceDkk: Number(existing.proposed_price_dkk),
        requestType: existing.request_type === 'callback' ? 'callback' : 'standard_offer',
        idempotentReplay: true,
      };
    }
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
      request_type,
      prospect_session_id,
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
      ${requestType},
      ${sessionId}::uuid,
      ${jsonb(input.modules as postgres.JSONValue)}::jsonb,
      ${input.summary.slice(0, 1200)},
      ${jsonb(input.dossier as postgres.JSONValue)}::jsonb
    )
    returning id, created_at, proposed_price_dkk, request_type
  `;

  if (!row?.id) {
    throw new Error('Failed to store pricing review dossier');
  }

  return {
    id: String(row.id),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    proposedPriceDkk: Number(row.proposed_price_dkk),
    requestType: row.request_type === 'callback' ? 'callback' : 'standard_offer',
    idempotentReplay: false,
  };
}

function mapProspectSessionRow(row: Record<string, unknown>): ProspectSessionState {
  const setupRaw = parseJsonField<unknown[]>(row.setup_answers_json, []);
  const draftRaw = parseJsonField<unknown[]>(row.draft_rules_json, []);
  const turnsRaw = parseJsonField<unknown[]>(row.turns_json, []);
  const testSummaryRaw = parseJsonField<ObservedTestCallSummary | null>(row.test_call_summary_json, null);

  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    workspaceSlug: String(row.workspace_slug),
    expiresAt: new Date(row.expires_at as string | Date).toISOString(),
    prospectName: (row.prospect_name as string | null) ?? null,
    language: row.language === 'en' ? 'en' : 'da',
    setupAnswers: Array.isArray(setupRaw)
      ? setupRaw
          .filter((v): v is string => typeof v === 'string')
          .map((v) => v.trim().slice(0, 400))
          .slice(0, 3)
      : [],
    draftRules: Array.isArray(draftRaw)
      ? draftRaw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).slice(0, 5)
      : [],
    turns: Array.isArray(turnsRaw)
      ? turnsRaw
          .filter(
            (t): t is ProspectTurn =>
              Boolean(t) &&
              typeof t === 'object' &&
              ((t as ProspectTurn).role === 'owner' || (t as ProspectTurn).role === 'assistant') &&
              typeof (t as ProspectTurn).text === 'string',
          )
          .slice(-32)
      : [],
    testCallSummary:
      testSummaryRaw && typeof testSummaryRaw === 'object' && Array.isArray(testSummaryRaw.observedFacts)
        ? testSummaryRaw
        : null,
    lastAction: (row.last_action as string | null) ?? null,
    unresolvedQuestion: (row.unresolved_question as string | null) ?? null,
    requestedAsset: (row.requested_asset as string | null) ?? null,
    smsPermissionStatus:
      row.sms_permission_status === 'demo_link_only' ||
      row.sms_permission_status === 'followup_granted' ||
      row.sms_permission_status === 'opted_out'
        ? row.sms_permission_status
        : 'none',
  };
}

export async function createProspectSessionRecord(input: {
  tenantId: string;
  workspaceSlug: string;
  language: 'da' | 'en';
  prospectName?: string | null;
  ttlDays?: number;
}): Promise<{ token: string; session: ProspectSessionState }> {
  if (!UUID_RE.test(input.tenantId)) {
    throw new Error('Invalid tenantId');
  }
  const token = generateProspectToken();
  const tokenHash = hashProspectToken(token);
  const ttlDays = Math.min(30, Math.max(1, Math.round(input.ttlDays ?? 14)));
  const expiresAtIso = new Date(Date.now() + ttlDays * 24 * 60 * 60_000).toISOString();

  const [row] = await adminSql`
    insert into public.prospect_sessions (
      tenant_id, workspace_slug, token_hash, expires_at, prospect_name, language
    ) values (
      ${input.tenantId}::uuid,
      ${input.workspaceSlug.slice(0, 120)},
      ${tokenHash},
      ${expiresAtIso}::timestamptz,
      ${input.prospectName ? input.prospectName.slice(0, 120) : null},
      ${input.language === 'en' ? 'en' : 'da'}
    )
    returning *
  `;
  if (!row?.id) throw new Error('Failed to create prospect session');
  return { token, session: mapProspectSessionRow(row as Record<string, unknown>) };
}

export async function getProspectSessionByTokenRecord(
  rawToken: string,
  expectedWorkspaceSlug: string,
): Promise<{ status: 'ok'; session: ProspectSessionState } | { status: 'not_found' } | { status: 'expired' }> {
  const cleaned = rawToken.trim();
  if (cleaned.length < 16 || cleaned.length > 128) {
    return { status: 'not_found' };
  }
  const tokenHash = hashProspectToken(cleaned);
  const [row] = await adminSql`
    select *
      from public.prospect_sessions
     where token_hash = ${tokenHash}
       and workspace_slug = ${expectedWorkspaceSlug}
     limit 1
  `;
  if (!row) return { status: 'not_found' };
  const expiresAt = new Date(row.expires_at as string | Date).getTime();
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return { status: 'expired' };
  }
  return { status: 'ok', session: mapProspectSessionRow(row as Record<string, unknown>) };
}

export async function updateProspectSessionStateRecord(
  sessionId: string,
  tenantId: string,
  patch: {
    setupAnswers?: string[];
    draftRules?: string[];
    turns?: ProspectTurn[];
    lastAction?: string | null;
    unresolvedQuestion?: string | null;
    requestedAsset?: string | null;
    prospectName?: string | null;
  },
): Promise<ProspectSessionState | null> {
  if (!UUID_RE.test(sessionId) || !UUID_RE.test(tenantId)) return null;
  const [row] = await adminSql`
    update public.prospect_sessions
       set setup_answers_json = coalesce(${patch.setupAnswers ? jsonb(patch.setupAnswers.slice(0, 3)) : null}::jsonb, setup_answers_json),
           draft_rules_json = coalesce(${patch.draftRules ? jsonb(patch.draftRules.slice(0, 5)) : null}::jsonb, draft_rules_json),
           turns_json = coalesce(${patch.turns ? jsonb(patch.turns.slice(-32) as unknown as postgres.JSONValue) : null}::jsonb, turns_json),
           last_action = coalesce(${patch.lastAction ?? null}::text, last_action),
           unresolved_question = coalesce(${patch.unresolvedQuestion ?? null}::text, unresolved_question),
           requested_asset = coalesce(${patch.requestedAsset ?? null}::text, requested_asset),
           prospect_name = coalesce(${patch.prospectName ?? null}::text, prospect_name),
           updated_at = now()
     where id = ${sessionId}::uuid
       and tenant_id = ${tenantId}::uuid
       and expires_at > now()
    returning *
  `;
  return row ? mapProspectSessionRow(row as Record<string, unknown>) : null;
}


export async function recordPartialQuoteWork(input: {
  tenantId: string; quoteId: string; userId: string; percent: number; expectedUpdatedAt: string;
}) {
  if (!Number.isInteger(input.percent) || input.percent < 0 || input.percent > 99) {
    throw new OfferTransitionError('Partial work must be 0–99%', 400);
  }
  const [row] = await adminSql`
    update public.contractor_quotes
       set completed_work_percent = ${input.percent}, progress_recorded_by = ${input.userId}::uuid,
           updated_at = greatest(clock_timestamp(), updated_at + interval '1 millisecond')
     where id = ${input.quoteId}::uuid and tenant_id = ${input.tenantId}::uuid
       and status = 'accepted' and quote_kind = 'formal_offer'
       and completed_at is null and withdrawn_at is null
       and (completed_work_percent is null or completed_work_percent <= ${input.percent})
       and date_trunc('milliseconds', updated_at) = ${input.expectedUpdatedAt}::timestamptz
    returning id
  `;
  if (!row) throw new OfferTransitionError('Quote changed or closed. Refresh before saving.', 409);
}
