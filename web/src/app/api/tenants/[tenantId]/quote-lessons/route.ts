import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiRequireTenant } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { withUser } from '@/lib/db/client';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CreateLessonSchema = z.object({
  catalogItemId: z.string().trim().max(120).nullable().optional(),
  mistakeSummary: z.string().trim().min(3).max(500),
  correctionRule: z.string().trim().min(3).max(600),
  adjustmentPct: z.number().min(-0.3).max(0.5).default(0),
  fixedAdderExVatDkk: z.number().min(-50000).max(150000).default(0),
  sourceEstimateId: z.string().uuid().nullable().optional(),
});

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ tenantId: string }> },
): Promise<Response> {
  const { tenantId } = await params;
  if (!UUID_RE.test(tenantId)) return jsonError('Invalid tenant ID', 400);
  const session = await apiRequireTenant(tenantId);
  if (!session) return jsonError('Forbidden', 403);

  try {
    const lessons = await withUser(session.userId, (tx) => tx`
      select id, catalog_item_id, mistake_summary, correction_rule,
             adjustment_pct::float8, fixed_adder_ex_vat_dkk::float8,
             source_estimate_id, is_active, times_applied, created_at
        from public.quote_pricing_lessons
       where tenant_id = ${tenantId}
         and is_active = true
       order by created_at desc
       limit 50
    `);
    return NextResponse.json({ ok: true, lessons });
  } catch {
    return NextResponse.json({ ok: true, lessons: [] });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenantId: string }> },
): Promise<Response> {
  const { tenantId } = await params;
  if (!UUID_RE.test(tenantId)) return jsonError('Invalid tenant ID', 400);
  const session = await apiRequireTenant(tenantId);
  if (!session) return jsonError('Forbidden', 403);
  if (!session.isAgency) {
    const [access] = await withUser(session.userId, tx => tx`select public.is_tenant_owner(${tenantId}::uuid) as allowed`);
    if (!access?.allowed) return jsonError('Only the owner can change pricing rules', 403);
  }

  const parsed = CreateLessonSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid lesson payload', 422);
  }

  const d = parsed.data;
  if (d.sourceEstimateId) {
    const [source] = await withUser(session.userId, tx => tx`
      select inputs_json->>'catalogItemId' as catalog_id
      from public.quote_calculations
      where tenant_id = ${tenantId}::uuid and estimate_id = ${d.sourceEstimateId}::uuid
      order by created_at desc limit 1
    `);
    if (!source?.catalog_id) return jsonError('No catalog match for this estimate', 422);
    d.catalogItemId = String(source.catalog_id);
  }
  const rows = await withUser(session.userId, (tx) => tx`
    insert into public.quote_pricing_lessons (
      tenant_id, catalog_item_id, mistake_summary, correction_rule,
      adjustment_pct, fixed_adder_ex_vat_dkk, source_estimate_id, created_by
    ) values (
      ${tenantId}, ${d.catalogItemId || null}, ${d.mistakeSummary}, ${d.correctionRule},
      ${d.adjustmentPct}, ${d.fixedAdderExVatDkk}, ${d.sourceEstimateId || null}, ${session.userId}
    )
    returning id, catalog_item_id, mistake_summary, correction_rule,
              adjustment_pct::float8, fixed_adder_ex_vat_dkk::float8, created_at
  `);

  return NextResponse.json({ ok: true, lesson: rows[0] }, { status: 201 });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ tenantId: string }> },
): Promise<Response> {
  const { tenantId } = await params;
  if (!UUID_RE.test(tenantId)) return jsonError('Invalid tenant ID', 400);
  const session = await apiRequireTenant(tenantId);
  if (!session) return jsonError('Forbidden', 403);
  if (!session.isAgency) {
    const [access] = await withUser(session.userId, tx => tx`select public.is_tenant_owner(${tenantId}::uuid) as allowed`);
    if (!access?.allowed) return jsonError('Only the owner can change pricing rules', 403);
  }

  const url = new URL(request.url);
  const lessonId = url.searchParams.get('id') ?? '';
  if (!UUID_RE.test(lessonId)) return jsonError('Invalid lesson ID', 400);

  await withUser(session.userId, (tx) => tx`
    update public.quote_pricing_lessons
       set is_active = false, updated_at = now()
     where id = ${lessonId} and tenant_id = ${tenantId}
  `);

  return NextResponse.json({ ok: true, disabled: true });
}
