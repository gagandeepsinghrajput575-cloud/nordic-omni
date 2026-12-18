import type { FormalOfferLineItem } from './quote-compliance';

/**
 * Shared integrity helpers for formal offers:
 * - resolve a real § 8 trader address (never the contact string or "Danmark")
 * - reconcile base ex-VAT × VAT, the stated total, and line items
 * - build reconciled, customer-facing line items without internal COGS labels
 * - detect whether an automated/personalized pricing adjustment was applied
 */

const COUNTRY_ONLY = new Set([
  'danmark',
  'denmark',
  'dk',
  'danish',
  'danmark.',
  'denmark.',
  'københavn',
  'copenhagen',
]);

const STREET_AND_NUMBER_RE = /[A-Za-zÆØÅæøåÄÖÜäöüß.\- ]{2,}\s+\d+[A-Za-z]?\b/;
const POSTAL_CODE_RE = /\b\d{4}\b/;

/**
 * A real trader address must look like a street + house number with a postal
 * code. Country-only strings ("Danmark"), e-mail/phone fragments, and bare
 * contact strings are rejected.
 */
export function isRealTraderAddress(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < 8 || trimmed.length > 300) return false;
  if (COUNTRY_ONLY.has(trimmed.toLowerCase())) return false;
  if (trimmed.includes('@')) return false;
  if (!/[A-Za-zÆØÅæøåÄÖÜäöüß]/.test(trimmed)) return false;
  if (!POSTAL_CODE_RE.test(trimmed)) return false;
  return STREET_AND_NUMBER_RE.test(trimmed);
}

export interface ResolvedTraderIdentity {
  address: string | null;
  email: string | null;
  phone: string | null;
  /** An explicitly supplied value that failed address validation. */
  rejectedAddress: string | null;
}

function looksLikePhone(part: string): boolean {
  if (part.includes('@')) return false;
  const digits = part.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15 && /^[+\d\s()\-]+$/.test(part.trim());
}

/**
 * Splits the stored `email · phone · address` contact string and prefers an
 * explicitly supplied address. Never returns the whole contact string or a
 * country name as the address.
 */
export function resolveTraderIdentity(input: {
  contact?: string | null;
  explicitAddress?: string | null;
  fallbackEmail?: string | null;
  fallbackPhone?: string | null;
}): ResolvedTraderIdentity {
  const parts = String(input.contact ?? '')
    .split('·')
    .map((part) => part.trim())
    .filter(Boolean);

  const email = parts.find((part) => part.includes('@')) || input.fallbackEmail?.trim() || null;
  const phone =
    parts.find((part) => looksLikePhone(part)) || input.fallbackPhone?.trim() || null;
  const contactAddress = parts.find((part) => isRealTraderAddress(part)) ?? null;

  const explicit = input.explicitAddress?.trim() || null;
  let address: string | null = contactAddress;
  let rejectedAddress: string | null = null;
  if (explicit) {
    if (isRealTraderAddress(explicit)) address = explicit;
    else rejectedAddress = explicit;
  }

  return { address, email, phone, rejectedAddress };
}

export interface QuoteAmountReconciliation {
  ok: boolean;
  expectedTotalIncVatDkk: number;
  statedTotalIncVatDkk: number;
  lineItemsTotalIncVatDkk: number | null;
  issues: Array<{ code: string; message: string }>;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function toNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

interface NormalizedLine {
  title: string;
  quantity: number;
  unit: string;
  unitPriceIncVatDkk: number;
  lineTotalIncVatDkk: number;
  internal: boolean;
}

const INTERNAL_KINDS = new Set([
  'material',
  'materials',
  'labor',
  'labour',
  'overhead',
  'fleet',
  'subcontractor',
  'subcontractors',
  'cost',
]);

const INTERNAL_CODE_RE =
  /^(?:overhead|learned_pricing_calibration|emergency_dispatch_surcharge|cost_|material_|labor_|fleet_|subcontractor_)/i;

const INTERNAL_LABEL_RE =
  /\b(cogs|kostpris|dækningsbidrag|daekningsbidrag|avance|margin|overhead|kalibrering|læring|laering|arbejdsløn|arbejdsloen|materialeomkostning|servicevogn|underentreprenør|underentreprenoer|administration|garanti)\b/i;

function normalizeOne(raw: unknown, vatMultiplier: number): NormalizedLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;

  const explicitUnit = toNumber(rec.unitPriceIncVatDkk);
  const explicitTotal = toNumber(rec.lineTotalIncVatDkk);
  const unitCostExVat = toNumber(rec.unitCostExVatDkk);
  const lineCostExVat = toNumber(rec.lineCostExVatDkk);
  const amountExVat = toNumber(rec.amountExVatDkk);

  const quantity = Math.max(1, toNumber(rec.quantity) ?? 1);
  const unitPriceIncVatDkk =
    explicitUnit ??
    (unitCostExVat !== null
      ? round2(unitCostExVat * vatMultiplier)
      : explicitTotal !== null
        ? round2(explicitTotal / quantity)
        : 0);
  const lineTotalIncVatDkk =
    explicitTotal ??
    (lineCostExVat !== null
      ? round2(lineCostExVat * vatMultiplier)
      : amountExVat !== null
        ? round2(amountExVat * vatMultiplier)
        : round2(unitPriceIncVatDkk * quantity));

  const title = String(rec.title ?? rec.label ?? '').trim();
  const kind = typeof rec.kind === 'string' ? rec.kind.toLowerCase() : '';
  const code = typeof rec.code === 'string' ? rec.code : '';

  const hasCostShape =
    unitCostExVat !== null ||
    lineCostExVat !== null ||
    amountExVat !== null ||
    typeof rec.markupPct === 'number' ||
    typeof rec.wasteFactorPct === 'number';
  const internal =
    hasCostShape ||
    INTERNAL_KINDS.has(kind) ||
    INTERNAL_CODE_RE.test(code) ||
    (!title && explicitTotal === null) ||
    INTERNAL_LABEL_RE.test(title);

  return {
    title,
    quantity,
    unit: String(rec.unit ?? 'stk'),
    unitPriceIncVatDkk,
    lineTotalIncVatDkk,
    internal,
  };
}

function normalizeLines(rawItems: unknown[] | undefined, vatMultiplier: number): NormalizedLine[] {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .map((item) => normalizeOne(item, vatMultiplier))
    .filter((item): item is NormalizedLine => item !== null);
}

function sumOre(lines: NormalizedLine[]): number {
  return lines.reduce((acc, line) => acc + Math.round(line.lineTotalIncVatDkk * 100), 0);
}

/**
 * Verifies the stated total equals base ex-VAT × (1 + VAT) and, when line items
 * are present, that they add up to the same total.
 */
export function reconcileQuoteAmounts(input: {
  baseExVatDkk: number;
  vatRate: number;
  totalIncVatDkk: number;
  lineItems?: unknown[];
}): QuoteAmountReconciliation {
  const issues: Array<{ code: string; message: string }> = [];
  const expectedTotalIncVatDkk = round2(input.baseExVatDkk * (1 + input.vatRate));
  const statedTotalIncVatDkk = round2(input.totalIncVatDkk);

  if (Math.abs(Math.round(expectedTotalIncVatDkk * 100) - Math.round(statedTotalIncVatDkk * 100)) > 1) {
    issues.push({
      code: 'TOTAL_BASE_VAT_MISMATCH',
      message: `Stated total ${statedTotalIncVatDkk} DKK does not equal base ${input.baseExVatDkk} DKK × (1 + ${input.vatRate} VAT) = ${expectedTotalIncVatDkk} DKK.`,
    });
  }

  const lines = normalizeLines(input.lineItems, 1 + input.vatRate);
  const lineItemsTotalIncVatDkk =
    lines.length > 0 ? round2(sumOre(lines) / 100) : null;
  if (
    lineItemsTotalIncVatDkk !== null &&
    Math.round(lineItemsTotalIncVatDkk * 100) !== Math.round(statedTotalIncVatDkk * 100)
  ) {
    issues.push({
      code: 'LINE_ITEMS_TOTAL_MISMATCH',
      message: `Line items add up to ${lineItemsTotalIncVatDkk} DKK incl. VAT, which does not match the stated total ${statedTotalIncVatDkk} DKK incl. VAT.`,
    });
  }

  return {
    ok: issues.length === 0,
    expectedTotalIncVatDkk,
    statedTotalIncVatDkk,
    lineItemsTotalIncVatDkk,
    issues,
  };
}

/**
 * Produces customer-facing line items that:
 * - drop internal COGS/margin/overhead/calibration rows,
 * - never expose internal cost labels, and
 * - reconcile exactly (in øre) to the customer-facing VAT-inclusive total.
 */
export function buildCustomerFacingLineItems(
  rawItems: unknown[] | undefined,
  totalIncVatDkk: number,
  vatRate = 0.25,
): FormalOfferLineItem[] {
  const totalOre = Math.round(totalIncVatDkk * 100);
  const lines = normalizeLines(rawItems, 1 + vatRate);
  const external = lines.filter((line) => !line.internal && line.title);

  const result: FormalOfferLineItem[] = external.map((line) => ({
    title: line.title,
    quantity: line.quantity,
    unit: line.unit,
    unitPriceIncVatDkk: round2(line.unitPriceIncVatDkk),
    lineTotalIncVatDkk: round2(line.lineTotalIncVatDkk),
  }));

  let sum = sumOre(external);

  if (result.length === 0) {
    return [
      {
        title: 'Samlet opgave',
        quantity: 1,
        unit: 'entreprise',
        unitPriceIncVatDkk: round2(totalIncVatDkk),
        lineTotalIncVatDkk: round2(totalIncVatDkk),
      },
    ];
  }

  if (sum !== totalOre) {
    const diffOre = totalOre - sum;
    result.push({
      title: diffOre > 0 ? 'Øvrige ydelser' : 'Rabat og regulering',
      quantity: 1,
      unit: diffOre > 0 ? 'ydelse' : 'regulering',
      unitPriceIncVatDkk: round2(diffOre / 100),
      lineTotalIncVatDkk: round2(diffOre / 100),
    });
    sum += diffOre;
  }

  return result;
}

/**
 * True when any line carries a learned/personalized pricing adjustment. Used to
 * make the § 8 personalized-pricing disclosure check meaningful instead of
 * comparing a boolean with itself.
 */
export function detectPersonalizedPricingUsed(rawItems: unknown[] | undefined): boolean {
  if (!Array.isArray(rawItems)) return false;
  return rawItems.some((raw) => {
    if (!raw || typeof raw !== 'object') return false;
    const rec = raw as Record<string, unknown>;
    const haystack = [rec.code, rec.source, rec.kind, rec.label, rec.title]
      .filter((value): value is string => typeof value === 'string')
      .join(' ')
      .toLowerCase();
    return /learned_pricing_calibration|quote_pricing_lessons|pricing_lesson|personalized|kalibrering|læring|laering/.test(
      haystack,
    );
  });
}
