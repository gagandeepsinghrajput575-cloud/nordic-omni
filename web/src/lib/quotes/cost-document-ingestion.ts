import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { withUser, jsonb } from '@/lib/db/client';
import type { CostBasis, CostDocumentType, NormalizedCostRow } from '@/contracts/unit-economics';
import { computeOk25LoadedLaborRate } from '@/lib/quotes/unit-economics-engine';

const VALID_UNITS = new Set(['stk', 'm', 'm2', 'm3', 'kg', 'liter', 'pack']);

export function parseDanishLocaleNumber(raw: string | undefined | null): number | null {
  if (!raw) return null;
  let cleaned = String(raw)
    .trim()
    .replace(/kr\.?|dkk|ekskl\.?\s*moms|inkl\.?\s*moms/gi, '')
    .replace(/,-$/g, '')
    .replace(/\s+/g, '');
  if (!cleaned) return null;

  const isPercent = cleaned.endsWith('%');
  if (isPercent) cleaned = cleaned.slice(0, -1);

  // If both '.' and ',' appear: Danish format "1.234,56" -> "1234.56"
  if (cleaned.includes(',') && cleaned.includes('.')) {
    cleaned = cleaned.replaceAll('.', '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    cleaned = cleaned.replace(',', '.');
  } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(cleaned)) {
    // Danish thousands separator without decimals: "1.250" -> "1250", "1.250.000" -> "1250000"
    cleaned = cleaned.replaceAll('.', '');
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  return isPercent ? parsed / 100 : parsed;
}

export function normalizeBaseUnit(raw: string | undefined | null): string {
  const token = String(raw || 'stk').trim().toLowerCase();
  if (/^(m2|m²|kvm)$/.test(token)) return 'm2';
  if (/^(m3|m³|kbm)$/.test(token)) return 'm3';
  if (/^(m|lbm|mtr|meter)$/.test(token)) return 'm';
  if (/^(kg|kilo)$/.test(token)) return 'kg';
  if (/^(l|ltr|liter)$/.test(token)) return 'liter';
  if (/^(pk|krt|kasse|rulle|pack|sæt)$/.test(token)) return 'pack';
  return VALID_UNITS.has(token) ? token : 'stk';
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function detectDelimiter(headerLine: string): string {
  const semiCount = (headerLine.match(/;/g) || []).length;
  const tabCount = (headerLine.match(/\t/g) || []).length;
  const commaCount = (headerLine.match(/,/g) || []).length;
  if (tabCount >= semiCount && tabCount >= commaCount && tabCount > 0) return '\t';
  if (semiCount >= commaCount && semiCount > 0) return ';';
  return ',';
}

function pickField(row: Record<string, string>, aliases: readonly string[]): string | undefined {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const exact = entries.find(([k]) => k.toLowerCase().trim() === alias);
    if (exact && exact[1] !== '') return exact[1];
  }
  for (const alias of aliases) {
    const partial = entries.find(([k]) => k.toLowerCase().includes(alias));
    if (partial && partial[1] !== '') return partial[1];
  }
  return undefined;
}

function normalizeExplicitCostBasis(raw: string | undefined): CostBasis | null {
  if (!raw) return null;
  const token = raw.trim().toLowerCase();
  if (!token) return null;
  if (
    /^(verified_net|netto|net|nt|nettopris|aftalepris|net_cost|net_price)$/.test(token)
  ) {
    return 'verified_net';
  }
  if (
    /^(gross_minus_discount|rabat|gross_discount|listepris_minus_rabat|rabataftale)$/.test(token)
  ) {
    return 'gross_minus_discount';
  }
  if (
    /^(unverified_gross_list|gross_list|gross|brutto|bruttolistepris|listepris|katalogpris|vejl)$/.test(
      token,
    )
  ) {
    return 'unverified_gross_list';
  }
  if (/^(unknown|ukendt|\?|n\/a|na)$/.test(token)) {
    return 'unknown';
  }
  return null;
}

export interface ParsedCostCsvResult {
  delimiter: string;
  headers: string[];
  rows: NormalizedCostRow[];
  warnings: string[];
}

/**
 * Tier-1 deterministic tabular parser for Danish supplier rabatfiler (Stark, LM, AO, BD),
 * payroll cost sheets, fleet ledgers, and subcontractor schedules. Zero LLM number math.
 * Enforces VAL-COST-002: gross list prices or unknown cost bases never auto-promote as net costs.
 */
export function parseCompanyCostCsv(
  text: string,
  documentType: CostDocumentType,
  options: {
    supplierHint?: string;
    existingPricesByKey?: Map<string, number>;
  } = {},
): ParsedCostCsvResult {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return {
      delimiter: ';',
      headers: [],
      rows: [],
      warnings: ['Dokumentet skal indeholde en overskriftsrække og mindst én datarække.'],
    };
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitDelimitedLine(lines[0], delimiter);
  const warnings: string[] = [];
  const rows: NormalizedCostRow[] = [];

  for (let idx = 1; idx < lines.length && idx <= 10_000; idx += 1) {
    const values = splitDelimitedLine(lines[idx], delimiter);
    const rawRow: Record<string, string> = {};
    headers.forEach((h, col) => {
      rawRow[h || `col_${col}`] = values[col] ?? '';
    });

    const validationErrors: string[] = [];
    let normalized: Record<string, unknown> = {};
    let targetTable: NormalizedCostRow['targetTable'] = 'supplier_materials';
    let priceDeltaPct: number | null = null;
    let costBasis: CostBasis | undefined;
    let forceNeedsReview = false;

    if (documentType === 'payroll_sheet') {
      targetTable = 'labor_roles';
      const roleCode =
        pickField(rawRow, ['role_code', 'rollekode', 'kode', 'fagkode']) ||
        (pickField(rawRow, ['role_name', 'rolle', 'stillingsbetegnelse', 'fag', 'medarbejder']) || `role_${idx}`)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_');
      const roleName = pickField(rawRow, ['role_name', 'rolle', 'stillingsbetegnelse', 'fag', 'medarbejder']) || roleCode;
      const wage = parseDanishLocaleNumber(pickField(rawRow, ['base_hourly_wage_dkk', 'timeløn', 'timeloen', 'grundløn', 'wage']));
      const ferie = parseDanishLocaleNumber(pickField(rawRow, ['feriepenge_pct', 'feriepenge'])) ?? 0.125;
      const fritvalg = parseDanishLocaleNumber(pickField(rawRow, ['sh_fritvalg_pct', 'fritvalg', 'sh'])) ?? 0.09;
      const pension = parseDanishLocaleNumber(pickField(rawRow, ['employer_pension_pct', 'pension', 'arbejdsgiverpension'])) ?? 0.11;
      const social = parseDanishLocaleNumber(pickField(rawRow, ['social_atp_aubi_dkk_per_hour', 'atp', 'sociale'])) ?? 24;
      const util = parseDanishLocaleNumber(pickField(rawRow, ['utilization_rate', 'faktureringsgrad', 'udnyttelse'])) ?? 0.78;
      const workModeRaw = pickField(rawRow, ['work_mode', 'arbejdstype', 'opgavetype'])?.toLowerCase();
      const workMode = workModeRaw === 'service' ? 'service' : 'project';

      const normFerie = ferie > 1 ? ferie / 100 : ferie;
      const normFritvalg = fritvalg > 1 ? fritvalg / 100 : fritvalg;
      const normPension = pension > 1 ? pension / 100 : pension;
      const normUtil = util > 1 ? util / 100 : util;

      if (wage === null || wage <= 0) validationErrors.push('Manglende eller ugyldig timeløn.');
      if (normFerie < 0.125) warnings.push(`Række ${idx}: feriepenge under lovpligtige 12,5%.`);
      if (normUtil <= 0.2 || normUtil > 1.0) validationErrors.push('Faktureringsgrad skal være mellem 0,20 og 1,00.');

      const ok25Preview =
        wage !== null && wage > 0 && normUtil > 0.2 && normUtil <= 1.0
          ? computeOk25LoadedLaborRate({
              baseHourlyWageDkk: wage,
              workMode,
              feriepengePct: normFerie,
              shFritvalgPct: normFritvalg,
              employerPensionPct: normPension,
              utilizationRate: normUtil,
              allowOutOfBandOverride: true,
            })
          : null;

      normalized = {
        role_code: roleCode,
        role_name: roleName,
        base_hourly_wage_dkk: wage ?? 0,
        feriepenge_pct: normFerie,
        sh_fritvalg_pct: normFritvalg,
        employer_pension_pct: normPension,
        social_atp_aubi_dkk_per_hour: social,
        utilization_rate: normUtil,
        ...(ok25Preview
          ? {
              productive_hours_base: ok25Preview.productiveHoursBase,
              compounded_ok25_direct_burden_pct: ok25Preview.directCompoundedBurdenPct,
              total_employer_burden_pct: ok25Preview.totalEmployerBurdenPct,
              effective_billable_cost_ok25_dkk: ok25Preview.effectiveBillableCostPerHourDkk,
            }
          : {}),
      };
    } else if (documentType === 'fleet_ledger') {
      targetTable = 'fleet_cost_profiles';
      const vehicleClass = (
        pickField(rawRow, ['vehicle_class', 'bilklasse', 'vogn', 'regnr']) || `van_${idx}`
      )
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_');
      const label = pickField(rawRow, ['label', 'beskrivelse', 'biltype', 'navn']) || vehicleClass;
      const lease = parseDanishLocaleNumber(pickField(rawRow, ['monthly_lease_dkk', 'leasing', 'ydelse'])) ?? 0;
      const insurance = parseDanishLocaleNumber(pickField(rawRow, ['monthly_insurance_tax_maintenance_dkk', 'forsikring', 'drift'])) ?? 0;
      const jobs = parseDanishLocaleNumber(pickField(rawRow, ['assumed_billable_jobs_per_month', 'opgaver', 'ture'])) ?? 35;
      const fuel = parseDanishLocaleNumber(pickField(rawRow, ['fuel_or_kwh_dkk_per_km', 'brændstof', 'diesel', 'el_km'])) ?? 2.2;
      const wear = parseDanishLocaleNumber(pickField(rawRow, ['wear_tires_dkk_per_km', 'slidtage', 'dæk'])) ?? 2.6;

      if (jobs <= 0) validationErrors.push('Antal opgaver pr. måned skal være > 0.');
      normalized = {
        vehicle_class: vehicleClass,
        label,
        monthly_lease_dkk: lease,
        monthly_insurance_tax_maintenance_dkk: insurance,
        assumed_billable_jobs_per_month: jobs,
        fuel_or_kwh_dkk_per_km: fuel,
        wear_tires_dkk_per_km: wear,
      };
    } else {
      targetTable = 'supplier_materials';
      const supplierName =
        pickField(rawRow, ['supplier_name', 'leverandør', 'grossist']) ||
        options.supplierHint?.trim() ||
        'Grossist';
      const sku = pickField(rawRow, ['supplier_sku', 'varenr', 'varenummer', 'sku', 'db-nr', 'el-nr', 'vvs-nr']) || `SKU-${idx}`;
      const category = pickField(rawRow, ['canonical_category', 'kategori', 'varegruppe']) || 'general_material';
      const name = pickField(rawRow, ['name', 'varenavn', 'beskrivelse', 'tekst', 'produkt']) || sku;
      const baseUnit = normalizeBaseUnit(pickField(rawRow, ['base_unit', 'enhed', 'unit']));
      const packQty = parseDanishLocaleNumber(pickField(rawRow, ['pack_quantity', 'antal', 'kolli', 'indhold'])) ?? 1;

      const explicitBasis = normalizeExplicitCostBasis(
        pickField(rawRow, ['cost_basis', 'prisgrundlag', 'prisbasis', 'basis', 'pristype']),
      );
      const netColRaw = pickField(rawRow, [
        'nettopris',
        'net_price',
        'net_unit_cost',
        'net_unit_cost_dkk',
        'kostpris',
        'din pris',
        'aftalepris',
      ]);
      const listColRaw = pickField(rawRow, [
        'list_price_ex_vat_dkk',
        'listepris',
        'bruttopris',
        'katalogpris',
        'vejl. pris',
        'vejledende pris',
      ]);
      const genericPriceColRaw = !listColRaw
        ? pickField(rawRow, ['pris', 'enhedspris', 'price'])
        : undefined;
      const discountColRaw = pickField(rawRow, ['discount_pct', 'rabat', 'rabatpct', 'rabatsats']);

      const netDirect = parseDanishLocaleNumber(netColRaw);
      const explicitListPrice = parseDanishLocaleNumber(listColRaw);
      const genericPrice = parseDanishLocaleNumber(genericPriceColRaw);
      const rawDiscountParsed = parseDanishLocaleNumber(discountColRaw);
      const normalizedDiscountInput =
        rawDiscountParsed === null
          ? null
          : rawDiscountParsed > 1
            ? rawDiscountParsed / 100
            : rawDiscountParsed;

      if (
        normalizedDiscountInput !== null &&
        (normalizedDiscountInput < 0 || normalizedDiscountInput >= 1)
      ) {
        validationErrors.push('Ugyldig rabatprocent (skal være mellem 0% og under 100%).');
      }

      let effectiveList = 0;
      let effectiveDiscount = 0;
      let resolvedBasis: CostBasis = 'unknown';

      if (explicitBasis === 'unknown' || explicitBasis === 'unverified_gross_list') {
        resolvedBasis = explicitBasis;
        effectiveList = explicitListPrice ?? genericPrice ?? netDirect ?? 0;
        effectiveDiscount = 0;
        forceNeedsReview = true;
        warnings.push(
          `Række ${idx} (${sku}): Prisgrundlag markeret som "${resolvedBasis}" – kræver manuel godkendelse før brug.`,
        );
      } else if (netDirect !== null && netDirect > 0) {
        const refList = explicitListPrice ?? genericPrice;
        if (refList !== null && refList > 0) {
          if (netDirect > refList) {
            validationErrors.push('Nettopris overstiger bruttolistepris.');
            effectiveList = netDirect;
            resolvedBasis = 'unknown';
          } else {
            effectiveList = refList;
            if (
              normalizedDiscountInput !== null &&
              normalizedDiscountInput > 0 &&
              normalizedDiscountInput < 1
            ) {
              const expectedFromDiscount = refList * (1 - normalizedDiscountInput);
              const tolerance = Math.max(0.5, expectedFromDiscount * 0.02);
              if (Math.abs(expectedFromDiscount - netDirect) > tolerance) {
                forceNeedsReview = true;
                warnings.push(
                  `Række ${idx} (${sku}): Oplyst nettopris afviger fra listepris minus rabat – kræver gennemsyn.`,
                );
              }
              effectiveDiscount = Number((1 - netDirect / refList).toFixed(4));
              resolvedBasis =
                explicitBasis === 'verified_net' ? 'verified_net' : 'gross_minus_discount';
            } else {
              effectiveDiscount = Math.max(0, Math.min(0.98, 1 - netDirect / refList));
              resolvedBasis =
                explicitBasis === 'gross_minus_discount' ? 'gross_minus_discount' : 'verified_net';
            }
          }
        } else {
          effectiveList = netDirect;
          effectiveDiscount = 0;
          resolvedBasis = 'verified_net';
        }
      } else if (explicitListPrice !== null && explicitListPrice > 0) {
        effectiveList = explicitListPrice;
        if (
          normalizedDiscountInput !== null &&
          normalizedDiscountInput > 0 &&
          normalizedDiscountInput < 1
        ) {
          effectiveDiscount = normalizedDiscountInput;
          resolvedBasis = 'gross_minus_discount';
        } else if (explicitBasis === 'verified_net') {
          effectiveDiscount = 0;
          resolvedBasis = 'verified_net';
        } else {
          effectiveDiscount = 0;
          resolvedBasis = 'unverified_gross_list';
          forceNeedsReview = true;
          warnings.push(
            `Række ${idx} (${sku}): Uverificeret bruttolistepris uden dokumenteret rabat eller nettopris – kan indeholde 50–85% grossisttillæg.`,
          );
        }
      } else if (genericPrice !== null && genericPrice > 0) {
        effectiveList = genericPrice;
        if (
          normalizedDiscountInput !== null &&
          normalizedDiscountInput > 0 &&
          normalizedDiscountInput < 1
        ) {
          effectiveDiscount = normalizedDiscountInput;
          resolvedBasis = 'gross_minus_discount';
        } else if (explicitBasis === 'verified_net') {
          effectiveDiscount = 0;
          resolvedBasis = 'verified_net';
        } else {
          effectiveDiscount = 0;
          resolvedBasis = 'unknown';
          forceNeedsReview = true;
          warnings.push(
            `Række ${idx} (${sku}): Prisgrundlag er ukendt (hverken verificeret nettopris eller rabat) – afventer godkendelse.`,
          );
        }
      }

      costBasis = resolvedBasis;

      if (effectiveList <= 0) validationErrors.push('Manglende eller ugyldig pris (ekskl. moms).');
      if (packQty <= 0) validationErrors.push('Kolli-/pakkeantal skal være > 0.');

      const isVerifiedNetCost =
        resolvedBasis === 'verified_net' || resolvedBasis === 'gross_minus_discount';
      const computedNet = (effectiveList * (1 - effectiveDiscount)) / (packQty || 1);

      if (isVerifiedNetCost) {
        const prevNet = options.existingPricesByKey?.get(`${supplierName}::${sku}`);
        if (prevNet && prevNet > 0) {
          priceDeltaPct = Number(((computedNet - prevNet) / prevNet).toFixed(4));
          if (Math.abs(priceDeltaPct) > 0.10) {
            warnings.push(`SKU ${sku} (${name}) ændrer nettopris med ${(priceDeltaPct * 100).toFixed(1)}%.`);
          }
        }
      }

      const rawOriginalList = explicitListPrice ?? genericPrice ?? null;
      normalized = {
        supplier_name: supplierName,
        supplier_sku: sku,
        canonical_category: category,
        name,
        base_unit: baseUnit,
        pack_quantity: packQty,
        list_price_ex_vat_dkk: Number(effectiveList.toFixed(4)),
        discount_pct: Number(effectiveDiscount.toFixed(4)),
        net_unit_cost_ex_vat_dkk: isVerifiedNetCost ? Number(computedNet.toFixed(4)) : null,
        cost_basis: resolvedBasis,
        is_verified_net_cost: isVerifiedNetCost,
        original_list_price_ex_vat_dkk:
          rawOriginalList !== null ? Number(rawOriginalList.toFixed(4)) : null,
        original_discount_pct:
          normalizedDiscountInput !== null ? Number(normalizedDiscountInput.toFixed(4)) : null,
        supplier_attribution: {
          supplier_name: supplierName,
          supplier_sku: sku,
          document_type: documentType,
          cost_basis: resolvedBasis,
        },
      };
    }

    const reviewStatus: NormalizedCostRow['reviewStatus'] =
      validationErrors.length > 0 ||
      forceNeedsReview ||
      (priceDeltaPct !== null && Math.abs(priceDeltaPct) > 0.10)
        ? 'needs_review'
        : 'auto_valid';

    rows.push({
      rowIndex: idx,
      targetTable,
      rawRow,
      normalized,
      confidence: validationErrors.length > 0 ? 0.5 : forceNeedsReview ? 0.7 : 1.0,
      validationErrors,
      priceDeltaPct,
      reviewStatus,
      ...(costBasis ? { costBasis } : {}),
    });
  }

  return { delimiter, headers, rows, warnings };
}

export async function ingestAndStageCostDocument(input: {
  userId: string;
  tenantId: string;
  documentType: CostDocumentType;
  supplierHint: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}) {
  const hash = createHash('sha256').update(input.buffer).digest('hex');
  const docId = randomUUID();
  const safeName = input.fileName.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 120) || 'cost-sheet.csv';
  const dir = path.join(process.cwd(), 'data', 'cost-docs', input.tenantId);
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${docId}_${safeName}`);
  await fs.writeFile(filePath, input.buffer, { flag: 'wx' });

  const text = input.buffer.toString('utf8');

  return withUser(input.userId, async (tx) => {
    const existingRows = await tx`
      select supplier_name, supplier_sku, net_unit_cost_dkk::float8
        from public.supplier_materials
       where tenant_id = ${input.tenantId} and is_active = true
    `;
    const priceMap = new Map<string, number>();
    for (const r of existingRows) {
      priceMap.set(`${r.supplier_name}::${r.supplier_sku}`, Number(r.net_unit_cost_dkk));
    }

    const parsed = parseCompanyCostCsv(text, input.documentType, {
      supplierHint: input.supplierHint,
      existingPricesByKey: priceMap,
    });

    await tx`
      insert into public.tenant_cost_documents (
        id, tenant_id, document_type, supplier_hint, file_name, file_path,
        mime_type, file_size_bytes, content_hash, parse_status, parser_used,
        warnings_json, row_count, uploaded_by
      ) values (
        ${docId}, ${input.tenantId}, ${input.documentType}, ${input.supplierHint},
        ${safeName}, ${filePath}, ${input.mimeType}, ${input.buffer.length},
        ${hash}, 'parsed_pending_review', 'csv_deterministic',
        ${jsonb(parsed.warnings)}::jsonb, ${parsed.rows.length}, ${input.userId}
      )
    `;

    for (const row of parsed.rows) {
      await tx`
        insert into public.cost_ingestion_rows (
          tenant_id, document_id, row_index, raw_row_json, normalized_json,
          target_table, confidence, validation_errors, price_delta_pct, review_status
        ) values (
          ${input.tenantId}, ${docId}, ${row.rowIndex}, ${jsonb(row.rawRow)}::jsonb,
          ${jsonb(row.normalized)}::jsonb, ${row.targetTable}, ${row.confidence},
          ${jsonb(row.validationErrors)}::jsonb, ${row.priceDeltaPct}, ${row.reviewStatus}
        )
      `;
    }

    return {
      documentId: docId,
      rowCount: parsed.rows.length,
      autoValidCount: parsed.rows.filter((r) => r.reviewStatus === 'auto_valid').length,
      needsReviewCount: parsed.rows.filter((r) => r.reviewStatus === 'needs_review').length,
      warnings: parsed.warnings,
    };
  });
}

export async function approveStagedCostDocument(input: {
  userId: string;
  tenantId: string;
  documentId: string;
  includeFlaggedRows?: boolean;
  allowUnverifiedGrossList?: boolean;
}) {
  return withUser(input.userId, async (tx) => {
    const rows = await tx`
      select id, row_index, target_table, normalized_json, review_status, validation_errors
        from public.cost_ingestion_rows
       where tenant_id = ${input.tenantId} and document_id = ${input.documentId}
       order by row_index asc
    `;
    let applied = 0;
    let skipped = 0;
    const skippedRows: Array<{
      rowIndex: number;
      targetTable: string;
      reason: string;
      validationErrors: unknown[];
    }> = [];

    for (const row of rows) {
      const rowIndex = Number(row.row_index);
      const errs = Array.isArray(row.validation_errors) ? row.validation_errors : [];
      if (errs.length > 0) {
        skipped += 1;
        skippedRows.push({
          rowIndex,
          targetTable: String(row.target_table),
          reason: 'validation_errors',
          validationErrors: errs,
        });
        continue;
      }
      if (row.review_status === 'needs_review' && !input.includeFlaggedRows) {
        skipped += 1;
        skippedRows.push({
          rowIndex,
          targetTable: String(row.target_table),
          reason: 'needs_review',
          validationErrors: [],
        });
        continue;
      }

      const data = row.normalized_json as Record<string, unknown>;
      if (
        row.target_table !== 'supplier_materials' &&
        row.target_table !== 'labor_roles' &&
        row.target_table !== 'fleet_cost_profiles'
      ) {
        skipped += 1;
        skippedRows.push({
          rowIndex,
          targetTable: String(row.target_table),
          reason: 'unsupported_target_table',
          validationErrors: [],
        });
        continue;
      }
      if (row.target_table === 'supplier_materials') {
        const basis = typeof data.cost_basis === 'string' ? data.cost_basis : 'unknown';
        const isUnverified =
          data.is_verified_net_cost === false ||
          basis === 'unverified_gross_list' ||
          basis === 'unknown';
        if (isUnverified && !input.allowUnverifiedGrossList) {
          skipped += 1;
          skippedRows.push({
            rowIndex,
            targetTable: String(row.target_table),
            reason: 'unverified_cost_basis',
            validationErrors: [],
          });
          continue;
        }

        await tx`
          insert into public.supplier_materials (
            tenant_id, source_document_id, supplier_name, supplier_sku,
            canonical_category, name, base_unit, pack_quantity,
            list_price_ex_vat_dkk, discount_pct
          ) values (
            ${input.tenantId}, ${input.documentId},
            ${String(data.supplier_name)}, ${String(data.supplier_sku)},
            ${String(data.canonical_category)}, ${String(data.name)},
            ${String(data.base_unit)}, ${Number(data.pack_quantity || 1)},
            ${Number(data.list_price_ex_vat_dkk)}, ${Number(data.discount_pct || 0)}
          )
          on conflict (tenant_id, supplier_name, supplier_sku, effective_from)
          do update set
            list_price_ex_vat_dkk = excluded.list_price_ex_vat_dkk,
            discount_pct = excluded.discount_pct,
            pack_quantity = excluded.pack_quantity,
            name = excluded.name,
            canonical_category = excluded.canonical_category,
            source_document_id = excluded.source_document_id,
            updated_at = now()
        `;
        applied += 1;
      } else if (row.target_table === 'labor_roles') {
        await tx`
          insert into public.labor_roles (
            tenant_id, source_document_id, role_code, role_name,
            base_hourly_wage_dkk, feriepenge_pct, sh_fritvalg_pct,
            employer_pension_pct, social_atp_aubi_dkk_per_hour, utilization_rate
          ) values (
            ${input.tenantId}, ${input.documentId},
            ${String(data.role_code)}, ${String(data.role_name)},
            ${Number(data.base_hourly_wage_dkk)}, ${Number(data.feriepenge_pct)},
            ${Number(data.sh_fritvalg_pct)}, ${Number(data.employer_pension_pct)},
            ${Number(data.social_atp_aubi_dkk_per_hour)}, ${Number(data.utilization_rate)}
          )
          on conflict (tenant_id, role_code)
          do update set
            base_hourly_wage_dkk = excluded.base_hourly_wage_dkk,
            feriepenge_pct = excluded.feriepenge_pct,
            sh_fritvalg_pct = excluded.sh_fritvalg_pct,
            employer_pension_pct = excluded.employer_pension_pct,
            social_atp_aubi_dkk_per_hour = excluded.social_atp_aubi_dkk_per_hour,
            utilization_rate = excluded.utilization_rate,
            source_document_id = excluded.source_document_id,
            updated_at = now()
        `;
        applied += 1;
      } else if (row.target_table === 'fleet_cost_profiles') {
        await tx`
          insert into public.fleet_cost_profiles (
            tenant_id, source_document_id, vehicle_class, label,
            monthly_lease_dkk, monthly_insurance_tax_maintenance_dkk,
            assumed_billable_jobs_per_month, fuel_or_kwh_dkk_per_km, wear_tires_dkk_per_km
          ) values (
            ${input.tenantId}, ${input.documentId},
            ${String(data.vehicle_class)}, ${String(data.label)},
            ${Number(data.monthly_lease_dkk)}, ${Number(data.monthly_insurance_tax_maintenance_dkk)},
            ${Number(data.assumed_billable_jobs_per_month)},
            ${Number(data.fuel_or_kwh_dkk_per_km)}, ${Number(data.wear_tires_dkk_per_km)}
          )
          on conflict (tenant_id, vehicle_class)
          do update set
            monthly_lease_dkk = excluded.monthly_lease_dkk,
            monthly_insurance_tax_maintenance_dkk = excluded.monthly_insurance_tax_maintenance_dkk,
            assumed_billable_jobs_per_month = excluded.assumed_billable_jobs_per_month,
            fuel_or_kwh_dkk_per_km = excluded.fuel_or_kwh_dkk_per_km,
            wear_tires_dkk_per_km = excluded.wear_tires_dkk_per_km,
            source_document_id = excluded.source_document_id,
            updated_at = now()
        `;
        applied += 1;
      }

      await tx`
        update public.cost_ingestion_rows set review_status = 'approved' where id = ${row.id}
      `;
    }

    if (skipped === 0 && applied > 0) {
      await tx`
        update public.tenant_cost_documents
           set parse_status = 'approved',
               approved_by = ${input.userId},
               approved_at = now(),
               updated_at = now()
         where id = ${input.documentId} and tenant_id = ${input.tenantId}
      `;
    }

    return { applied, skipped, skippedRows };
  });
}
