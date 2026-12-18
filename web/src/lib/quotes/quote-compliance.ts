import { moneyDkk } from './money';
import { createHash } from 'node:crypto';
import {
  getPublicMaterialRecommendations,
  type PublicMaterialRecommendation,
} from '@/lib/quotes/material-recommendations';

export const DANISH_VAT_RATE = 0.25 as const;
export const OVERRUN_ALERT_THRESHOLD_PCT = 0.15 as const;
export const WITHDRAWAL_PERIOD_DAYS = 14 as const;
/**
 * @deprecated Approximate day count kept for backward compatibility. The
 * statutory extension in forbrugeraftaleloven § 19, stk. 4 is 12 calendar
 * months + 14 days; use `addCalendarMonthsUtc` instead of this constant.
 */
export const EXTENDED_WITHDRAWAL_DAYS_IF_UNDISCLOSED = 12 * 30 + 14; // Up to 12 months + 14 days (forbrugeraftaleloven § 19, stk. 4)

/**
 * Adds whole calendar months in UTC, clamping to the last day of the target
 * month (e.g. 31 Jan + 1 month = 28/29 Feb). Used for the § 19, stk. 4
 * extended withdrawal period, which is 12 calendar months + 14 days.
 */
export function addCalendarMonthsUtc(epochMs: number, months: number): number {
  const date = new Date(epochMs);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const daysInTargetMonth = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(day, daysInTargetMonth));
  return date.getTime();
}

export const FORMAL_OFFER_ACCEPT_CTA_LABEL = 'Godkend tilbud med betalingspligt' as const;
export const FORBIDDEN_CLOSED_COMPLAINT_BOARD = 'Håndværkets Ankenævn' as const;

export const SKABELON_A_HEADING_DA =
  'UFORPLIGTENDE AI-PRISINDIKATION — IKKE ET BINDENDE TILBUD ELLER PRISOVERSLAG' as const;
export const SKABELON_A_HEADING_EN =
  'NON-BINDING AI PRICE INDICATION — NOT A BINDING OFFER OR ESTIMATE' as const;

export const AI_DISCLOSURE_CHAT_DA =
  'Du skriver med en automatisk AI-assistent.' as const;
export const AI_DISCLOSURE_CHAT_EN =
  'You are chatting with an automated AI assistant.' as const;

export const AI_DISCLOSURE_VOICE_DA =
  'Du taler nu med en automatisk AI-assistent.' as const;
export const AI_DISCLOSURE_VOICE_EN =
  'You are speaking now with an automated AI assistant.' as const;

export type ComplianceLanguage = 'da' | 'en';
export type TradeCategory = 'construction' | 'technical_installation';
export type QuoteKind = 'ai_indication' | 'reviewed_estimate' | 'formal_offer';
export type FormalOfferStatus =
  | 'draft'
  | 'published'
  | 'accepted'
  | 'withdrawn'
  | 'superseded'
  | 'expired';

export interface TemplateAIndicationInput {
  minIncVatDkk: number;
  maxIncVatDkk: number;
  language?: ComplianceLanguage;
  basis?: string;
  extraExclusions?: string[];
}

export interface TemplateAIndicationResult {
  heading: string;
  priceRangeFormatted: string;
  fullText: string;
  shortDisclaimer: string;
  summaryLine: string;
  legalBasis: 'aftaleloven_§_9_stk_2_3_fraveget';
  nonBinding: true;
  acceptanceAllowed: false;
  silenceCreatesContract: false;
  section9Waived: true;
  contractorReviewRequired: true;
  vatRate: 0.25;
  vatIncluded: true;
}

export interface CustomerAcceptanceIntentOutcome {
  contractCreated: false;
  transitionAllowed: false;
  status: 'non_binding_indication_only';
  responseDa: string;
  responseEn: string;
}

export interface OverrunAlertEvaluation {
  triggered: boolean;
  baselineIncVatDkk: number;
  revisedIncVatDkk: number;
  overrunDkk: number;
  /**
   * Ratio in the range 0..n where 0.15 means +15 %. This is the single unit for
   * this field in the compliance library (the `quote_overrun_alerts.overrun_pct`
   * database column stores the same figure as a percentage, 15, for historical
   * reasons; the API keeps that legacy percent field for compatibility).
   */
  overrunPct: number;
  overrunPctUnit: 'ratio';
  thresholdPct: number;
  reviewedQuoteId: string | null;
  reviewedVersion: number;
  idempotencyKey: string;
  versionAlertKey: string;
  legalBasis: 'AB-Forbruger § 24, stk. 2';
  warningMessageDa: string | null;
  warningMessageEn: string | null;
}

export interface ComplaintBodyInfo {
  name: string;
  url: string;
  feeDkk: number;
  scopeSummaryDa: string;
  scopeSummaryEn: string;
}

export interface FormalOfferLineItem {
  title: string;
  quantity: number;
  unit: string;
  unitPriceIncVatDkk: number;
  lineTotalIncVatDkk: number;
}

export interface FormalOfferRecord {
  id: string;
  tenantId: string;
  contactId: string;
  versionNumber: number;
  quoteKind: QuoteKind;
  status: FormalOfferStatus;
  tradeCategory: TradeCategory;
  title: string;
  scopeSummary: string;
  contractorName: string;
  cvrNumber: string;
  contractorAddress: string;
  contractorEmail: string;
  contractorPhone: string;
  paymentTerms: string;
  personalizedPricingUsed: boolean;
  personalizedPricingDisclosed: boolean;
  totalIncVatDkk: number;
  vatRate: number;
  lineItems: FormalOfferLineItem[];
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  expiresAt: string | null;
  isUrgentRepairException?: boolean;
}

export interface FormalOfferAcceptanceAttempt {
  tenantId: string;
  versionNumber: number;
  expectedTotalIncVatDkk: number;
  ctaLabel: string;
  earlyStartRequested: boolean;
  earlyStartAcknowledged: boolean;
  acceptedAtIso?: string;
}

export interface ValidationIssue {
  code: string;
  message: string;
}

export interface FormalOfferValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

export interface WithdrawalEvaluationInput {
  acceptedAtIso: string;
  durableConfirmationDeliveredAtIso?: string | null;
  withdrawnAtIso?: string | null;
  completedAtIso?: string | null;
  earlyStartRequested: boolean;
  earlyStartAcknowledged: boolean;
  completedWorkRatio?: number;
  totalIncVatDkk: number;
  isUrgentRepairException?: boolean;
}

export interface WithdrawalEvaluationResult {
  withdrawalWindowApplies: boolean;
  standardDeadlineIso: string;
  effectiveDeadlineIso: string;
  extendedDueToMissingDurableNotice: boolean;
  timelyWithdrawal: boolean;
  withdrawalLostOnCompletion: boolean;
  completionBlockedByWithdrawal: boolean;
  effectiveStatus: 'active' | 'withdrawn' | 'lost_on_completion' | 'exempt_urgent_repair';
  proportionatePaymentIncVatDkk: number;
  legalBasis: string;
}

export interface FormalOfferConfirmationInput {
  offer: FormalOfferRecord;
  acceptedAtIso: string;
  ctaLabel: string;
  earlyStartRequested: boolean;
  earlyStartAcknowledged: boolean;
  durableDeliveredAtIso?: string;
  deferReceiptDeadline?: boolean;
}

export interface FormalOfferConfirmationSnapshot {
  schemaVersion: 'zenith-offer-confirmation-v1';
  quoteId: string;
  tenantId: string;
  contactId: string;
  versionNumber: number;
  acceptedAtIso: string;
  durableDeliveredAtIso: string | null;
  acceptedCtaLabel: typeof FORMAL_OFFER_ACCEPT_CTA_LABEL;
  tradeCategory: TradeCategory;
  title: string;
  scopeSummary: string;
  trader: {
    name: string;
    cvrNumber: string;
    address: string;
    email: string;
    phone: string;
  };
  pricing: {
    currency: 'DKK';
    vatRate: 0.25;
    vatIncluded: true;
    totalIncVatDkk: number;
    lineItems: ReadonlyArray<FormalOfferLineItem>;
    paymentTerms: string;
    personalizedPricingDisclosed: boolean;
    personalizedPricingNoticeDa: string | null;
  };
  withdrawal: {
    periodDays: number;
    deadlineIso: string | null;
    earlyStartRequested: boolean;
    earlyStartAcknowledged: boolean;
    proportionatePaymentApplies: boolean;
    noticeDa: string;
    modelFormDa: string;
  };
  complaintBodies: ReadonlyArray<ComplaintBodyInfo>;
}

export interface FormalOfferConfirmationArtifact {
  snapshot: FormalOfferConfirmationSnapshot;
  canonicalJson: string;
  sha256: string;
  html: string;
  pdfBytes: Buffer;
}

export interface PublicEstimatePayload {
  service: string;
  squareMeters: number | null;
  minimum: number;
  maximum: number;
  midpoint: number;
  minimumIncVatDkk: number;
  maximumIncVatDkk: number;
  midpointIncVatDkk: number;
  vatRate: 0.25;
  vatIncluded: true;
  isNonBinding: true;
  acceptanceAllowed: false;
  silenceCreatesContract: false;
  estimatedHoursMin?: number;
  estimatedHoursMax?: number;
  calendarDaysMin?: number;
  calendarDaysMax?: number;
  contingencyMinDkk?: number;
  contingencyMaxDkk?: number;
  inclusionsDa?: string;
  exclusionsDa?: string;
  materialRecommendations?: PublicMaterialRecommendation[];
  templateA: TemplateAIndicationResult;
  disclaimer: string;
}

const INTERNAL_LEDGER_KEYS = new Set([
  'rawMinDkk',
  'rawMaxDkk',
  'unitEconomics',
  'costsExVatDkk',
  'totalCogs',
  'total_cogs_dkk',
  'total_cogs_ex_vat_dkk',
  'targetGrossMargin',
  'target_gross_margin',
  'target_gross_margin_override',
  'projectedGrossProfitDkk',
  'projected_gross_profit_dkk',
  'sellPriceExVatMidDkk',
  'sellPriceExVatMinDkk',
  'sellPriceExVatMaxDkk',
  'quoted_ex_vat_min_dkk',
  'quoted_ex_vat_max_dkk',
  'base_ex_vat_dkk',
  'lineItems',
  'line_items_json',
  'cost_materials_dkk',
  'cost_labor_dkk',
  'cost_fleet_dkk',
  'cost_subcontractor_dkk',
  'unitCostExVatDkk',
  'lineCostExVatDkk',
  'markupPct',
  'wasteFactorPct',
  'overhead',
]);

/**
 * Applies Danish 25% VAT strictly once. Never double-applies VAT if the
 * input already includes VAT.
 */
export function applyDanishVatOnce(
  amountDkk: number,
  alreadyIncludesVat: boolean,
): number {
  if (!Number.isFinite(amountDkk) || amountDkk < 0) {
    throw new Error('DKK amount must be a finite non-negative number.');
  }
  if (typeof alreadyIncludesVat !== 'boolean') throw new Error('VAT basis is required.');
  return moneyDkk(amountDkk, alreadyIncludesVat ? 0 : DANISH_VAT_RATE);
}

export function formatDanishNumber(amount: number): string {
  return amount.toLocaleString('da-DK', { maximumFractionDigits: 2 });
}

export function formatDkkIncVat(
  amountIncVatDkk: number,
  language: ComplianceLanguage = 'da',
): string {
  const formatted = formatDanishNumber(amountIncVatDkk);
  return language === 'da'
    ? `${formatted} kr. inkl. 25 % moms`
    : `DKK ${formatted} incl. 25% VAT`;
}

/**
 * Builds the mandatory Skabelon A non-binding AI price indication wording
 * with explicit waiver of aftalelovens § 9, 2.–3. pkt. (VAL-QUOTE-001).
 */
export function buildTemplateAIndication(
  input: TemplateAIndicationInput,
): TemplateAIndicationResult {
  const language: ComplianceLanguage = input.language ?? 'da';
  const minDkk = Math.round(input.minIncVatDkk);
  const maxDkk = Math.round(input.maxIncVatDkk);
  if (!Number.isFinite(minDkk) || !Number.isFinite(maxDkk) || minDkk < 0 || maxDkk < minDkk) {
    throw new Error('Invalid VAT-inclusive DKK range for Template A indication.');
  }

  const extraExcl = (input.extraExclusions ?? [])
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');

  if (language === 'da') {
    const priceRangeFormatted = `${formatDanishNumber(minDkk)}–${formatDanishNumber(maxDkk)} kr. inkl. 25 % moms`;
    const basisNote = input.basis?.trim()
      ? ` Opgavegrundlag: ${input.basis.trim()}.`
      : '';
    const fullText = [
      SKABELON_A_HEADING_DA,
      `Det anførte prisspænd på ${priceRangeFormatted} er en foreløbig, automatisk genereret prisindikation udarbejdet ved hjælp af kunstig intelligens (AI) udelukkende ud fra dit indsendte materiale (video, fotos og/eller opgavebeskrivelse).${basisNote}`,
      'Ingen aftalebinding (fravigelse af aftalelovens § 9): Denne prisindikation er afgivet uden forbindtlighed og udgør hverken et bindende fast tilbud, en maksimumpris eller et fagmæssigt prisoverslag. Henvendelsen er alene en uforpligtende vejledning. Din tilkendegivelse af interesse eller ønske om at bestille opgaven til den indikerede pris medfører ikke, at der er indgået en aftale — heller ikke selvom håndværkeren ikke straks besvarer henvendelsen (passivitetsreglen i aftalelovens § 9, 2. og 3. pkt., er udtrykkeligt fraveget). En bindende aftale opstår først, når håndværkeren efter faglig gennemgang og eventuel fysisk besigtigelse har fremsendt et endeligt, skriftligt tilbud eller prisoverslag, som du skriftligt har accepteret.',
      `Forudsætninger og forhold uden for skønnet: Prisindikationen tager ikke højde for skjulte konstruktioner, fugt, råd, skævheder, ulovlige eller skjulte el-/VVS-installationer, statiske forhold, asbest eller andre miljøfarlige stoffer, særlige adgangsforhold, stillads eller myndighedsgodkendelser. Den endelige pris kan derfor afvige væsentligt — både opad og nedad — fra dette skøn.${extraExcl ? ` ${extraExcl}` : ''}`,
      'Moms: Alle oplyste beløb til private forbrugere er inklusive 25 % moms.',
    ].join('\n\n');

    const shortDisclaimer =
      `${SKABELON_A_HEADING_DA}: Foreløbig AI-prisindikation (${priceRangeFormatted}). ` +
      'Ingen aftalebinding — passivitetsreglen i aftalelovens § 9, 2. og 3. pkt., er udtrykkeligt fraveget; ' +
      'din accept eller bestilling via svar skaber ingen aftale, og en bindende aftale kræver, at håndværkeren efter faglig gennemgang fremsender et særskilt skriftligt tilbud eller prisoverslag.';

    const summaryLine = `${SKABELON_A_HEADING_DA}: ${priceRangeFormatted}`;

    return {
      heading: SKABELON_A_HEADING_DA,
      priceRangeFormatted,
      fullText,
      shortDisclaimer,
      summaryLine,
      legalBasis: 'aftaleloven_§_9_stk_2_3_fraveget',
      nonBinding: true,
      acceptanceAllowed: false,
      silenceCreatesContract: false,
      section9Waived: true,
      contractorReviewRequired: true,
      vatRate: 0.25,
      vatIncluded: true,
    };
  }

  const priceRangeFormatted = `DKK ${formatDanishNumber(minDkk)}–${formatDanishNumber(maxDkk)} incl. 25% VAT`;
  const basisNote = input.basis?.trim()
    ? ` Stated basis: ${input.basis.trim()}.`
    : '';
  const fullText = [
    SKABELON_A_HEADING_EN,
    `The stated range of ${priceRangeFormatted} is a preliminary, automatically generated AI price indication prepared solely from the material you submitted (video, photos, and/or job description).${basisNote}`,
    'No contract formation (explicit waiver of Danish Contract Act / aftalelovens § 9, sentences 2–3): This price indication is issued strictly without obligation and is neither a binding fixed offer, a maximum price, nor a contractor-reviewed professional estimate (prisoverslag). Expressing interest or replying to order the job at the indicated price does not form any agreement — even if the contractor does not respond immediately (the silence/passivity rule in aftalelovens § 9, 2. og 3. pkt., is expressly waived). A binding contract only arises after explicit human contractor review and formal written offer/acceptance.',
    `Assumptions and exclusions: This indication does not account for hidden structures, moisture, rot, misalignment, illegal or concealed electrical/plumbing installations, structural load conditions, asbestos or hazardous materials, special access, scaffolding, or municipal permits. The final price may vary materially up or down.${extraExcl ? ` ${extraExcl}` : ''}`,
    'VAT: All amounts stated to private consumers include 25% Danish VAT (moms).',
  ].join('\n\n');

  const shortDisclaimer =
    `${SKABELON_A_HEADING_EN}: Preliminary AI price indication (${priceRangeFormatted}). ` +
    'Non-binding — aftalelovens § 9, sentences 2–3 is expressly waived; customer acceptance replies or contractor silence create no contract, and explicit contractor review is required.';

  return {
    heading: SKABELON_A_HEADING_EN,
    priceRangeFormatted,
    fullText,
    shortDisclaimer,
    summaryLine: `${SKABELON_A_HEADING_EN}: ${priceRangeFormatted}`,
    legalBasis: 'aftaleloven_§_9_stk_2_3_fraveget',
    nonBinding: true,
    acceptanceAllowed: false,
    silenceCreatesContract: false,
    section9Waived: true,
    contractorReviewRequired: true,
    vatRate: 0.25,
    vatIncluded: true,
  };
}

/**
 * Validates that a text surface representing an automated AI price indication
 * contains Skabelon A wording and the § 9 sentences 2–3 waiver.
 */
export function assertTemplateACompliant(
  text: string,
  language: ComplianceLanguage = 'da',
): boolean {
  const normalized = text.toLowerCase();
  const hasWaiver =
    /aftalelovens?\s*§\s*9/.test(normalized) &&
    (/(?:2\.?\s*(?:og|&|-|–)?\s*3\.?\s*pkt|sentences?\s*2)/.test(normalized) ||
      /passivitetsregl/.test(normalized));
  const hasReviewReq =
    /(?:håndværkeren[\s\S]{0,120}(?:gennemgang|godkend|tilbud|prisoverslag)|(?:gennemgang|godkendt)[\s\S]{0,80}håndværkeren|contractor review)/i.test(
      text,
    );
  const hasVat = /25\s*%\s*(?:moms|vat)|inkl\.\s*25\s*%\s*moms|incl\.\s*25%\s*vat/i.test(text);

  if (language === 'da') {
    return (
      text.includes(SKABELON_A_HEADING_DA) &&
      hasWaiver &&
      hasReviewReq &&
      hasVat
    );
  }
  return (
    text.includes(SKABELON_A_HEADING_EN) &&
    hasWaiver &&
    hasReviewReq &&
    hasVat
  );
}

/**
 * Handles customer acceptance-intent messages replying to an AI indication:
 * enforces that neither reply nor contractor silence can form a contract.
 */
export function handleCustomerAcceptanceIntentOnIndication(
  contractorName?: string,
): CustomerAcceptanceIntentOutcome {
  const company = contractorName?.trim() || 'håndværkeren';
  return {
    contractCreated: false,
    transitionAllowed: false,
    status: 'non_binding_indication_only',
    responseDa:
      `Tak for din interesse. Bemærk venligst under ${SKABELON_A_HEADING_DA}, at denne AI-prisindikation alene er uforpligtende vejledning: din accept eller bestilling skaber ingen bindende aftale, og passivitetsreglen i aftalelovens § 9, 2. og 3. pkt., er udtrykkeligt fraveget. ${company} skal først gennemgå sagen fagligt og fremsende et særskilt, skriftligt tilbud eller prisoverslag, før en aftale kan indgås.`,
    responseEn:
      `Thank you for your interest. Under ${SKABELON_A_HEADING_EN}, this automated indication is non-binding guidance only: your reply to accept or order creates no contract, and aftalelovens § 9, sentences 2–3 (silence rule) is expressly waived. ${company} must explicitly review the scope and issue a formal written offer before any binding agreement can arise.`,
  };
}

/**
 * Strips any internal ex-VAT COGS, gross margin, or unit-economics ledger
 * keys before serializing an estimate payload to a public consumer surface.
 */
export function sanitizePublicEstimatePayload(input: {
  service: string;
  squareMeters: number | null;
  minimumIncVatDkk: number;
  maximumIncVatDkk: number;
  midpointIncVatDkk: number;
  estimatedHoursMin?: number;
  estimatedHoursMax?: number;
  calendarDaysMin?: number;
  calendarDaysMax?: number;
  contingencyMinIncVatDkk?: number;
  contingencyMaxIncVatDkk?: number;
  inclusionsDa?: string;
  exclusionsDa?: string;
  language?: ComplianceLanguage;
  basis?: string;
}): PublicEstimatePayload {
  const minIncVat = Math.round(input.minimumIncVatDkk);
  const maxIncVat = Math.round(input.maximumIncVatDkk);
  const midIncVat = Math.round(input.midpointIncVatDkk);

  const templateA = buildTemplateAIndication({
    minIncVatDkk: minIncVat,
    maxIncVatDkk: maxIncVat,
    language: input.language ?? 'da',
    basis: input.basis ?? input.service,
    extraExclusions: input.exclusionsDa ? [input.exclusionsDa] : undefined,
  });

  const payload: PublicEstimatePayload = {
    service: input.service,
    squareMeters: input.squareMeters,
    minimum: minIncVat,
    maximum: maxIncVat,
    midpoint: midIncVat,
    minimumIncVatDkk: minIncVat,
    maximumIncVatDkk: maxIncVat,
    midpointIncVatDkk: midIncVat,
    vatRate: 0.25,
    vatIncluded: true,
    isNonBinding: true,
    acceptanceAllowed: false,
    silenceCreatesContract: false,
    ...(typeof input.estimatedHoursMin === 'number' ? { estimatedHoursMin: input.estimatedHoursMin } : {}),
    ...(typeof input.estimatedHoursMax === 'number' ? { estimatedHoursMax: input.estimatedHoursMax } : {}),
    ...(typeof input.calendarDaysMin === 'number' ? { calendarDaysMin: input.calendarDaysMin } : {}),
    ...(typeof input.calendarDaysMax === 'number' ? { calendarDaysMax: input.calendarDaysMax } : {}),
    ...(typeof input.contingencyMinIncVatDkk === 'number'
      ? { contingencyMinDkk: Math.round(input.contingencyMinIncVatDkk) }
      : {}),
    ...(typeof input.contingencyMaxIncVatDkk === 'number'
      ? { contingencyMaxDkk: Math.round(input.contingencyMaxIncVatDkk) }
      : {}),
    ...(input.inclusionsDa ? { inclusionsDa: input.inclusionsDa } : {}),
    ...(input.exclusionsDa ? { exclusionsDa: input.exclusionsDa } : {}),
    materialRecommendations: getPublicMaterialRecommendations(`${input.service} ${input.basis ?? ''}`),
    templateA,
    disclaimer: templateA.fullText,
  };

  return stripInternalLedgerKeys(payload) as PublicEstimatePayload;
}

/**
 * Recursively verifies/strips any internal cost ledger keys from a public object.
 */
export function stripInternalLedgerKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripInternalLedgerKeys(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (INTERNAL_LEDGER_KEYS.has(key)) continue;
      result[key] = stripInternalLedgerKeys(val);
    }
    return result as T;
  }
  return value;
}

/**
 * Evaluates AB-Forbruger § 24, stk. 2 +15% overrun threshold strictly against
 * a contractor-reviewed estimate (NEVER an AI indication) on the same VAT-inclusive basis.
 */
export function evaluateEstimateOverrunAlert(
  reviewedEstimateIncVatDkk: number,
  revisedAmountIncVatDkk: number,
  options?: {
    quoteKind?: QuoteKind;
    reviewedQuoteId?: string | null;
    reviewedVersion?: number;
    baselineBasis?: 'inc_vat' | 'ex_vat';
    revisedBasis?: 'inc_vat' | 'ex_vat';
    thresholdPct?: number;
  },
): OverrunAlertEvaluation {
  if (options?.quoteKind === 'ai_indication') {
    throw new Error(
      'An AI price indication cannot be used as the baseline for an overrun alert; only a contractor-reviewed estimate may serve as baseline.',
    );
  }
  if (!Number.isFinite(reviewedEstimateIncVatDkk) || reviewedEstimateIncVatDkk <= 0) {
    throw new Error('Reviewed estimate baseline must be a finite positive DKK amount.');
  }
  if (!Number.isFinite(revisedAmountIncVatDkk) || revisedAmountIncVatDkk < 0) {
    throw new Error('Revised amount must be a finite non-negative DKK amount.');
  }

  const baselineIncVat = applyDanishVatOnce(reviewedEstimateIncVatDkk, options?.baselineBasis !== 'ex_vat');
  const revisedIncVat = applyDanishVatOnce(revisedAmountIncVatDkk, options?.revisedBasis !== 'ex_vat');
  if (!baselineIncVat) throw new Error('Baseline must be at least one øre.');

  const thresholdPct = options?.thresholdPct ?? OVERRUN_ALERT_THRESHOLD_PCT;
  if (!Number.isFinite(thresholdPct) || thresholdPct <= 0) {
    throw new Error('Overrun threshold percentage must be positive.');
  }

  // Use exact integer øre (cents) comparison for the statutory +15% threshold
  // so 15.00% exactly never triggers due to IEEE-754 rounding drift.
  const baselineOre = Math.round(baselineIncVat * 100);
  const revisedOre = Math.round(revisedIncVat * 100);
  const thresholdBps = Math.round((1 + thresholdPct) * 10_000); // 11500 for 0.15
  const triggered = BigInt(revisedOre) * 10_000n > BigInt(baselineOre) * BigInt(thresholdBps);

  const overrunDkk = Math.round((revisedIncVat - baselineIncVat) * 100) / 100;
  const overrunPct = Math.round(((revisedOre - baselineOre) / baselineOre) * 10_000) / 10_000;

  const reviewedQuoteId = options?.reviewedQuoteId ?? null;
  const reviewedVersion = options?.reviewedVersion ?? 1;
  const versionAlertKey = `overrun:${reviewedQuoteId ?? 'unassigned'}:v${reviewedVersion}`;
  const idempotencyKey = `${versionAlertKey}:${baselineOre}:${revisedOre}`;

  const pctDisplay = `${(overrunPct * 100).toFixed(1).replace('.', ',')} %`;

  return {
    triggered,
    baselineIncVatDkk: baselineIncVat,
    revisedIncVatDkk: revisedIncVat,
    overrunDkk,
    overrunPct,
    overrunPctUnit: 'ratio',
    thresholdPct,
    reviewedQuoteId,
    reviewedVersion,
    idempotencyKey,
    versionAlertKey,
    legalBasis: 'AB-Forbruger § 24, stk. 2',
    warningMessageDa: triggered
      ? `Varsel efter AB-Forbruger § 24, stk. 2: Den reviderede pris (${formatDkkIncVat(revisedIncVat, 'da')}) overstiger det godkendte prisoverslag v${reviewedVersion} (${formatDkkIncVat(baselineIncVat, 'da')}) med ${pctDisplay} (> 15 %). Indhent hurtigst muligt kundens skriftlige stillingtagen, inden arbejdet fortsættes eller færdiggøres.`
      : null,
    warningMessageEn: triggered
      ? `AB-Forbruger § 24(2) Overrun Warning: Revised amount (${formatDkkIncVat(revisedIncVat, 'en')}) exceeds reviewed estimate v${reviewedVersion} (${formatDkkIncVat(baselineIncVat, 'en')}) by ${(overrunPct * 100).toFixed(1)}% (> 15%). Obtain the consumer's written decision before continuing or finalizing work.`
      : null,
  };
}

/**
 * Returns the active Danish trade complaint boards (VAL-QUOTE-007).
 * Never returns Håndværkets Ankenævn (closed for new cases 31 Dec 2025).
 */
export function getTradeComplaintBodies(
  tradeCategory: TradeCategory,
): ComplaintBodyInfo[] {
  const generalFallback: ComplaintBodyInfo = {
    name: 'Mæglingsteamet for Forbrugerklager / Forbrugerklagenævnet (Nævnenes Hus)',
    url: 'https://naevneneshus.dk/',
    feeDkk: 400,
    scopeSummaryDa:
      'Behandler håndværkssager, der falder uden for de to brancheankenævns kompetence.',
    scopeSummaryEn:
      'Handles consumer craft disputes outside the jurisdiction of the two trade boards.',
  };

  if (tradeCategory === 'technical_installation') {
    return [
      {
        name: 'Ankenævnet for Tekniske Installationer',
        url: 'https://www.el-vvs-anke.dk/',
        feeDkk: 400,
        scopeSummaryDa:
          'Behandler klager over pris og kvalitet ved el-, VVS- og smedearbejde (klagegebyr 400 kr.; 3-års frist fra arbejdets udførelse).',
        scopeSummaryEn:
          'Handles price and quality complaints for electrical, plumbing (VVS), and metalwork.',
      },
      generalFallback,
    ];
  }

  return [
    {
      name: 'Byggeriets Ankenævn',
      url: 'https://www.byggerietsankenaevn.dk/',
      feeDkk: 400,
      scopeSummaryDa:
        'Behandler klager over pris og kvalitet ved bl.a. maler-, murer-, tømrer-, snedker-, køkken-, gulv- og jordarbejde samt vinduer/yderdøre (klagegebyr 400 kr.; dækker ikke nybyggeri over 1 mio. kr. inkl. moms).',
      scopeSummaryEn:
        'Handles price and quality complaints for construction, carpentry, masonry, painting, kitchen, flooring, and related trades.',
    },
    generalFallback,
  ];
}

export function inferTradeCategory(serviceOrTrade: string): TradeCategory {
  const normalized = serviceOrTrade.toLowerCase();
  if (
    /\b(el|elektriker|vvs|smed|varme|varmepumpe|fjernvarme|blikkenslager|technical_installation|electrical|plumbing)\b/.test(
      normalized,
    )
  ) {
    return 'technical_installation';
  }
  return 'construction';
}

export function assertValidComplaintBodiesText(
  text: string,
  expectedTradeCategory?: TradeCategory,
): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  if (text.toLowerCase().includes('håndværkets ankenævn')) {
    issues.push(
      `Forbidden closed complaint board "${FORBIDDEN_CLOSED_COMPLAINT_BOARD}" appears in consumer material.`,
    );
  }
  if (expectedTradeCategory === 'construction' && !text.includes('Byggeriets Ankenævn')) {
    issues.push('Expected "Byggeriets Ankenævn" for construction trade material.');
  }
  if (
    expectedTradeCategory === 'technical_installation' &&
    !text.includes('Ankenævnet for Tekniske Installationer')
  ) {
    issues.push(
      'Expected "Ankenævnet for Tekniske Installationer" for technical installation material.',
    );
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Validates Forbrugeraftaleloven § 8 + § 12 prerequisites before publishing
 * a contractor-reviewed formal offer.
 */
export function validateFormalOfferPublishable(
  offer: FormalOfferRecord,
): FormalOfferValidationResult {
  const issues: ValidationIssue[] = [];

  if (offer.quoteKind !== 'formal_offer') {
    issues.push({
      code: 'NOT_FORMAL_OFFER',
      message: 'Only a formal_offer can be published for binding consumer acceptance.',
    });
  }
  if (!offer.reviewedByUserId || !offer.reviewedAt) {
    issues.push({
      code: 'MISSING_HUMAN_REVIEW',
      message: 'Authenticated contractor review (reviewer + timestamp) is required before publishing.',
    });
  }
  if (!offer.contractorName.trim()) {
    issues.push({ code: 'MISSING_CONTRACTOR_NAME', message: 'Contractor legal name is required (§ 8).' });
  }
  if (!/^\d{8}$/.test(offer.cvrNumber.replace(/\s+/g, ''))) {
    issues.push({ code: 'INVALID_CVR', message: 'Valid 8-digit Danish CVR number is required (§ 8).' });
  }
  if (!offer.contractorAddress.trim()) {
    issues.push({ code: 'MISSING_ADDRESS', message: 'Trader physical address is required (§ 8).' });
  }
  if (!offer.contractorEmail.trim() || !offer.contractorPhone.trim()) {
    issues.push({
      code: 'MISSING_CONTACT_DETAILS',
      message: 'Both trader e-mail and telephone number are required (§ 8; a form alone is insufficient).',
    });
  }
  if (!offer.scopeSummary.trim()) {
    issues.push({ code: 'MISSING_SCOPE', message: 'Main characteristics / job scope description is required (§ 8).' });
  }
  if (!Number.isFinite(offer.totalIncVatDkk) || offer.totalIncVatDkk <= 0) {
    issues.push({ code: 'INVALID_TOTAL', message: 'Total price including 25% VAT must be positive (§ 8).' });
  }
  if (Math.abs(offer.vatRate - DANISH_VAT_RATE) > 1e-6) {
    issues.push({ code: 'INVALID_VAT_RATE', message: 'Consumer offer VAT rate must be 25% (0.25).' });
  }
  if (!offer.paymentTerms.trim()) {
    issues.push({ code: 'MISSING_PAYMENT_TERMS', message: 'Payment terms must be disclosed adjacent to acceptance (§ 8).' });
  }
  if (offer.personalizedPricingUsed && !offer.personalizedPricingDisclosed) {
    issues.push({
      code: 'MISSING_PERSONALIZED_PRICING_DISCLOSURE',
      message: 'Personalized automated pricing must be explicitly disclosed before acceptance (§ 8).',
    });
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Validates explicit binding acceptance of a current published formal offer
 * (VAL-QUOTE-004 & VAL-QUOTE-006). Rejects drafts, AI indications, expired or
 * foreign offers, stale version/amount replays, ambiguous CTA labels, and
 * unacknowledged early-start requests.
 */
export function validateFormalOfferAcceptance(
  offer: FormalOfferRecord,
  attempt: FormalOfferAcceptanceAttempt,
): FormalOfferValidationResult {
  const issues: ValidationIssue[] = [];

  if (attempt.tenantId !== offer.tenantId) {
    issues.push({
      code: 'TENANT_MISMATCH',
      message: 'Cross-tenant acceptance rejected.',
    });
  }
  if (offer.quoteKind !== 'formal_offer') {
    issues.push({
      code: 'CANNOT_ACCEPT_NON_FORMAL_QUOTE',
      message: 'AI indications and unreviewed estimates cannot be accepted into a binding contract.',
    });
  }
  if (offer.status !== 'published') {
    issues.push({
      code: 'OFFER_NOT_PUBLISHED',
      message: `Offer status "${offer.status}" cannot be accepted; only a current published offer can be accepted.`,
    });
  }

  const nowMs = attempt.acceptedAtIso ? Date.parse(attempt.acceptedAtIso) : Date.now();
  if (offer.expiresAt && Number.isFinite(Date.parse(offer.expiresAt)) && Date.parse(offer.expiresAt) < nowMs) {
    issues.push({
      code: 'OFFER_EXPIRED',
      message: 'Offer validity deadline (aftalelovens § 2) has expired.',
    });
  }

  if (attempt.versionNumber !== offer.versionNumber) {
    issues.push({
      code: 'STALE_VERSION_REPLAY',
      message: `Attempted version ${attempt.versionNumber} does not match current published version ${offer.versionNumber}.`,
    });
  }
  if (Math.round(attempt.expectedTotalIncVatDkk * 100) !== Math.round(offer.totalIncVatDkk * 100)) {
    issues.push({
      code: 'STALE_AMOUNT_MISMATCH',
      message: 'Attempted acceptance total does not match the current published VAT-inclusive total.',
    });
  }
  if (attempt.ctaLabel !== FORMAL_OFFER_ACCEPT_CTA_LABEL) {
    issues.push({
      code: 'AMBIGUOUS_CTA_LABEL',
      message: `Acceptance button label must be exact "${FORMAL_OFFER_ACCEPT_CTA_LABEL}" (forbrugeraftalelovens § 12).`,
    });
  }

  const publishCheck = validateFormalOfferPublishable(offer);
  issues.push(...publishCheck.issues);

  if (!attempt.earlyStartRequested && attempt.earlyStartAcknowledged) {
    issues.push({
      code: 'EARLY_START_ACKNOWLEDGED_WITHOUT_REQUEST',
      message: 'Early-start waiver acknowledgment cannot be recorded when early start was not requested.',
    });
  }
  if (attempt.earlyStartRequested && !attempt.earlyStartAcknowledged) {
    issues.push({
      code: 'MISSING_EARLY_START_ACKNOWLEDGMENT',
      message:
        'Requesting work to start within 14 days requires explicit acknowledgment of proportionate payment and loss of withdrawal upon full completion (forbrugeraftalelovens § 18, stk. 2, nr. 2 & § 25).',
    });
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Evaluates 14-day distance-service withdrawal timing, extension on missing
 * durable notice, proportionate payment on early start, and ensures a timely
 * withdrawal can NEVER be overridden by subsequent completion (VAL-QUOTE-006).
 */
export function evaluateWithdrawalEligibility(
  input: WithdrawalEvaluationInput,
): WithdrawalEvaluationResult {
  const acceptedMs = Date.parse(input.acceptedAtIso);
  if (!Number.isFinite(acceptedMs)) {
    throw new Error('Invalid acceptedAtIso timestamp.');
  }

  if (input.isUrgentRepairException) {
    return {
      withdrawalWindowApplies: false,
      standardDeadlineIso: new Date(acceptedMs + WITHDRAWAL_PERIOD_DAYS * 86_400_000).toISOString(),
      effectiveDeadlineIso: input.acceptedAtIso,
      extendedDueToMissingDurableNotice: false,
      timelyWithdrawal: false,
      withdrawalLostOnCompletion: false,
      completionBlockedByWithdrawal: false,
      effectiveStatus: 'exempt_urgent_repair',
      proportionatePaymentIncVatDkk: 0,
      legalBasis: 'Forbrugeraftaleloven § 18, stk. 2, nr. 8',
    };
  }

  const standardDeadlineMs = acceptedMs + WITHDRAWAL_PERIOD_DAYS * 86_400_000;
  const durableDelivered = Boolean(
    input.durableConfirmationDeliveredAtIso &&
      Number.isFinite(Date.parse(input.durableConfirmationDeliveredAtIso)),
  );
  const deliveredMs = durableDelivered ? Date.parse(input.durableConfirmationDeliveredAtIso!) : acceptedMs;
  const extendedDueToMissingDurableNotice = !durableDelivered;
  const effectiveDeadlineMs = extendedDueToMissingDurableNotice
    ? addCalendarMonthsUtc(acceptedMs, 12) + WITHDRAWAL_PERIOD_DAYS * 86_400_000
    : Math.max(standardDeadlineMs, deliveredMs + WITHDRAWAL_PERIOD_DAYS * 86_400_000);

  const withdrawnMs =
    input.withdrawnAtIso && Number.isFinite(Date.parse(input.withdrawnAtIso))
      ? Date.parse(input.withdrawnAtIso)
      : null;
  const completedMs =
    input.completedAtIso && Number.isFinite(Date.parse(input.completedAtIso))
      ? Date.parse(input.completedAtIso)
      : null;

  const validWaiverConsent = Boolean(input.earlyStartRequested && input.earlyStartAcknowledged);
  const completedBeforeWithdrawal =
    completedMs !== null && (withdrawnMs === null || completedMs <= withdrawnMs);

  // Full completion ONLY extinguishes withdrawal when BOTH:
  // 1) prior express early-start request + acknowledgment were given, AND
  // 2) durable notice was delivered, AND
  // 3) completion occurred BEFORE any timely withdrawal notice.
  const withdrawalLostOnCompletion = Boolean(
    validWaiverConsent && !extendedDueToMissingDurableNotice && completedBeforeWithdrawal && completedMs !== null && deliveredMs <= completedMs,
  );

  const timelyWithdrawal = Boolean(
    withdrawnMs !== null &&
      withdrawnMs >= acceptedMs &&
      withdrawnMs <= effectiveDeadlineMs &&
      !withdrawalLostOnCompletion,
  );

  const completionBlockedByWithdrawal = Boolean(
    timelyWithdrawal && completedMs !== null && completedMs >= withdrawnMs!,
  );

  const ratio = Math.max(0, Math.min(1, input.completedWorkRatio ?? 0));
  const proportionatePaymentIncVatDkk =
    timelyWithdrawal && validWaiverConsent && !extendedDueToMissingDurableNotice && ratio > 0
      ? Math.round(input.totalIncVatDkk * ratio)
      : 0;

  let effectiveStatus: WithdrawalEvaluationResult['effectiveStatus'] = 'active';
  if (timelyWithdrawal) {
    effectiveStatus = 'withdrawn';
  } else if (withdrawalLostOnCompletion) {
    effectiveStatus = 'lost_on_completion';
  }

  return {
    withdrawalWindowApplies: true,
    standardDeadlineIso: new Date(standardDeadlineMs).toISOString(),
    effectiveDeadlineIso: new Date(effectiveDeadlineMs).toISOString(),
    extendedDueToMissingDurableNotice,
    timelyWithdrawal,
    withdrawalLostOnCompletion,
    completionBlockedByWithdrawal,
    effectiveStatus,
    proportionatePaymentIncVatDkk,
    legalBasis: extendedDueToMissingDurableNotice
      ? 'Forbrugeraftaleloven § 19, stk. 4'
      : 'Forbrugeraftaleloven §§ 18–19 og § 25',
  };
}

export function buildWithdrawalNoticeAndModelFormDa(params: {
  contractorName: string;
  cvrNumber: string;
  contractorAddress: string;
  contractorEmail: string;
  contractorPhone: string;
  title: string;
  /** Null until the offer has actually been accepted. */
  acceptedAtIso: string | null;
  /** Null until the offer has actually been accepted. */
  deadlineIso: string | null;
  earlyStartRequested: boolean;
  earlyStartAcknowledged: boolean;
}): { noticeDa: string; modelFormDa: string } {
  const earlyStartLine =
    params.earlyStartRequested && params.earlyStartAcknowledged
      ? 'Du har ved bestillingen aktivt anmodet om, at arbejdet påbegyndes inden for 14-dages fortrydelsesfristen, og anerkendt, at fortrydelsesretten bortfalder ved fuld udførelse (§ 18, stk. 2, nr. 2), samt at du ved delvis fortrydelse skal betale et rimeligt beløb svarende til det allerede udførte arbejde (§ 25).'
      : 'Du har ikke anmodet om straks-opstart inden for fortrydelsesfristen. Arbejdet påbegyndes først efter 14-dages fristens udløb, medmindre du senere udtrykkeligt anmoder herom. Såfremt du efter forudgående udtrykkelig anmodning fortryder efter påbegyndelse, skal du betale et forholdsmæssigt beløb for allerede udført arbejde (§ 25).';

  // Never invent an agreement date: before acceptance there is no aftaleindgåelse,
  // so the notice describes the period instead of printing a false deadline.
  const deadlineSentence =
    params.acceptedAtIso && params.deadlineIso
      ? `Aftalen blev indgået den ${params.acceptedAtIso.slice(0, 10)}. Den beregnede frist for at fortryde aftalen uden begrundelse er ${params.deadlineIso.slice(0, 10)}.`
      : 'Som forbruger har du ret til at træde tilbage fra denne aftale uden begrundelse inden for 14 dage regnet fra den dag, du godkender tilbuddet. Fristen begynder først at løbe ved din godkendelse, og en eventuel udvidet frist efter § 19, stk. 4, er 12 måneder og 14 dage.';

  const noticeDa = [
    `14 dages fortrydelsesret (forbrugeraftalelovens §§ 18–19): ${deadlineSentence}`,
    `Sådan fortryder du: Giv ${params.contractorName} (CVR ${params.cvrNumber}, ${params.contractorAddress}, e-mail ${params.contractorEmail}, tlf. ${params.contractorPhone}) en utvetydig skriftlig meddelelse herom inden fristens udløb. Du kan anvende nedenstående standardfortrydelsesformular.`,
    earlyStartLine,
  ].join(' ');

  const modelFormDa = [
    'STANDARDFORTRYDELSESFORMULAR (Forbrugeraftaleloven bilag 3)',
    `Til: ${params.contractorName}, CVR ${params.cvrNumber}, ${params.contractorAddress}, ${params.contractorEmail}`,
    `Jeg meddeler herved, at jeg ønsker at gøre fortrydelsesretten gældende i forbindelse med min aftale om levering af følgende tjenesteydelse: ${params.title}`,
    `Bestilt / godkendt den: ${params.acceptedAtIso ? params.acceptedAtIso.slice(0, 10) : '________________'}`,
    'Forbrugerens navn: ______________________________',
    'Forbrugerens adresse: ___________________________',
    'Dato og underskrift (kun ved papirformular): ______',
  ].join('\n');

  return { noticeDa, modelFormDa };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function toWinAnsiSafePdfBytes(text: string): string {
  // Normalize dashes/quotes outside WinAnsi range and encode Latin-1 octals so
  // Danish æøåÆØÅ§ render cleanly in standard Type1 Helvetica.
  const normalized = text
    .replaceAll('—', '-')
    .replaceAll('–', '-')
    .replaceAll('’', "'")
    .replaceAll('‘', "'")
    .replaceAll('”', '"')
    .replaceAll('“', '"');

  let out = '';
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code === 0x5c || code === 0x28 || code === 0x29) {
      out += `\\${normalized[i]}`;
    } else if (code >= 0x20 && code <= 0x7e) {
      out += normalized[i];
    } else if (code >= 0xa0 && code <= 0xff) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += '?';
    }
  }
  return out;
}

function wrapLines(lines: string[], maxChars = 88): string[] {
  const wrapped: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line) {
      wrapped.push('');
      continue;
    }
    const words = line.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ` ${word}`;
      } else {
        wrapped.push(current);
        current = word;
      }
    }
    if (current) wrapped.push(current);
  }
  return wrapped;
}

function buildMinimalPdf14(title: string, bodyLines: string[]): Buffer {
  const wrapped = wrapLines(bodyLines, 90);
  const linesPerPage = 46;
  const pages: string[][] = [];
  for (let i = 0; i < wrapped.length; i += linesPerPage) {
    pages.push(wrapped.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['']);

  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Font (Helvetica with WinAnsiEncoding)
  const pageObjectIds: number[] = [];
  const nextObjStart = 4;

  for (let p = 0; p < pages.length; p += 1) {
    pageObjectIds.push(nextObjStart + p * 2);
  }

  objects.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`,
  );
  objects.push(
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n`,
  );

  for (let p = 0; p < pages.length; p += 1) {
    const pageId = nextObjStart + p * 2;
    const contentId = pageId + 1;
    const streamCommands: string[] = ['BT', '/F1 10 Tf', '50 760 Td', '14 TL'];
    for (let li = 0; li < pages[p].length; li += 1) {
      const encoded = toWinAnsiSafePdfBytes(pages[p][li]);
      streamCommands.push(`(${encoded}) Tj`);
      if (li + 1 < pages[p].length) {
        streamCommands.push('T*');
      }
    }
    streamCommands.push('ET');
    const streamStr = streamCommands.join('\n');
    const streamLen = Buffer.byteLength(streamStr, 'latin1');

    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream\nendobj\n`,
    );
  }

  const header = `%PDF-1.4\n% ${toWinAnsiSafePdfBytes(title)}\n`;
  let cursor = Buffer.byteLength(header, 'latin1');
  const offsets: number[] = [0];
  const chunks: Buffer[] = [Buffer.from(header, 'latin1')];

  for (const obj of objects) {
    offsets.push(cursor);
    const buf = Buffer.from(obj, 'latin1');
    chunks.push(buf);
    cursor += buf.length;
  }

  const xrefOffset = cursor;
  const xrefLines = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `];
  for (let i = 1; i < offsets.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n `);
  }
  const trailer = `${xrefLines.join('\n')}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(trailer, 'latin1'));
  return Buffer.concat(chunks);
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const val of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(val);
    }
  }
  return obj;
}

/**
 * Generates an immutable durable confirmation artifact (frozen snapshot, SHA-256,
 * standalone HTML, and real %PDF-1.4 binary) for an accepted formal offer
 * (VAL-QUOTE-004..007).
 */
export function buildFormalOfferConfirmationArtifact(
  input: FormalOfferConfirmationInput,
): FormalOfferConfirmationArtifact {
  const { offer } = input;
  const validation = validateFormalOfferAcceptance(offer, {
    tenantId: offer.tenantId,
    versionNumber: offer.versionNumber,
    expectedTotalIncVatDkk: offer.totalIncVatDkk,
    ctaLabel: input.ctaLabel,
    earlyStartRequested: input.earlyStartRequested,
    earlyStartAcknowledged: input.earlyStartAcknowledged,
    acceptedAtIso: input.acceptedAtIso,
  });
  if (!validation.valid) {
    throw new Error(
      `Cannot build formal offer confirmation artifact: ${validation.issues.map((i) => `${i.code}: ${i.message}`).join('; ')}`,
    );
  }

  const deliveredAtIso = input.durableDeliveredAtIso ?? null;
  const deadlineIso = input.deferReceiptDeadline && !deliveredAtIso ? null : evaluateWithdrawalEligibility({
    acceptedAtIso: input.acceptedAtIso,
    durableConfirmationDeliveredAtIso: deliveredAtIso,
    earlyStartRequested: input.earlyStartRequested,
    earlyStartAcknowledged: input.earlyStartAcknowledged,
    totalIncVatDkk: offer.totalIncVatDkk,
  }).effectiveDeadlineIso;
  const complaintBodies = getTradeComplaintBodies(offer.tradeCategory);

  const { noticeDa, modelFormDa } = buildWithdrawalNoticeAndModelFormDa({
    contractorName: offer.contractorName,
    cvrNumber: offer.cvrNumber,
    contractorAddress: offer.contractorAddress,
    contractorEmail: offer.contractorEmail,
    contractorPhone: offer.contractorPhone,
    title: offer.title,
    acceptedAtIso: input.acceptedAtIso,
    deadlineIso,
    earlyStartRequested: input.earlyStartRequested,
    earlyStartAcknowledged: input.earlyStartAcknowledged,
  });

  const personalizedPricingNoticeDa = offer.personalizedPricingUsed
    ? 'Prisoplysning (forbrugeraftalelovens § 8): Den samlede pris er tilpasset konkret til din opgave på baggrund af automatiseret databehandling og efterfølgende håndværkergennemgang.'
    : null;

  const snapshot: FormalOfferConfirmationSnapshot = deepFreeze({
    schemaVersion: 'zenith-offer-confirmation-v1',
    quoteId: offer.id,
    tenantId: offer.tenantId,
    contactId: offer.contactId,
    versionNumber: offer.versionNumber,
    acceptedAtIso: input.acceptedAtIso,
    durableDeliveredAtIso: deliveredAtIso,
    acceptedCtaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
    tradeCategory: offer.tradeCategory,
    title: offer.title,
    scopeSummary: offer.scopeSummary,
    trader: {
      name: offer.contractorName,
      cvrNumber: offer.cvrNumber,
      address: offer.contractorAddress,
      email: offer.contractorEmail,
      phone: offer.contractorPhone,
    },
    pricing: {
      currency: 'DKK',
      vatRate: 0.25,
      vatIncluded: true,
      totalIncVatDkk: Math.round(offer.totalIncVatDkk * 100) / 100,
      lineItems: offer.lineItems.map((li) => ({
        title: li.title,
        quantity: li.quantity,
        unit: li.unit,
        unitPriceIncVatDkk: Math.round(li.unitPriceIncVatDkk * 100) / 100,
        lineTotalIncVatDkk: Math.round(li.lineTotalIncVatDkk * 100) / 100,
      })),
      paymentTerms: offer.paymentTerms,
      personalizedPricingDisclosed: offer.personalizedPricingDisclosed,
      personalizedPricingNoticeDa,
    },
    withdrawal: {
      periodDays: WITHDRAWAL_PERIOD_DAYS,
      deadlineIso,
      earlyStartRequested: input.earlyStartRequested,
      earlyStartAcknowledged: input.earlyStartAcknowledged,
      proportionatePaymentApplies: Boolean(input.earlyStartRequested && input.earlyStartAcknowledged),
      noticeDa,
      modelFormDa,
    },
    complaintBodies,
  });

  const canonicalJson = JSON.stringify(snapshot);
  const sha256 = createHash('sha256').update(canonicalJson, 'utf8').digest('hex');

  const linesHtml = snapshot.pricing.lineItems
    .map(
      (item) =>
        `<tr><td>${escapeHtml(item.title)}</td><td>${item.quantity} ${escapeHtml(item.unit)}</td><td>${escapeHtml(formatDkkIncVat(item.unitPriceIncVatDkk, 'da'))}</td><td>${escapeHtml(formatDkkIncVat(item.lineTotalIncVatDkk, 'da'))}</td></tr>`,
    )
    .join('\n');

  const complaintHtml = snapshot.complaintBodies
    .map(
      (body) =>
        `<li><strong>${escapeHtml(body.name)}</strong> (<a href="${escapeHtml(body.url)}">${escapeHtml(body.url)}</a>): ${escapeHtml(body.scopeSummaryDa)}</li>`,
    )
    .join('\n');

  const html = `<!DOCTYPE html>
<html lang="da">
<head>
  <meta charset="utf-8" />
  <title>Ordrebekræftelse — ${escapeHtml(snapshot.title)} (v${snapshot.versionNumber})</title>
</head>
<body>
  <main data-quote-id="${escapeHtml(snapshot.quoteId)}" data-version="${snapshot.versionNumber}" data-sha256="${sha256}">
    <h1>BINDENDE AFTALEBEKRÆFTELSE (VARIGT MEDIUM)</h1>
    <p><strong>Aftalt via knap:</strong> ${escapeHtml(snapshot.acceptedCtaLabel)}</p>
    <p><strong>Tilbud ID / Version:</strong> ${escapeHtml(snapshot.quoteId)} / v${snapshot.versionNumber}</p>
    <p><strong>Godkendt den:</strong> ${escapeHtml(snapshot.acceptedAtIso)}</p>
    <section>
      <h2>Håndværkervirksomhed (Forbrugeraftaleloven § 8)</h2>
      <p>${escapeHtml(snapshot.trader.name)} — CVR-nr.: ${escapeHtml(snapshot.trader.cvrNumber)}</p>
      <p>Adresse: ${escapeHtml(snapshot.trader.address)} | E-mail: ${escapeHtml(snapshot.trader.email)} | Tlf.: ${escapeHtml(snapshot.trader.phone)}</p>
    </section>
    <section>
      <h2>Opgaveomfang &amp; Samlet Pris inkl. 25 % moms</h2>
      <p><strong>${escapeHtml(snapshot.title)}</strong></p>
      <p>${escapeHtml(snapshot.scopeSummary)}</p>
      ${linesHtml ? `<table><tbody>${linesHtml}</tbody></table>` : ''}
      <p><strong>Samlet pris:</strong> ${escapeHtml(formatDkkIncVat(snapshot.pricing.totalIncVatDkk, 'da'))}</p>
      <p><strong>Betalingsbetingelser:</strong> ${escapeHtml(snapshot.pricing.paymentTerms)}</p>
      ${personalizedPricingNoticeDa ? `<p>${escapeHtml(personalizedPricingNoticeDa)}</p>` : ''}
    </section>
    <section>
      <h2>Fortrydelsesret &amp; Tidlig Opstart</h2>
      <p>${escapeHtml(snapshot.withdrawal.noticeDa)}</p>
      <p><strong>Straks-opstart valgt:</strong> ${snapshot.withdrawal.earlyStartRequested ? 'Ja' : 'Nej'} | <strong>Anerkendt forholdsmæssig betaling / bortfald ved fuld udførelse:</strong> ${snapshot.withdrawal.earlyStartAcknowledged ? 'Ja' : 'Nej'}</p>
      <pre>${escapeHtml(snapshot.withdrawal.modelFormDa)}</pre>
    </section>
    <section>
      <h2>Klageadgang (gældende brancheankenævn)</h2>
      <ul>${complaintHtml}</ul>
    </section>
  </main>
</body>
</html>`;

  const pdfLines: string[] = [
    'BINDENDE AFTALEBEKRAEFTELSE (VARIGT MEDIUM)',
    `Tilbud: ${snapshot.title} (ID ${snapshot.quoteId}, Version v${snapshot.versionNumber})`,
    `Godkendt via CTA: ${snapshot.acceptedCtaLabel}`,
    `Godkendt tidspunkt: ${snapshot.acceptedAtIso}`,
    `Dokument SHA-256: ${sha256}`,
    '',
    'HAANDVAERKERVIRKSOMHED (Forbrugeraftaleloven § 8)',
    `${snapshot.trader.name} | CVR-nr.: ${snapshot.trader.cvrNumber}`,
    `Adresse: ${snapshot.trader.address}`,
    `E-mail: ${snapshot.trader.email} | Telefon: ${snapshot.trader.phone}`,
    '',
    'OPGAVEOMFANG OG PRIS (INKL. 25 % MOMS)',
    snapshot.scopeSummary,
    ...snapshot.pricing.lineItems.map(
      (item) =>
        `- ${item.title}: ${item.quantity} ${item.unit} a ${formatDkkIncVat(item.unitPriceIncVatDkk, 'da')} = ${formatDkkIncVat(item.lineTotalIncVatDkk, 'da')}`,
    ),
    `SAMLET PRIS: ${formatDkkIncVat(snapshot.pricing.totalIncVatDkk, 'da')}`,
    `Betalingsbetingelser: ${snapshot.pricing.paymentTerms}`,
    ...(personalizedPricingNoticeDa ? [personalizedPricingNoticeDa] : []),
    '',
    'FORTRYDELSESRET (14 DAGE) & TIDLIG OPSTART',
    snapshot.withdrawal.noticeDa,
    `Straks-opstart anmodet: ${snapshot.withdrawal.earlyStartRequested ? 'Ja' : 'Nej'} | Forholdsmaessig betaling/bortfald anerkendt: ${snapshot.withdrawal.earlyStartAcknowledged ? 'Ja' : 'Nej'}`,
    '',
    ...snapshot.withdrawal.modelFormDa.split('\n'),
    '',
    'KLAGEVEJLEDNING (GAELDENDE ANKENAEVN)',
    ...snapshot.complaintBodies.map(
      (b) => `- ${b.name} (${b.url}): ${b.scopeSummaryDa}`,
    ),
  ];

  const pdfBytes = buildMinimalPdf14(
    `Ordrebekraeftelse ${snapshot.quoteId} v${snapshot.versionNumber}`,
    pdfLines,
  );

  // Verify generated consumer materials never mention closed complaint board
  const boardCheckHtml = assertValidComplaintBodiesText(html, offer.tradeCategory);
  if (!boardCheckHtml.valid) {
    throw new Error(boardCheckHtml.issues.join('; '));
  }

  return {
    snapshot,
    canonicalJson,
    sha256,
    html,
    pdfBytes,
  };
}
