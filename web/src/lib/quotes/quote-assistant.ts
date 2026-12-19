import { legacyQuantity, explicitHours } from '../estimation';
import {
  getContactMediaFileRecord,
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
import type { BuildingType, VideoInspectionResult, WorkScopeType } from '@/contracts/unit-economics';
import { lookupDanishAddressDawa } from '@/lib/quotes/dawa-address';
import {
  tryCalculateTenantUnitEconomics,
  type MunicipalAccessInput,
} from '@/lib/quotes/unit-economics-engine';
import { formatRateCardForAi, parseRateCard } from '@/lib/pricing/rate-card';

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
  /** Tenant hourly rate, when the caller has it; feeds the authoritative rate card. */
  hourlyRateDkk?: number | null;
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
  /** Inspection digests for the photos the caller explicitly referenced. */
  photoBasisDa?: string[];
  /** Photo ids that were not found on this contact (foreign or unknown). */
  ignoredPhotoIds?: string[];
  /** Authoritative price block built from the tenant rate card, when available. */
  rateCard?: string;
}

/**
 * Compact text digest of a stored media inspection. Used both when quoting and
 * when showing the owner which photos informed an estimate.
 */
export function summarisePhotoInspection(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const record = raw as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof record.danish_customer_summary === 'string') parts.push(record.danish_customer_summary);
  const observations = Array.isArray(record.visible_observations)
    ? record.visible_observations.filter((item): item is string => typeof item === 'string').slice(0, 4)
    : [];
  if (observations.length > 0) parts.push(`Set: ${observations.join('; ')}`);
  const risks = Array.isArray(record.occluded_risk_flags)
    ? record.occluded_risk_flags.filter((item): item is string => typeof item === 'string').slice(0, 5)
    : [];
  if (risks.length > 0) parts.push(`Risici: ${risks.join(', ')}`);
  return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 600);
}

/**
 * Pick the inspection that may inform a quote. Explicitly requested photos win;
 * the most recent inspection is only a fallback when no photo ids were asked
 * for at all, so an unrelated photo can never influence a price.
 */
export function resolveInspectionBasis<T>(
  requestedPhotoCount: number,
  matchedInspections: Array<T | null | undefined>,
  recentInspections: Array<T | null | undefined>,
): T | null {
  const matched = matchedInspections.find((item): item is T => item != null);
  if (matched != null) return matched;
  if (requestedPhotoCount === 0) return recentInspections[0] ?? null;
  return null;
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
    photoIds,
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

  // Resolve explicitly referenced photos strictly inside this tenant + contact.
  // Anything else is rejected and reported back instead of silently used.
  const requestedPhotoIds = Array.from(
    new Set((photoIds ?? []).filter((id): id is string => typeof id === 'string' && id.trim().length > 0)),
  );
  // Check if customer uploaded a walkthrough video/photo previously analyzed by Kimi K3.1 Pro
  const recentMedia = await listRecentContactMediaInspectionsRecord(tenantId, contactId).catch(() => []);
  const inspectionsById = new Map(recentMedia.map(media => [media.id, media]));

  const matchedPhotos: Array<{
    id: string;
    file_name: string;
    description: string;
    ai_inspection_json: VideoInspectionResult | null;
  }> = [];
  const ignoredPhotoIds: string[] = [];
  for (const id of requestedPhotoIds) {
    // The lookup is by id, but the row only counts when it belongs to this exact
    // tenant and contact; a foreign or unknown id is rejected.
    const row = await getContactMediaFileRecord(id).catch(() => null);
    if (!row || row.tenant_id !== tenantId || row.contact_id !== contactId) {
      ignoredPhotoIds.push(id);
      continue;
    }
    const inspection = inspectionsById.get(id);
    matchedPhotos.push({
      id,
      file_name: row.file_name,
      description: inspection?.description ?? '',
      ai_inspection_json: inspection?.ai_inspection_json ?? null,
    });
  }

  const latestInspection = resolveInspectionBasis(
    requestedPhotoIds.length,
    matchedPhotos.map((media) => media.ai_inspection_json),
    recentMedia.map((media) => media.ai_inspection_json),
  );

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
    explicitHours: explicitHours(scopeDetails),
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
  let rateCardText: string | undefined;

  if (unitEconomics) {
    // Unit-economics engine already applied 25% VAT once when computing sellPriceIncVat*.
    minDkkWithVat = unitEconomics.economics.sellPriceIncVatMinDkk;
    maxDkkWithVat = unitEconomics.economics.sellPriceIncVatMaxDkk;
    midpointWithVat = unitEconomics.economics.sellPriceIncVatMidDkk;
    resolvedScope = unitEconomics.pricingUnit === 'm2'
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

    const estimate = calculateEstimate(catalog, catalogItemId, legacyQuantity(catalog.find(i => i.id === catalogItemId), squareMeters, scopeDetails));
    minDkkWithVat = applyDanishVatOnce(estimate.minimum, estimate.vatIncluded);
    maxDkkWithVat = applyDanishVatOnce(estimate.maximum, estimate.vatIncluded);
    midpointWithVat = applyDanishVatOnce(estimate.midpoint, estimate.vatIncluded);
    resolvedScope = estimate.squareMeters;
    // The same structured numbers every other AI reads, attached to this tool
    // result so the quote agent can cite them instead of free-text notes.
    rateCardText = formatRateCardForAi(
      parseRateCard(catalogRaw, input.hourlyRateDkk ?? null),
      'da',
    );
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

  // Text from the matching inspections is merged into the estimate reasoning.
  const photoBasis = matchedPhotos
    .map((media) => {
      const digest = summarisePhotoInspection(media.ai_inspection_json)
        || (media.description ?? '').slice(0, 200);
      return digest ? `${media.file_name}: ${digest}` : '';
    })
    .filter(Boolean);
  const photoNotes = photoBasis.length > 0
    ? `[FOTOGENNEMGANG] ${photoBasis.join(' | ').slice(0, 1200)}`
    : '';

  const notes = [followupNotes || '', photoNotes, danishDisclaimer].filter(Boolean).join('\n').trim();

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
    ...(photoBasis.length > 0 ? { photoBasisDa: photoBasis } : {}),
    ...(ignoredPhotoIds.length > 0 ? { ignoredPhotoIds } : {}),
    ...(rateCardText ? { rateCard: rateCardText } : {}),
  });
}
