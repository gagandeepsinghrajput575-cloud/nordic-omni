'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, Upload, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { FormAlert, Select, Input, buttonClass } from '@/components/ui/form';

interface LaborRoleSummary {
  role_code: string;
  role_name: string;
  base_hourly_wage_dkk: number;
  utilization_rate: number;
  loaded_cost_per_paid_hour_dkk?: number;
  effective_billable_cost_per_hour_dkk: number;
}

interface FleetSummary {
  vehicle_class: string;
  label: string;
  fixed_dispatch_fee_dkk: number;
  variable_dkk_per_km: number;
}

interface MaterialSummary {
  supplier_name: string;
  supplier_sku: string;
  canonical_category: string;
  name: string;
  base_unit: string;
  list_price_ex_vat_dkk?: number;
  discount_pct?: number;
  net_unit_cost_dkk: number;
  cost_basis?: string;
  verification_status?: 'verified_net' | 'needs_review' | string;
}

interface CostDocRow {
  id: string;
  document_type: string;
  supplier_hint: string;
  file_name: string;
  parse_status: string;
  row_count: number;
  warnings_json: string[];
  created_at: string;
}

interface EconomicProfileSummary {
  default_target_gross_margin: number;
  default_material_markup_pct: number;
  default_subcontractor_markup_pct: number;
  overhead_allocation_pct: number;
  billable_hours_per_day: number;
  uncertainty_band_pct: number;
}

interface SubcontractorSummary {
  rate_code: string;
  label: string;
  unit: string;
  unit_cost_ex_vat_dkk: number;
  markup_pct_override: number | null;
}

interface TemplateCalibrationSummary {
  catalog_item_id: string;
  name: string;
  pricing_unit: string;
  min_charge_ex_vat_dkk: number;
  target_gross_margin_override: number | null;
  curing_days_base: number;
  lead_time_days_base: number;
}

function resolveMaterialVerification(m: MaterialSummary): 'verified_net' | 'needs_review' {
  if (m.verification_status === 'needs_review') return 'needs_review';
  if (m.cost_basis === 'unknown' || m.cost_basis === 'gross_list_only') return 'needs_review';
  if (m.verification_status === 'verified_net') return 'verified_net';
  return m.net_unit_cost_dkk > 0 ? 'verified_net' : 'needs_review';
}

const VERIFICATION_LABELS: Record<string, { da: string; en: string }> = {
  verified_net: { da: 'Verificeret netto', en: 'Verified net' },
  needs_review: { da: 'Kræver gennemsyn', en: 'Needs review' },
};

function verificationLabel(value: string, isDanish: boolean): string {
  const entry = VERIFICATION_LABELS[value];
  if (!entry) return value;
  return isDanish ? entry.da : entry.en;
}

const DOCUMENT_TYPE_LABELS: Record<string, { da: string; en: string }> = {
  supplier_pricelist: { da: 'Grossist prisliste', en: 'Supplier price list' },
  payroll_sheet: { da: 'Løn & medarbejderomkostning', en: 'Payroll & labor' },
  fleet_ledger: { da: 'Servicevogn & kørsel', en: 'Fleet & service van' },
};

function documentTypeLabel(value: string, isDanish: boolean): string {
  const entry = DOCUMENT_TYPE_LABELS[value];
  if (!entry) return value;
  return isDanish ? entry.da : entry.en;
}

const RATE_CODE_LABELS: Record<string, { da: string; en: string }> = {
  affald_container: { da: 'Container & affaldssortering', en: 'Waste container & sorting' },
  arkitekt_ing: { da: 'Tegninger, statik & byggetilladelse', en: 'Drawings, structural & permit' },
  asbest_sanering: { da: 'Asbest- & miljøsanering', en: 'Asbestos & hazard remediation' },
  faldstamme_omlaeg: { da: 'Faldstamme- & afløbsarbejde', en: 'Riser & drainage work' },
  stillads_tag: { da: 'Tagstillads & sikkerhed', en: 'Roof scaffolding & safety' },
};

function rateCodeLabel(code: string, isDanish: boolean): string {
  const entry = RATE_CODE_LABELS[code];
  if (!entry) return code;
  return isDanish ? entry.da : entry.en;
}

export function CostLedgerPanel({ tenantId, isDanish }: { tenantId: string; isDanish: boolean }) {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const [loading, setLoading] = useState(true);
  const [roles, setRoles] = useState<LaborRoleSummary[]>([]);
  const [fleet, setFleet] = useState<FleetSummary[]>([]);
  const [materials, setMaterials] = useState<MaterialSummary[]>([]);
  const [documents, setDocuments] = useState<CostDocRow[]>([]);
  const [profile, setProfile] = useState<EconomicProfileSummary | null>(null);
  const [subcontractors, setSubcontractors] = useState<SubcontractorSummary[]>([]);
  const [templates, setTemplates] = useState<TemplateCalibrationSummary[]>([]);
  const [savingCalibration, setSavingCalibration] = useState(false);

  const [docType, setDocType] = useState('supplier_pricelist');
  const [supplierHint, setSupplierHint] = useState('Stark');
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/tenants/${tenantId}/cost-documents`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string } & Record<string, unknown>;
      if (!res.ok || !data.ok) {
        throw new Error(
          data.error ||
            (isDanish ? 'Kunne ikke hente omkostningsdata.' : 'Could not load cost data.'),
        );
      }
      setRoles((data.roles as LaborRoleSummary[]) || []);
      setFleet((data.fleet as FleetSummary[]) || []);
      setMaterials((data.materials as MaterialSummary[]) || []);
      setDocuments((data.documents as CostDocRow[]) || []);
      setProfile((data.profile as EconomicProfileSummary | null) || null);
      setSubcontractors((data.subcontractors as SubcontractorSummary[]) || []);
      setTemplates((data.templates as TemplateCalibrationSummary[]) || []);
    } catch (err: unknown) {
      setStatusMsg({
        tone: 'error',
        text: err instanceof Error ? err.message : isDanish ? 'Kunne ikke hente omkostningsdata.' : 'Could not load cost data.',
      });
    } finally {
      setLoading(false);
    }
  }, [tenantId, isDanish]);

  const saveCalibration = async (payload: Record<string, unknown>, okMessage: string) => {
    setSavingCalibration(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/tenants/${tenantId}/cost-documents`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('Kunne ikke gemme kalibrering', 'Could not save calibration'));
      setStatusMsg({ tone: 'success', text: okMessage });
      await loadData();
    } catch (err: unknown) {
      setStatusMsg({ tone: 'error', text: err instanceof Error ? err.message : t('Fejl', 'Error') });
    } finally {
      setSavingCalibration(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setStatusMsg({ tone: 'error', text: t('Vælg en CSV- eller TSV-fil først.', 'Select a CSV or TSV file first.') });
      return;
    }
    setSubmitting(true);
    setStatusMsg(null);
    try {
      const form = new FormData();
      form.append('documentType', docType);
      form.append('supplierHint', supplierHint);
      form.append('file', file);
      const res = await fetch(`/api/tenants/${tenantId}/cost-documents`, {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || t('Upload fejlede', 'Upload failed'));
      setStatusMsg({
        tone: 'success',
        text: t(
          `Indlæst ${data.rowCount} rækker (${data.autoValidCount} klar, ${data.needsReviewCount} kræver gennemsyn).`,
          `Parsed ${data.rowCount} rows (${data.autoValidCount} auto-valid, ${data.needsReviewCount} flagged).`,
        ),
      });
      setFile(null);
      await loadData();
    } catch (err: unknown) {
      setStatusMsg({ tone: 'error', text: err instanceof Error ? err.message : t('Fejl', 'Error') });
    } finally {
      setSubmitting(false);
    }
  };

  const approveDoc = async (documentId: string, includeFlaggedRows = false) => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/tenants/${tenantId}/cost-documents`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', documentId, includeFlaggedRows }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Approval failed');
      const skippedRows = Array.isArray(data.skippedRows)
        ? (data.skippedRows as Array<{ rowIndex: number; reason: string }>)
        : [];
      const skippedReasons = Array.from(
        skippedRows.reduce((acc, row) => {
          acc.set(row.reason, (acc.get(row.reason) ?? 0) + 1);
          return acc;
        }, new Map<string, number>()),
      ).map(([reason, count]) => `${count}× ${reason}`);
      const skippedText =
        skippedRows.length > 0
          ? t(
              ` ${skippedRows.length} rækker blev sprunget over: ${skippedReasons.join(', ')}.`,
              ` ${skippedRows.length} rows were skipped: ${skippedReasons.join(', ')}.`,
            )
          : '';
      setStatusMsg({
        tone: skippedRows.length > 0 ? 'info' : 'success',
        text:
          t(
            `${data.applied} omkostningslinjer aktiveret i beregningsmotoren.${skippedText}`,
            `${data.applied} cost rows promoted to active quote ledger.${skippedText}`,
          ),
      });
      await loadData();
    } catch (err: unknown) {
      setStatusMsg({ tone: 'error', text: err instanceof Error ? err.message : t('Fejl', 'Error') });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={t('Upload interne omkostningsark (CSV / Rabatfiler)', 'Upload internal cost sheets (CSV / Wholesaler files)')}
          hint={t(
            'Importer verificerede nettopriser fra Stark, Lemvigh-Müller, AO, lønark eller servicevognsudgifter. Ukendte listepriser markeres til gennemsyn.',
            'Import verified net wholesaler price files, payroll sheets, or fleet costs. Unknown list prices stay staged for review.',
          )}
          action={
            <button type="button" onClick={() => void loadData()} className={buttonClass('ghost', 'sm')}>
              <RefreshCw size={14} />
              {t('Opdater', 'Refresh')}
            </button>
          }
        />
        <form onSubmit={handleUpload} className="space-y-4 p-5">
          {statusMsg ? <FormAlert tone={statusMsg.tone}>{statusMsg.text}</FormAlert> : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-[var(--muted)]">
                {t('Dokumenttype', 'Document type')}
              </label>
              <Select value={docType} onChange={(e) => setDocType(e.target.value)}>
                <option value="supplier_pricelist">{t('Grossist prisliste / rabatfil', 'Supplier price list')}</option>
                <option value="payroll_sheet">{t('Løn- & medarbejderomkostning', 'Payroll & labor sheet')}</option>
                <option value="fleet_ledger">{t('Servicevogn & kørsel', 'Fleet / service van costs')}</option>
              </Select>
            </div>
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-[var(--muted)]">
                {t('Leverandør / Kilde', 'Supplier / Source')}
              </label>
              <Input
                value={supplierHint}
                onChange={(e) => setSupplierHint(e.target.value)}
                placeholder="Stark / Lemvigh-Müller / AO"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-[11px] font-medium text-[var(--muted)]">
                {t('Fil (.csv / .tsv)', 'File (.csv / .tsv)')}
              </label>
              <input
                type="file"
                accept=".csv,.tsv,text/csv,text/tab-separated-values"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full rounded-lg border border-[var(--border-control)] bg-[var(--panel)] px-3 py-2 text-[12px] text-[var(--text)]"
              />
            </div>
          </div>
          <div className="flex items-center justify-between pt-2">
            <p className="text-[11px] text-[var(--muted)]">
              {t('Prisændringer over ±10% eller ukendt prisbasis markeres som "Kræver gennemsyn" før aktivering.', 'Price deltas over ±10% or unknown cost basis are flagged as "Needs review" before promotion.')}
            </p>
            <button type="submit" disabled={submitting} className={buttonClass('primary', 'sm')}>
              <Upload size={14} />
              {submitting ? t('Indlæser…', 'Parsing…') : t('Indlæs dokument', 'Ingest document')}
            </button>
          </div>
        </form>
      </Card>

      {documents.length > 0 ? (
        <Card>
          <CardHeader title={t('Importhistorik', 'Cost ingestion log')} hint={`${documents.length} ${t('dokumenter', 'documents')}`} />
          <div className="divide-y divide-[var(--line)]">
            {documents.map((doc) => (
              <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[12px]">
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet size={15} className="text-[var(--muted)]" aria-hidden />
                  <div>
                    <p className="font-medium text-[var(--text)]">{doc.file_name}</p>
                    <p className="text-[11px] text-[var(--muted)]">
                      {doc.supplier_hint || documentTypeLabel(doc.document_type, isDanish)} · {doc.row_count} {t('linjer', 'rows')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={doc.parse_status === 'approved' ? 'success' : 'warning'}>
                    {doc.parse_status === 'approved' ? <CheckCircle2 size={12} className="mr-1" /> : <AlertTriangle size={12} className="mr-1" />}
                    {verificationLabel(doc.parse_status === 'approved' ? 'verified_net' : 'needs_review', isDanish)}
                  </Badge>
                  {doc.parse_status !== 'approved' ? (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void approveDoc(doc.id, true)}
                      className={buttonClass('secondary', 'sm')}
                    >
                      {t('Godkend & aktiver', 'Approve all')}
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title={t('Effektiv lønomkostning & udnyttelse', 'Loaded labor cost & utilization')}
            hint={t('Inkl. feriepenge, pension, SH & faktureringsgrad', 'Incl. holiday pay, pension & billable utilization')}
          />
          <div className="divide-y divide-[var(--line)]">
            {loading ? (
              <p className="p-5 text-[12px] text-[var(--muted)]">{t('Henter…', 'Loading…')}</p>
            ) : (
              roles.map((r) => {
                const utilPct = Math.round(r.utilization_rate * 100);
                return (
                  <div key={r.role_code} className="flex items-center justify-between gap-3 px-5 py-3 text-[12px]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="font-medium text-[var(--text)]">{r.role_name}</p>
                        <Badge tone="neutral">{t(`${utilPct}% udnyttelse`, `${utilPct}% util`)}</Badge>
                      </div>
                      <p className="text-[11px] text-[var(--muted)]">
                        {t('Grundløn', 'Base')}: {r.base_hourly_wage_dkk.toFixed(0)} kr./t
                        {typeof r.loaded_cost_per_paid_hour_dkk === 'number'
                          ? ` · ${t('Løn inkl. tillæg', 'Loaded')}: ${r.loaded_cost_per_paid_hour_dkk.toFixed(0)} kr./t`
                          : ''}
                        {' · '}
                        {t('Faktureringsgrad', 'Billable util')}: {utilPct}%
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums text-[var(--text)]">
                      {t(
                        `${r.effective_billable_cost_per_hour_dkk.toFixed(0)} kr./t kost`,
                        `${r.effective_billable_cost_per_hour_dkk.toFixed(0)} DKK/h cost`,
                      )}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </Card>

        <Card>
          <CardHeader
            title={t('Servicevogn & verificeret materialekatalog', 'Fleet & verified supplier SKUs')}
            hint={`${materials.length} ${t('aktive materialelinjer', 'active SKUs')}`}
          />
          <div className="divide-y divide-[var(--line)]">
            {fleet.map((f) => (
              <div key={f.vehicle_class} className="flex items-center justify-between px-5 py-3 text-[12px]">
                <span className="font-medium text-[var(--text)]">{f.label}</span>
                <span className="tabular-nums text-[var(--text-secondary)]">
                  {t(
                    `${f.fixed_dispatch_fee_dkk.toFixed(0)} kr./besøg + ${f.variable_dkk_per_km.toFixed(2)} kr./km`,
                    `${f.fixed_dispatch_fee_dkk.toFixed(0)} DKK/visit + ${f.variable_dkk_per_km.toFixed(2)} DKK/km`,
                  )}
                </span>
              </div>
            ))}
            {materials.slice(0, 8).map((m) => {
              const verification = resolveMaterialVerification(m);
              return (
                <div key={`${m.supplier_name}-${m.supplier_sku}`} className="flex items-center justify-between gap-2 px-5 py-2.5 text-[12px]">
                  <div className="min-w-0 flex items-center gap-2">
                    <div className="truncate">
                      <span className="font-medium text-[var(--text)]">{m.name}</span>
                      <span className="ml-2 text-[11px] text-[var(--muted)]">
                        {m.supplier_name}
                        {typeof m.discount_pct === 'number' && m.discount_pct > 0
                          ? ` (-${Math.round(m.discount_pct * 100)}%)`
                          : ''}
                      </span>
                    </div>
                    <Badge tone={verification === 'verified_net' ? 'success' : 'warning'}>
                      {verificationLabel(verification, isDanish)}
                    </Badge>
                  </div>
                  <span className="shrink-0 tabular-nums text-[var(--text-secondary)]">
                    {m.net_unit_cost_dkk.toFixed(0)} kr./{m.base_unit}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {profile ? (
        <Card>
          <CardHeader
            title={t('Dækningsgrad & virksomhedskalibrering', 'Margins & company calibration')}
            hint={t(
              'Justér avance, materialetillæg, overhead og fakturerbare timer direkte i beregningsmotoren.',
              'Tune gross margin, markups, overhead, and billable hours per day directly in the quoting engine.',
            )}
          />
          <div className="grid gap-3 p-5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--muted)]">
                {t('Mål-dækningsgrad (%)', 'Target gross margin (%)')}
              </label>
              <Input
                type="number"
                step="1"
                min="0"
                max="85"
                value={Math.round(profile.default_target_gross_margin * 100)}
                onChange={(e) =>
                  setProfile({ ...profile, default_target_gross_margin: Math.max(0, Math.min(85, Number(e.target.value) || 0)) / 100 })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--muted)]">
                {t('Materialetillæg (%)', 'Material markup (%)')}
              </label>
              <Input
                type="number"
                step="1"
                min="0"
                max="200"
                value={Math.round(profile.default_material_markup_pct * 100)}
                onChange={(e) =>
                  setProfile({ ...profile, default_material_markup_pct: Math.max(0, Math.min(200, Number(e.target.value) || 0)) / 100 })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--muted)]">
                {t('Underentreprenør-tillæg (%)', 'Subcontractor markup (%)')}
              </label>
              <Input
                type="number"
                step="1"
                min="0"
                max="100"
                value={Math.round(profile.default_subcontractor_markup_pct * 100)}
                onChange={(e) =>
                  setProfile({ ...profile, default_subcontractor_markup_pct: Math.max(0, Math.min(100, Number(e.target.value) || 0)) / 100 })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--muted)]">
                {t('Overhead (%)', 'Overhead (%)')}
              </label>
              <Input
                type="number"
                step="1"
                min="0"
                max="50"
                value={Math.round(profile.overhead_allocation_pct * 100)}
                onChange={(e) =>
                  setProfile({ ...profile, overhead_allocation_pct: Math.max(0, Math.min(50, Number(e.target.value) || 0)) / 100 })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--muted)]">
                {t('Fakturerbare timer / dag', 'Billable hours / day')}
              </label>
              <Input
                type="number"
                step="0.5"
                min="1"
                max="16"
                value={profile.billable_hours_per_day}
                onChange={(e) =>
                  setProfile({ ...profile, billable_hours_per_day: Math.max(1, Math.min(16, Number(e.target.value) || 6.5)) })
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[var(--muted)]">
                {t('Prisspænd +/- (%)', 'Uncertainty band +/- (%)')}
              </label>
              <Input
                type="number"
                step="1"
                min="2"
                max="40"
                value={Math.round(profile.uncertainty_band_pct * 100)}
                onChange={(e) =>
                  setProfile({ ...profile, uncertainty_band_pct: Math.max(2, Math.min(40, Number(e.target.value) || 10)) / 100 })
                }
              />
            </div>
          </div>
          <div className="flex justify-end border-t border-[var(--line)] px-5 py-3">
            <button
              type="button"
              disabled={savingCalibration}
              onClick={() =>
                void saveCalibration(
                  { action: 'update_profile', ...profile },
                  t('Økonomiprofil opdateret.', 'Economic profile saved.'),
                )
              }
              className={`${buttonClass('primary', 'sm')} min-h-[44px]`}
            >
              {savingCalibration ? t('Gemmer…', 'Saving…') : t('Gem økonomiprofil', 'Save economic profile')}
            </button>
          </div>
        </Card>
      ) : null}

      {subcontractors.length > 0 || templates.length > 0 ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {subcontractors.length > 0 ? (
            <Card>
              <CardHeader
                title={t('Underentreprenører & faste satser', 'Subcontractor & fixed rates')}
                hint={t('Ex. moms kostpris pr. enhed', 'Ex-VAT unit cost')}
              />
              <div className="divide-y divide-[var(--line)]">
                {subcontractors.map((s) => (
                  <div key={s.rate_code} className="flex items-center justify-between gap-3 px-5 py-3 text-[12px]">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--text)]">{s.label}</p>
                      <p className="text-[11px] text-[var(--muted)]">{rateCodeLabel(s.rate_code, isDanish)} · {s.unit}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        min="0"
                        className="w-28 text-right"
                        value={s.unit_cost_ex_vat_dkk}
                        onChange={(e) =>
                          setSubcontractors((prev) =>
                            prev.map((row) =>
                              row.rate_code === s.rate_code
                                ? { ...row, unit_cost_ex_vat_dkk: Math.max(0, Number(e.target.value) || 0) }
                                : row,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        disabled={savingCalibration}
                        onClick={() =>
                          void saveCalibration(
                            {
                              action: 'update_subcontractor',
                              rate_code: s.rate_code,
                              unit_cost_ex_vat_dkk: s.unit_cost_ex_vat_dkk,
                              markup_pct_override: s.markup_pct_override,
                            },
                            t(`${s.label} opdateret.`, `${s.label} updated.`),
                          )
                        }
                        className={`${buttonClass('secondary', 'sm')} min-h-[44px]`}
                      >
                        {t('Gem', 'Save')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {templates.length > 0 ? (
            <Card>
              <CardHeader
                title={t('Skabeloner: Mindstepris (ex. moms)', 'Templates: Min charge (ex VAT)')}
                hint={t('Kalibrér bundgrænse pr. ydelsestype', 'Calibrate floor charge per service template')}
              />
              <div className="divide-y divide-[var(--line)]">
                {templates.map((tpl) => (
                  <div key={tpl.catalog_item_id} className="flex items-center justify-between gap-3 px-5 py-3 text-[12px]">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--text)]">{tpl.name}</p>
                      <p className="text-[11px] text-[var(--muted)]">
                        {tpl.catalog_item_id} · {tpl.pricing_unit}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        min="0"
                        className="w-28 text-right"
                        value={tpl.min_charge_ex_vat_dkk}
                        onChange={(e) =>
                          setTemplates((prev) =>
                            prev.map((row) =>
                              row.catalog_item_id === tpl.catalog_item_id
                                ? { ...row, min_charge_ex_vat_dkk: Math.max(0, Number(e.target.value) || 0) }
                                : row,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        disabled={savingCalibration}
                        onClick={() =>
                          void saveCalibration(
                            {
                              action: 'update_template',
                              catalog_item_id: tpl.catalog_item_id,
                              min_charge_ex_vat_dkk: tpl.min_charge_ex_vat_dkk,
                              target_gross_margin_override: tpl.target_gross_margin_override,
                            },
                            t(`${tpl.catalog_item_id} opdateret.`, `${tpl.catalog_item_id} updated.`),
                          )
                        }
                        className={`${buttonClass('secondary', 'sm')} min-h-[44px]`}
                      >
                        {t('Gem', 'Save')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
