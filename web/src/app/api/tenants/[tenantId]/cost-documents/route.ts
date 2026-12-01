import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiSession } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { withUser } from '@/lib/db/client';
import { DocumentTypeSchema } from '@/contracts/unit-economics';
import {
  approveStagedCostDocument,
  ingestAndStageCostDocument,
} from '@/lib/quotes/cost-document-ingestion';

export const dynamic = 'force-dynamic';

const MAX_COST_DOC_BYTES = 15 * 1024 * 1024; // 15 MB
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function canAccessTenant(session: Awaited<ReturnType<typeof apiSession>>, tenantId: string): boolean {
  if (!session) return false;
  return session.isAgency || session.tenantIds.includes(tenantId);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tenantId: string }> },
): Promise<Response> {
  const session = await apiSession();
  if (!session) return jsonError('Unauthorized', 401);

  const { tenantId } = await params;
  if (!UUID_RE.test(tenantId)) return jsonError('Invalid tenant ID', 400);
  if (!canAccessTenant(session, tenantId)) return jsonError('Forbidden', 403);

  const data = await withUser(session.userId, async (tx) => {
    const [profiles, documents, roles, materials, fleet, subcontractors, templates] = await Promise.all([
      tx`
        select default_target_gross_margin::float8, default_material_markup_pct::float8,
               default_subcontractor_markup_pct::float8, overhead_allocation_pct::float8,
               billable_hours_per_day::float8, uncertainty_band_pct::float8
          from public.tenant_economic_profiles
         where tenant_id = ${tenantId} and is_active = true
         order by version desc
         limit 1
      `,
      tx`
        select id, document_type, supplier_hint, file_name, parse_status,
               warnings_json, row_count, created_at, approved_at
          from public.tenant_cost_documents
         where tenant_id = ${tenantId}
         order by created_at desc
         limit 25
      `,
      tx`
        select role_code, role_name, base_hourly_wage_dkk::float8,
               utilization_rate::float8, effective_billable_cost_per_hour_dkk::float8
          from public.labor_roles
         where tenant_id = ${tenantId} and is_active = true
         order by role_code asc
      `,
      tx`
        select supplier_name, supplier_sku, canonical_category, name, base_unit,
               list_price_ex_vat_dkk::float8, discount_pct::float8, net_unit_cost_dkk::float8
          from public.supplier_materials
         where tenant_id = ${tenantId} and is_active = true
         order by supplier_name asc, name asc
         limit 100
      `,
      tx`
        select vehicle_class, label, fixed_dispatch_fee_dkk::float8, variable_dkk_per_km::float8
          from public.fleet_cost_profiles
         where tenant_id = ${tenantId} and is_active = true
      `,
      tx`
        select rate_code, label, unit, unit_cost_ex_vat_dkk::float8, markup_pct_override::float8
          from public.subcontractor_rates
         where tenant_id = ${tenantId} and is_active = true
         order by rate_code asc
      `,
      tx`
        select catalog_item_id, name, pricing_unit, default_scope_value::float8,
               curing_days_base, lead_time_days_base,
               min_charge_ex_vat_dkk::float8, target_gross_margin_override::float8
          from public.trade_job_templates
         where tenant_id = ${tenantId} and is_active = true
         order by catalog_item_id asc
      `,
    ]);
    return { profile: profiles[0] ?? null, documents, roles, materials, fleet, subcontractors, templates };
  });

  return NextResponse.json({ ok: true, ...data });
}

const ApproveSchema = z.object({
  action: z.literal('approve'),
  documentId: z.string().uuid(),
  includeFlaggedRows: z.boolean().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenantId: string }> },
): Promise<Response> {
  const session = await apiSession();
  if (!session) return jsonError('Unauthorized', 401);

  const { tenantId } = await params;
  if (!UUID_RE.test(tenantId)) return jsonError('Invalid tenant ID', 400);
  if (!canAccessTenant(session, tenantId)) return jsonError('Forbidden', 403);

  const contentType = request.headers.get('content-type') || '';

  if (contentType.includes('application/json')) {
    const parsed = ApproveSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? 'Invalid approval payload', 400);
    }
    const result = await approveStagedCostDocument({
      userId: session.userId,
      tenantId,
      documentId: parsed.data.documentId,
      includeFlaggedRows: parsed.data.includeFlaggedRows,
    });
    return NextResponse.json({ ok: true, ...result });
  }

  const formData = await request.formData().catch(() => null);
  if (!formData) return jsonError('Multipart form data required', 400);

  const file = formData.get('file');
  if (!file || !(file instanceof Blob)) {
    return jsonError('Upload file in form field "file"', 400);
  }
  if (file.size > MAX_COST_DOC_BYTES) {
    return jsonError('Cost document exceeds 15MB limit', 413);
  }

  const docTypeParsed = DocumentTypeSchema.safeParse(
    String(formData.get('documentType') || 'supplier_pricelist'),
  );
  if (!docTypeParsed.success) {
    return jsonError('Invalid documentType', 400);
  }

  const supplierHint = String(formData.get('supplierHint') || '').slice(0, 80);
  const autoApprove = formData.get('autoApprove') === 'true';
  const buffer = Buffer.from(await file.arrayBuffer());

  const staged = await ingestAndStageCostDocument({
    userId: session.userId,
    tenantId,
    documentType: docTypeParsed.data,
    supplierHint,
    fileName: file.name || 'cost-sheet.csv',
    mimeType: file.type || 'text/csv',
    buffer,
  });

  if (autoApprove && staged.needsReviewCount === 0 && staged.autoValidCount > 0) {
    const approved = await approveStagedCostDocument({
      userId: session.userId,
      tenantId,
      documentId: staged.documentId,
      includeFlaggedRows: false,
    });
    return NextResponse.json({ ok: true, status: 'approved', ...staged, ...approved }, { status: 201 });
  }

  return NextResponse.json({ ok: true, status: 'parsed_pending_review', ...staged }, { status: 201 });
}

const CalibrationPatchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update_profile'),
    default_target_gross_margin: z.number().min(0).max(0.85),
    default_material_markup_pct: z.number().min(0).max(2.0),
    default_subcontractor_markup_pct: z.number().min(0).max(1.0),
    overhead_allocation_pct: z.number().min(0).max(0.5),
    billable_hours_per_day: z.number().gt(0).max(16),
    uncertainty_band_pct: z.number().min(0.02).max(0.4),
  }),
  z.object({
    action: z.literal('update_subcontractor'),
    rate_code: z.string().trim().min(1).max(80),
    unit_cost_ex_vat_dkk: z.number().min(0).max(5_000_000),
    markup_pct_override: z.number().min(0).max(1.0).nullable().optional(),
  }),
  z.object({
    action: z.literal('update_template'),
    catalog_item_id: z.string().trim().min(1).max(80),
    min_charge_ex_vat_dkk: z.number().min(0).max(5_000_000),
    target_gross_margin_override: z.number().min(0).max(0.85).nullable().optional(),
    curing_days_base: z.number().int().min(0).max(180).optional(),
    lead_time_days_base: z.number().int().min(0).max(180).optional(),
  }),
]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ tenantId: string }> },
): Promise<Response> {
  const session = await apiSession();
  if (!session) return jsonError('Unauthorized', 401);

  const { tenantId } = await params;
  if (!UUID_RE.test(tenantId)) return jsonError('Invalid tenant ID', 400);
  if (!canAccessTenant(session, tenantId)) return jsonError('Forbidden', 403);

  const parsed = CalibrationPatchSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid calibration update', 400);
  }

  const body = parsed.data;
  const updated = await withUser(session.userId, async (tx) => {
    if (body.action === 'update_profile') {
      const rows = await tx`
        update public.tenant_economic_profiles
           set default_target_gross_margin = ${body.default_target_gross_margin},
               default_material_markup_pct = ${body.default_material_markup_pct},
               default_subcontractor_markup_pct = ${body.default_subcontractor_markup_pct},
               overhead_allocation_pct = ${body.overhead_allocation_pct},
               billable_hours_per_day = ${body.billable_hours_per_day},
               uncertainty_band_pct = ${body.uncertainty_band_pct},
               updated_at = now()
         where tenant_id = ${tenantId} and is_active = true
         returning id
      `;
      return rows.length;
    }
    if (body.action === 'update_subcontractor') {
      const rows = await tx`
        update public.subcontractor_rates
           set unit_cost_ex_vat_dkk = ${body.unit_cost_ex_vat_dkk},
               markup_pct_override = ${body.markup_pct_override ?? null},
               updated_at = now()
         where tenant_id = ${tenantId} and rate_code = ${body.rate_code} and is_active = true
         returning id
      `;
      return rows.length;
    }
    const rows = await tx`
      update public.trade_job_templates
         set min_charge_ex_vat_dkk = ${body.min_charge_ex_vat_dkk},
             target_gross_margin_override = ${body.target_gross_margin_override ?? null},
             curing_days_base = coalesce(${body.curing_days_base ?? null}, curing_days_base),
             lead_time_days_base = coalesce(${body.lead_time_days_base ?? null}, lead_time_days_base),
             updated_at = now()
       where tenant_id = ${tenantId} and catalog_item_id = ${body.catalog_item_id} and is_active = true
       returning id
    `;
    return rows.length;
  });

  if (updated === 0) return jsonError('Target calibration record not found', 404);
  return NextResponse.json({ ok: true, updated });
}
