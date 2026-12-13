import {
  getTenantPricingCatalogRecord,
  listRecentContactMediaInspectionsRecord,
  recordBallparkQuoteEstimate,
} from '@/lib/db/trusted-records';
import { resolveTrustedVisualScopeValue } from '@/lib/identity/customer-linking';
import { calculateEstimate, type CatalogItem } from '@/lib/estimation';
import { scheduleFollowupSequenceAdmin } from '@/lib/followup/sequences';
import {
  applyDanishVatOnce,
  buildTemplateAIndication,
  DANISH_VAT_RATE,
  stripInternalLedgerKeys,
  type TemplateAIndicationResult,
} from '@/lib/quotes/quote-compliance';
import type { BuildingType, WorkScopeType } from '@/contracts/unit-economics';
import { lookupDanishAddressDawa } from '@/lib/quotes/dawa-address';
import {
  tryCalculateTenantUnitEconomics,
  type MunicipalAccessInput,
} from '@/lib/quotes/unit-economics-engine';

export interface BallparkQuoteInput {
  tenantId: string;
  contactId: string;
  catalogItemId: string;
  projectType: string;
  scopeDetails: string;
  squareMeters?: number | null;
  followupNotes?: string;
  photoIds?: string[];
  roundtripKm?: number | null;
  isEmergency?: boolean;
  activeRiskKeys?: string[];
  address?: string | null;
  propertyAgeYear?: number | null;
  buildingType?: BuildingType | null;
  workScopeType?: WorkScopeType | null;
  includesMep?: boolean | null;
  municipality?: string | null;
  access?: MunicipalAccessInput | null;
  finishTier?: 'budget' | 'standard' | 'premium' | null;
  materialsSuppliedBy?: 'contractor' | 'customer' | null;
}

export interface BallparkQuoteResult {
  ok: boolean;
  estimateId: string;
  projectType: string;
  scopeDetails: string;
  squareMeters: number | null;
  minDkkWithVat: number;
  maxDkkWithVat: number;
  estimatedValueDkk: number;
  vatRate: number;
  vatIncluded: true;
  isNonBinding: true;
  acceptanceAllowed: false;
  silenceCreatesContract: false;
  section9Waived: true;
  templateA: TemplateAIndicationResult;
  danishSummary: string;
  danishDisclaimer: string;
  hiddenConditionsWarning: string;
  budgetAlignmentQuestion: string;
  estimatedHoursMin?: number;
  estimatedHoursMax?: number;
  calendarDaysMin?: number;
  calendarDaysMax?: number;
  contingencyMinDkk?: number;
  contingencyMaxDkk?: number;
  inclusionsDa?: string;
  exclusionsDa?: string;
}

const VAT_RATE = DANISH_VAT_RATE; // 25% Danish moms

export async function generateBallparkQuote(
  input: BallparkQuoteInput,
): Promise<BallparkQuoteResult> {
  const {
    tenantId,
    contactId,
    catalogItemId,
    projectType,
    scopeDetails,
    squareMeters,
    followupNotes,
    roundtripKm,
    isEmergency,
    activeRiskKeys,
    address,
    propertyAgeYear,
    buildingType,
    workScopeType,
    includesMep,
    municipality,
    access,
    finishTier,
    materialsSuppliedBy,
  } = input;

  // Check if customer uploaded a walkthrough video/photo previously analyzed by Kimi K3.1 Pro
  const recentMedia = await listRecentContactMediaInspectionsRecord(tenantId, contactId).catch(() => []);
  const latestInspection = recentMedia[0]?.ai_inspection_json ?? null;

  const needsAddressLookup =
    Boolean(address?.trim()) &&
    ((!municipality && !access?.municipality) || !buildingType || access?.floorNumber == null);
  const dawa = needsAddressLookup ? await lookupDanishAddressDawa(address) : null;

  const resolvedMunicipality = access?.municipality ?? municipality ?? dawa?.municipality ?? null;
  const resolvedFloorNumber = access?.floorNumber ?? dawa?.floorNumber ?? null;
  const resolvedBuildingType = buildingType ?? dawa?.buildingTypeHint ?? null;

  const resolvedAccess: MunicipalAccessInput | null =
    access || resolvedMunicipality || resolvedFloorNumber != null
      ? {
          ...(access ?? {}),
          municipality: resolvedMunicipality,
          ...(resolvedFloorNumber != null ? { floorNumber: resolvedFloorNumber } : {}),
        }
      : null;

  const unitEconomics = await tryCalculateTenantUnitEconomics(tenantId, {
    catalogItemId,
    scopeValue: squareMeters ?? resolveTrustedVisualScopeValue(latestInspection) ?? null,
    roundtripKm,
    isEmergency: Boolean(isEmergency || latestInspection?.active_emergency_detected),
    activeRiskKeys,
    propertyAgeYear,
    buildingType: resolvedBuildingType,
    workScopeType,
    includesMep,
    access: resolvedAccess,
    finishTier,
    materialsSuppliedBy,
    videoInspection: latestInspection,
    recomputeLaborFromOk25: true,
  }).catch((err) => {
    console.error('[quote-assistant] unit economics calculation failed; falling back to catalog:', err);
    return null;
  });

  let minDkkWithVat: number;
  let maxDkkWithVat: number;
  let midpointWithVat: number;
  let resolvedScope: number | null = squareMeters ?? null;

  if (unitEconomics) {
    // Unit-economics engine already applied 25% VAT once when computing sellPriceIncVat*.
    minDkkWithVat = unitEconomics.economics.sellPriceIncVatMinDkk;
    maxDkkWithVat = unitEconomics.economics.sellPriceIncVatMaxDkk;
    midpointWithVat = unitEconomics.economics.sellPriceIncVatMidDkk;
    resolvedScope = unitEconomics.pricingUnit === 'm2' || unitEconomics.pricingUnit === 'hour'
      ? unitEconomics.scopeValue
      : null;
  } else {
    // Legacy catalog fallback — apply 25% VAT strictly once if not already included.
    const catalogRaw = await getTenantPricingCatalogRecord(tenantId);
    if (!catalogRaw) throw new Error('Tenant catalog not found');

    let catalog: CatalogItem[] = [];
    if (Array.isArray(catalogRaw)) {
      catalog = catalogRaw;
    } else if (typeof catalogRaw === 'string') {
      try {
        const parsed = JSON.parse(catalogRaw);
        catalog = Array.isArray(parsed) ? parsed : [];
      } catch {
        catalog = [];
      }
    }

    const estimate = calculateEstimate(catalog, catalogItemId, squareMeters ?? null);
    minDkkWithVat = applyDanishVatOnce(estimate.minimum, estimate.vatIncluded);
    maxDkkWithVat = applyDanishVatOnce(estimate.maximum, estimate.vatIncluded);
    midpointWithVat = applyDanishVatOnce(estimate.midpoint, estimate.vatIncluded);
    resolvedScope = estimate.squareMeters;
  }

  const templateA = buildTemplateAIndication({
    minIncVatDkk: minDkkWithVat,
    maxIncVatDkk: maxDkkWithVat,
    language: 'da',
    basis: scopeDetails || projectType,
    extraExclusions: unitEconomics?.riskAndContingency.exclusionsDa
      ? [unitEconomics.riskAndContingency.exclusionsDa]
      : undefined,
  });

  const timeSentence = unitEconomics
    ? ` Forventet tidsforbrug: ca. ${unitEconomics.duration.estimatedHoursMin}–${unitEconomics.duration.estimatedHoursMax} arbejdstimer (${unitEconomics.duration.calendarDaysMin}–${unitEconomics.duration.calendarDaysMax} arbejdsdage inkl. tørre-/koordineringstid).`
    : '';

  const riskSentence = unitEconomics
    ? ` Det forventede prisspænd kan stige med ca. ${Math.round(unitEconomics.riskAndContingency.contingencyPct * 100)}% (+${unitEconomics.riskAndContingency.contingencyMinIncVatDkk.toLocaleString('da-DK')}–${unitEconomics.riskAndContingency.contingencyMaxIncVatDkk.toLocaleString('da-DK')} kr. inkl. 25 % moms), hvis der opstår akutte forhold eller skjulte skader.`
    : '';

  const hiddenConditionsWarning =
    'Bemærk venligst, at skjulte forhold, som ikke kan ses på fotos eller video (f.eks. fugtskader under gulv, skjult rørføring eller elinstallationer bag vægge), først kan vurderes endeligt ved en fysisk besigtigelse.';
  const budgetAlignmentQuestion = 'Passer det vejledende prisspænd nogenlunde med det budget, du havde i tankerne?';
  const danishDisclaimer =
    `${templateA.fullText}${timeSentence}${riskSentence} ${hiddenConditionsWarning} ${budgetAlignmentQuestion}`;
  const danishSummary = unitEconomics
    ? `${templateA.summaryLine} (${unitEconomics.duration.estimatedHoursMin}–${unitEconomics.duration.estimatedHoursMax} timer / ${unitEconomics.duration.calendarDaysMin}–${unitEconomics.duration.calendarDaysMax} arbejdsdage)`
    : templateA.summaryLine;

  const notes = `${followupNotes || ''}\n${danishDisclaimer}`.trim();

  // Persist internal unitEconomics to internal project_estimates + quote_calculations tables,
  // while keeping the serialized response free of internal ex-VAT COGS and margins.
  const estimateId = await recordBallparkQuoteEstimate({
    tenantId,
    contactId,
    projectType,
    scopeDetails,
    squareMeters: resolvedScope,
    minDkkWithVat,
    maxDkkWithVat,
    midpointWithVat,
    notes,
    unitEconomics,
  });

  // Schedule timed follow-up sequences (+3.5h and +24h) only if active consent exists
  await scheduleFollowupSequenceAdmin({
    tenantId,
    contactId,
    projectType,
  }).catch((err) => {
    console.error('Failed to schedule quote follow-ups:', err);
    return null;
  });

  return stripInternalLedgerKeys<BallparkQuoteResult>({
    ok: true,
    estimateId,
    projectType,
    scopeDetails,
    squareMeters: resolvedScope,
    minDkkWithVat,
    maxDkkWithVat,
    estimatedValueDkk: midpointWithVat,
    vatRate: VAT_RATE,
    vatIncluded: true,
    isNonBinding: true,
    acceptanceAllowed: false,
    silenceCreatesContract: false,
    section9Waived: true,
    templateA,
    danishSummary,
    danishDisclaimer,
    hiddenConditionsWarning,
    budgetAlignmentQuestion,
    ...(unitEconomics
      ? {
          estimatedHoursMin: unitEconomics.duration.estimatedHoursMin,
          estimatedHoursMax: unitEconomics.duration.estimatedHoursMax,
          calendarDaysMin: unitEconomics.duration.calendarDaysMin,
          calendarDaysMax: unitEconomics.duration.calendarDaysMax,
          contingencyMinDkk: unitEconomics.riskAndContingency.contingencyMinIncVatDkk,
          contingencyMaxDkk: unitEconomics.riskAndContingency.contingencyMaxIncVatDkk,
          inclusionsDa: unitEconomics.riskAndContingency.inclusionsDa,
          exclusionsDa: unitEconomics.riskAndContingency.exclusionsDa,
        }
      : {}),
  });
}
