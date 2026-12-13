import { getContractorMaterialRecommendations } from '@/lib/quotes/material-recommendations';

export interface QuoteExplanationLineItem {
  kind?: string;
  code?: string;
  label?: string;
  quantity?: number;
  unit?: string;
  unitCostExVatDkk?: number;
  wasteFactorPct?: number;
  markupPct?: number;
  lineCostExVatDkk?: number;
}

export interface QuoteExplanationInput {
  serviceName: string;
  catalogItemId?: string | null;
  scopeValue?: number | null;
  pricingUnit?: string | null;
  contactName?: string | null;
  createdAt?: string | null;
  materialsCostExVat: number;
  laborCostExVat: number;
  fleetCostExVat: number;
  subcontractorsCostExVat: number;
  overheadCostExVat: number;
  totalCogsExVat: number;
  targetGrossMargin: number;
  projectedGrossProfitExVat: number;
  sellExVatMid: number;
  sellIncVatMin: number;
  sellIncVatMid: number;
  sellIncVatMax: number;
  vatRate?: number;
  estimatedHoursMin?: number | null;
  estimatedHoursMax?: number | null;
  calendarDaysMin?: number | null;
  calendarDaysMax?: number | null;
  contingencyPct?: number | null;
  lineItems?: QuoteExplanationLineItem[];
  minChargeExVatDkk?: number | null;
  lessons?: Array<{
    mistakeSummary: string;
    correctionRule: string;
    adjustmentPct: number;
    fixedAdderExVatDkk: number;
  }>;
}

const fmt = (n: number) => `${Math.round(n).toLocaleString('da-DK')} kr.`;
const fmtSigned = (n: number) => `${n >= 0 ? '+' : '-'}${Math.round(Math.abs(n)).toLocaleString('da-DK')} kr.`;
const pct = (n: number) => `${Math.round(n * 100)}%`;

/**
 * Generates a transparent, plain-language contractor-only breakdown explaining
 * every cost bucket, formula step, margin math, owner pricing lessons, and
 * template min-charge floor separately. Never send this output to public customers.
 */
export function buildContractorQuoteExplanation(
  input: QuoteExplanationInput,
  isDanish: boolean,
): string {
  const vatRate = input.vatRate ?? 0.25;
  const marginPct = Math.round(input.targetGrossMargin * 100);
  const costBasedMid =
    input.targetGrossMargin < 0.99
      ? input.totalCogsExVat / (1 - input.targetGrossMargin)
      : input.sellExVatMid;

  // Determine exact owner pricing-lesson calibration delta (separate from template min-charge floor)
  const calibrationLine = (input.lineItems ?? []).find(
    (item) => item.code === 'learned_pricing_calibration' && typeof item.lineCostExVatDkk === 'number',
  );
  let lessonDeltaExVat = 0;
  if (calibrationLine && typeof calibrationLine.lineCostExVatDkk === 'number') {
    lessonDeltaExVat = calibrationLine.lineCostExVatDkk;
  } else if ((input.lessons ?? []).length > 0) {
    const totalPct = Math.max(
      -0.3,
      Math.min(0.5, (input.lessons ?? []).reduce((acc, l) => acc + (Number.isFinite(l.adjustmentPct) ? l.adjustmentPct : 0), 0)),
    );
    const totalFixed = Math.max(
      -50000,
      Math.min(150000, (input.lessons ?? []).reduce((acc, l) => acc + (Number.isFinite(l.fixedAdderExVatDkk) ? l.fixedAdderExVatDkk : 0), 0)),
    );
    const calibrated = Math.max(0, costBasedMid * (1 + totalPct) + totalFixed);
    lessonDeltaExVat = Math.round((calibrated - costBasedMid) * 100) / 100;
  }

  const calibratedMidExVat = Math.max(0, costBasedMid + lessonDeltaExVat);
  const minFloorTriggered =
    input.minChargeExVatDkk != null
      ? input.minChargeExVatDkk > calibratedMidExVat + 1 && input.sellExVatMid >= input.minChargeExVatDkk - 1
      : input.sellExVatMid > calibratedMidExVat + 500;
  const effectiveMargin =
    input.sellExVatMid > 0
      ? Math.round(((input.sellExVatMid - input.totalCogsExVat) / input.sellExVatMid) * 100)
      : marginPct;

  const topItems = (input.lineItems ?? [])
    .filter((i) => typeof i.lineCostExVatDkk === 'number' && i.lineCostExVatDkk !== 0)
    .slice(0, 6)
    .map((i) => {
      const extras: string[] = [];
      if (i.wasteFactorPct && i.wasteFactorPct > 0) {
        extras.push(isDanish ? `+${pct(i.wasteFactorPct)} spild` : `+${pct(i.wasteFactorPct)} waste`);
      }
      if (i.markupPct && i.markupPct > 0) {
        extras.push(isDanish ? `+${pct(i.markupPct)} avancetillæg` : `+${pct(i.markupPct)} markup`);
      }
      const extraStr = extras.length > 0 ? ` (${extras.join(', ')})` : '';
      return `• ${i.label || i.code || 'Post'}: ${i.quantity ?? 1} ${i.unit || 'stk'} → ${fmt(i.lineCostExVatDkk ?? 0)} ex. moms${extraStr}`;
    });

  const lessonLines = (input.lessons ?? []).map((l) => {
    const adj: string[] = [];
    if (l.adjustmentPct !== 0) adj.push(`${l.adjustmentPct > 0 ? '+' : ''}${pct(l.adjustmentPct)}`);
    if (l.fixedAdderExVatDkk !== 0) adj.push(`${l.fixedAdderExVatDkk > 0 ? '+' : ''}${fmt(l.fixedAdderExVatDkk)} ex. moms`);
    return `• ${l.correctionRule}${adj.length ? ` [${adj.join(', ')}]` : ''}`;
  });

  if (isDanish) {
    const lines: string[] = [
      `📊 Prisforklaring: ${input.serviceName}${input.contactName ? ` (${input.contactName})` : ''}${input.scopeValue ? ` · ${input.scopeValue} ${input.pricingUnit || ''}` : ''}`,
      '',
      '1. Direkte omkostninger (ex. moms):',
      `• Materialer (inkl. spild & indkøbstillæg): ${fmt(input.materialsCostExVat)}`,
      `• Arbejdsløn (OK25 belastet timeløn): ${fmt(input.laborCostExVat)}${input.estimatedHoursMin ? ` (${input.estimatedHoursMin}–${input.estimatedHoursMax} timer)` : ''}`,
      `• Servicevogn & kørsel: ${fmt(input.fleetCostExVat)}`,
      `• Underentreprenører: ${fmt(input.subcontractorsCostExVat)}`,
      `• Overhead (admin, værktøj, garanti): ${fmt(input.overheadCostExVat)}`,
      `→ Samlet kostpris (COGS): ${fmt(input.totalCogsExVat)} ex. moms`,
      '',
      '2. Avance & moms:',
      `• Formel: Kostpris / (1 - ${marginPct}% DG) = ${fmt(costBasedMid)} ex. moms`,
      ...(lessonDeltaExVat !== 0
        ? [`• Ejerens gemte prisjustering (prislæringer): ${fmtSigned(lessonDeltaExVat)} ex. moms → ${fmt(calibratedMidExVat)} ex. moms.`]
        : []),
      ...(minFloorTriggered
        ? [`• Minimumspris aktiveret: Skabelonens gulv hævede salgsprisen til ${fmt(input.sellExVatMid)} ex. moms (effektiv DG: ${effectiveMargin}%).`]
        : [`• Forventet dækningsbidrag: ${fmt(input.projectedGrossProfitExVat)} ex. moms (${effectiveMargin}% DG).`]),
      `• Tillagt ${pct(vatRate)} moms → Kundepris: ${fmt(input.sellIncVatMin)} – ${fmt(input.sellIncVatMax)} inkl. moms (midt: ${fmt(input.sellIncVatMid)})`,
    ];

    if (input.contingencyPct != null) {
      lines.push(`• Anbefalet uforudset-buffer (uden for basispris): ${pct(input.contingencyPct)}`);
    }
    if (topItems.length > 0) {
      lines.push('', '3. Vigtigste linjeposter:', ...topItems);
    }
    if (lessonLines.length > 0) {
      lines.push('', '4. Anvendte prislæringer fra tidligere fejl:', ...lessonLines);
    }
    const matRecsDa = getContractorMaterialRecommendations(`${input.serviceName} ${input.catalogItemId ?? ''}`);
    lines.push(
      '',
      '5. Materialeanbefalinger & opsalgsguide til kunden:',
      ...matRecsDa.map((m) => `• ${m.tierLabelDa}: ${m.brandsAndSpecsDa} (${m.relativePriceNoteDa}) — Tip: ${m.contractorTipDa}`),
      '',
      'Vil du korrigere noget fremover? Skriv f.eks.: "Lær af fejl på proj-bath: Glemte bortskaffelse, læg altid 6500 kr til" eller "...læg altid 10% til".',
    );
    return lines.join('\n');
  }

  const lines: string[] = [
    `📊 Quote Breakdown: ${input.serviceName}${input.contactName ? ` (${input.contactName})` : ''}${input.scopeValue ? ` · ${input.scopeValue} ${input.pricingUnit || ''}` : ''}`,
    '',
    '1. Direct Costs (ex. VAT):',
    `• Materials (incl. waste & material markup): ${fmt(input.materialsCostExVat)}`,
    `• Labor (OK25 loaded hourly cost): ${fmt(input.laborCostExVat)}${input.estimatedHoursMin ? ` (${input.estimatedHoursMin}–${input.estimatedHoursMax} hrs)` : ''}`,
    `• Service van & dispatch: ${fmt(input.fleetCostExVat)}`,
    `• Subcontractors: ${fmt(input.subcontractorsCostExVat)}`,
    `• Overhead (admin, tools, warranty): ${fmt(input.overheadCostExVat)}`,
    `→ Total Cost (COGS): ${fmt(input.totalCogsExVat)} ex. VAT`,
    '',
    '2. Margin & VAT Math:',
    `• Formula: COGS / (1 - ${marginPct}% target margin) = ${fmt(costBasedMid)} ex. VAT`,
    ...(lessonDeltaExVat !== 0
      ? [`• Owner's saved pricing adjustment (pricing lessons): ${fmtSigned(lessonDeltaExVat)} ex. VAT → ${fmt(calibratedMidExVat)} ex. VAT.`]
      : []),
    ...(minFloorTriggered
      ? [`• Minimum charge floor applied: raised sell price to ${fmt(input.sellExVatMid)} ex. VAT (effective margin: ${effectiveMargin}%).`]
      : [`• Projected gross profit: ${fmt(input.projectedGrossProfitExVat)} ex. VAT (${effectiveMargin}% gross margin).`]),
    `• Plus ${pct(vatRate)} Danish VAT → Customer Range: ${fmt(input.sellIncVatMin)} – ${fmt(input.sellIncVatMax)} incl. VAT (midpoint: ${fmt(input.sellIncVatMid)})`,
  ];

  if (input.contingencyPct != null) {
    lines.push(`• Recommended contingency buffer (outside base price): ${pct(input.contingencyPct)}`);
  }
  if (topItems.length > 0) {
    lines.push('', '3. Key Cost Line Items:', ...topItems);
  }
  if (lessonLines.length > 0) {
    lines.push('', '4. Learned Pricing Rules Applied:', ...lessonLines);
  }
  const matRecsEn = getContractorMaterialRecommendations(`${input.serviceName} ${input.catalogItemId ?? ''}`);
  lines.push(
    '',
    '5. Recommended Material Tiers & Upsell Guide:',
    ...matRecsEn.map((m) => `• ${m.tierLabelEn}: ${m.brandsAndSpecsEn} (${m.relativePriceNoteEn}) — Tip: ${m.contractorTipEn}`),
    '',
    'Want to teach the quote agent from a mistake? Say: "Learn from mistake on proj-bath: Forgot demolition disposal, add 6500 kr next time" or "...add +10%".',
  );
  return lines.join('\n');
}
