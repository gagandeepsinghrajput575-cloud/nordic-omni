import {
  listActiveQuoteLessonsRecord,
  loadTenantCostLedgerRecord,
} from '@/lib/db/trusted-records';
import { resolveTrustedVisualScopeValue } from '@/lib/identity/customer-linking';
import type {
  BuildingType,
  ComputedRiskFactor,
  ContingencyPolicyResult,
  CostBasis,
  DkkRange,
  HiddenDefectAssessment,
  MunicipalAccessAllowanceResult,
  Ok25LaborBreakdownItem,
  PropertyEra,
  RegulatoryTier,
  SafetyGateItem,
  StructuredLedger,
  StructuredLedgerItem,
  TradeAgreement,
  UnitEconomicsLineItem,
  UnitEconomicsQuoteResult,
  VideoInspectionResult,
  WorkMode,
  WorkScopeType,
} from '@/contracts/unit-economics';

export const PRODUCTIVE_HOURS_PER_YEAR = 1568;
export const GROSS_HOURS_PER_YEAR = 1924;

export const WORK_MODE_UTILIZATION_POLICY: Record<
  WorkMode,
  { defaultRate: number; minRate: number; maxRate: number }
> = {
  service: { defaultRate: 0.70, minRate: 0.65, maxRate: 0.75 },
  project: { defaultRate: 0.82, minRate: 0.80, maxRate: 0.84 },
};

export interface Ok25TradePreset {
  feriepengePct: number;
  shFritvalgPct: number;
  employerPensionPct: number;
  healthSchemePct: number;
  annualStatutoryFixedDkk: number;
  collectiveFundDkkPerHour: number;
  workersCompPct: number;
  sickPayPct: number;
  gDaysPct: number;
}

export const OK25_TRADE_PRESETS: Record<TradeAgreement, Ok25TradePreset> = {
  di_3f: {
    feriepengePct: 0.125,
    shFritvalgPct: 0.157,
    employerPensionPct: 0.11,
    healthSchemePct: 0.0015,
    annualStatutoryFixedDkk: 10112,
    collectiveFundDkkPerHour: 1.77,
    workersCompPct: 0.0243,
    sickPayPct: 0.0204,
    gDaysPct: 0.017,
  },
  maler: {
    feriepengePct: 0.125,
    shFritvalgPct: 0.1555,
    employerPensionPct: 0.11,
    healthSchemePct: 0.0,
    annualStatutoryFixedDkk: 10112,
    collectiveFundDkkPerHour: 1.0,
    workersCompPct: 0.0243,
    sickPayPct: 0.0204,
    gDaysPct: 0.017,
  },
  vvs: {
    feriepengePct: 0.125,
    shFritvalgPct: 0.16,
    employerPensionPct: 0.11,
    healthSchemePct: 0.0015,
    annualStatutoryFixedDkk: 8867,
    collectiveFundDkkPerHour: 0.85,
    workersCompPct: 0.0243,
    sickPayPct: 0.0204,
    gDaysPct: 0.017,
  },
  elektriker: {
    feriepengePct: 0.125,
    shFritvalgPct: 0.162,
    employerPensionPct: 0.11,
    healthSchemePct: 0.0,
    annualStatutoryFixedDkk: 8867,
    collectiveFundDkkPerHour: 0.85,
    workersCompPct: 0.0243,
    sickPayPct: 0.0204,
    gDaysPct: 0.017,
  },
};

export const DEFAULT_STANDARD_WASTE_PCT = 0.10;
export const DEFAULT_TILE_WASTE_PCT = 0.15;

export interface EconomicProfileRecord {
  vat_rate: number;
  default_target_gross_margin: number;
  default_material_markup_pct: number;
  default_waste_factor_pct: number;
  default_subcontractor_markup_pct: number;
  overhead_allocation_pct: number;
  default_contingency_pct: number;
  uncertainty_band_pct: number;
  billable_hours_per_day: number;
  emergency_overtime_multiplier: number;
  standard_waste_factor_pct?: number | null;
  tile_waste_factor_pct?: number | null;
  waste_override_verified?: boolean;
}

export interface SupplierMaterialRecord {
  supplier_name: string;
  supplier_sku: string;
  canonical_category: string;
  name: string;
  base_unit: string;
  net_unit_cost_dkk: number;
  default_waste_pct: number | null;
  material_type?: 'standard' | 'tile' | null;
  cost_basis?: CostBasis | null;
  list_price_ex_vat_dkk?: number | null;
  discount_pct?: number | null;
}

export interface LaborRoleRecord {
  role_code: string;
  role_name: string;
  effective_billable_cost_per_hour_dkk: number;
  overtime_multiplier: number;
  base_hourly_wage_dkk?: number | null;
  trade_agreement?: TradeAgreement | null;
  feriepenge_pct?: number | null;
  sh_fritvalg_pct?: number | null;
  employer_pension_pct?: number | null;
  health_scheme_pct?: number | null;
  annual_statutory_fixed_dkk?: number | null;
  collective_fund_dkk_per_hour?: number | null;
  workers_comp_pct?: number | null;
  sick_pay_pct?: number | null;
  g_days_pct?: number | null;
  productive_hours_per_year?: number | null;
  utilization_rate?: number | null;
  service_utilization_rate?: number | null;
  project_utilization_rate?: number | null;
  utilization_override_verified?: boolean;
  prefer_ok25_decomposition?: boolean;
}

export interface FleetCostRecord {
  vehicle_class: string;
  label: string;
  fixed_dispatch_fee_dkk: number;
  variable_dkk_per_km: number;
  parking_toll_default_dkk: number;
}

export interface SubcontractorRateRecord {
  rate_code: string;
  label: string;
  unit: string;
  unit_cost_ex_vat_dkk: number;
  markup_pct_override: number | null;
}

export interface TradeTemplateRecord {
  id: string;
  catalog_item_id: string;
  name: string;
  trade_type: string;
  pricing_unit: 'fixed' | 'm2' | 'lm' | 'hour' | 'point' | 'callout';
  default_scope_value: number;
  min_scope_value: number;
  max_scope_value: number;
  work_mode?: WorkMode;
  bom_material_rules: Array<{
    canonical_category: string;
    qty_base: number;
    qty_per_unit: number;
    waste_pct_override?: number;
  }>;
  labor_rules: Array<{
    role_code: string;
    hours_base: number;
    hours_per_unit: number;
    crew_size: number;
    overtime?: boolean;
  }>;
  fleet_rules: {
    vehicle_class?: string;
    trips_base?: number;
    trips_per_unit?: number;
    default_roundtrip_km?: number;
  };
  subcontractor_rules: Array<{
    rate_code: string;
    qty_base: number;
    qty_per_unit: number;
  }>;
  curing_days_base: number;
  lead_time_days_base: number;
  inclusions_da: string;
  exclusions_da: string;
  risk_adders: Array<{
    key: string;
    label_da: string;
    min_ex_vat_dkk: number;
    max_ex_vat_dkk: number;
    extra_days: number;
  }>;
  emergency_supported: boolean;
  min_charge_ex_vat_dkk: number;
  target_gross_margin_override: number | null;
}

export interface TenantCostLedger {
  profile: EconomicProfileRecord;
  materials: SupplierMaterialRecord[];
  laborRoles: LaborRoleRecord[];
  fleetProfiles: FleetCostRecord[];
  subcontractors: SubcontractorRateRecord[];
  templates: TradeTemplateRecord[];
}

export interface MunicipalAccessInput {
  municipality?: string | null;
  parkingZone?: 'red' | 'green' | 'blue' | 'yellow' | 'frederiksberg' | 'unknown' | null;
  streetOccupancyM2?: number | null;
  streetOccupancyDays?: number | null;
  requiresBuildingPermit?: boolean | null;
  buildingPermitHoursEstimate?: number | null;
  requiresScaffolding?: boolean | null;
  scaffoldingKind?: 'roof' | 'facade' | null;
  scaffoldingAreaM2?: number | null;
  scaffoldingDays?: number | null;
  requiresChute?: boolean | null;
  chuteHeightLm?: number | null;
  chuteDays?: number | null;
  requiresHoist?: boolean | null;
  hoistDays?: number | null;
  requiresContainer?: boolean | null;
  containerKind?: 'clean_masonry' | 'combustible' | 'gypsum_insulation' | null;
  containerDays?: number | null;
  estimatedWasteKg?: number | null;
  stairWidthCm?: number | null;
  hasElevator?: boolean | null;
  floorNumber?: number | null;
  manualHaulWorkaroundAccepted?: boolean | null;
  municipalRateOverride?: {
    streetOccupancyPerM2PerDayDkk?: number | null;
    streetOccupancyPer15M2PerDayDkk?: number | null;
    parkingPerHourDkk?: number | null;
    permitFeeDkk?: number | null;
    permitLeadDaysMin?: number | null;
    permitLeadDaysMax?: number | null;
  } | null;
}

export interface UnitEconomicsCalcInput {
  explicitHours?: number | null;
  catalogItemId: string;
  scopeValue?: number | null;
  roundtripKm?: number | null;
  isEmergency?: boolean;
  complexityFactor?: number | null;
  activeRiskKeys?: string[];
  recommendedContingencyPct?: number | null;
  videoInspection?: VideoInspectionResult | null;
  workMode?: WorkMode | null;
  recomputeLaborFromOk25?: boolean;
  propertyAgeYear?: number | null;
  propertyEra?: PropertyEra | null;
  buildingType?: BuildingType | null;
  workScopeType?: WorkScopeType | null;
  includesMep?: boolean | null;
  riskSeverity?: 'low' | 'medium' | 'high' | 'critical' | null;
  access?: MunicipalAccessInput | null;
  affectedAreasByHazard?: Record<string, number> | null;
  adoptRecommendedContingency?: boolean;
  adoptPreInspectionPackage?: boolean;
  finishTier?: 'budget' | 'standard' | 'premium' | null;
  materialsSuppliedBy?: 'contractor' | 'customer' | null;
  pricingLessons?: Array<{
    id?: string;
    catalogItemId?: string | null;
    mistakeSummary: string;
    correctionRule: string;
    adjustmentPct: number;
    fixedAdderExVatDkk: number;
  }> | null;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function finiteOr(value: number | null | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function makeRange(minVal: number, maxVal: number): DkkRange {
  const min = Math.max(0, Math.round(minVal));
  const max = Math.max(min, Math.round(maxVal));
  const mid = Math.round((min + max) / 2);
  return { min, mid, max };
}

function addRanges(a: DkkRange, b: DkkRange): DkkRange {
  return {
    min: a.min + b.min,
    mid: a.mid + b.mid,
    max: a.max + b.max,
  };
}

export interface Ok25LaborRateInput {
  baseHourlyWageDkk: number;
  workMode: WorkMode;
  tradeAgreement?: TradeAgreement;
  utilizationRate?: number | null;
  allowOutOfBandOverride?: boolean;
  productiveHoursBase?: number;
  feriepengePct?: number | null;
  shFritvalgPct?: number | null;
  employerPensionPct?: number | null;
  healthSchemePct?: number | null;
  annualStatutoryFixedDkk?: number | null;
  collectiveFundDkkPerHour?: number | null;
  workersCompPct?: number | null;
  sickPayPct?: number | null;
  gDaysPct?: number | null;
  includeStatisticalLoad?: boolean;
}

export interface Ok25LaborRateResult {
  workMode: WorkMode;
  tradeAgreement: TradeAgreement;
  productiveHoursBase: number;
  utilizationRate: number;
  utilizationWithinModeBand: boolean;
  billableHoursPerYear: number;
  baseHourlyWageDkk: number;
  directCompoundedBurdenPct: number;
  directCompoundedPayPerPresenceHourDkk: number;
  statutoryFixedPerProductiveHourDkk: number;
  collectiveFundPerProductiveHourDkk: number;
  statisticalLoadPct: number;
  statisticalLoadPerPresenceHourDkk: number;
  totalEmployerBurdenPct: number;
  loadedCostPerPresenceHourDkk: number;
  effectiveBillableCostPerHourDkk: number;
}

export function inferTradeAgreementFromRoleCode(roleCode: string): TradeAgreement {
  const token = roleCode.toLowerCase();
  if (token.includes('maler')) return 'maler';
  if (token.includes('vvs') || token.includes('blikk') || token.includes('ror')) return 'vvs';
  if (token.includes('elektriker') || token === 'el' || token.startsWith('el_') || token.includes('_el')) {
    return 'elektriker';
  }
  return 'di_3f';
}

/**
 * Deterministic VAL-COST-001 OK25 compounded labor burden and service/project utilization calculator.
 * Uses 1,568 presence hours/year baseline without double-counting vacation, SH, or sickness.
 */
export function computeOk25LoadedLaborRate(input: Ok25LaborRateInput): Ok25LaborRateResult {
  if (!Number.isFinite(input.baseHourlyWageDkk) || input.baseHourlyWageDkk <= 0) {
    throw new Error('baseHourlyWageDkk must be a positive number.');
  }

  const tradeAgreement: TradeAgreement = input.tradeAgreement ?? 'di_3f';
  const preset = OK25_TRADE_PRESETS[tradeAgreement];
  const productiveHoursBase =
    input.productiveHoursBase && input.productiveHoursBase > 0
      ? input.productiveHoursBase
      : PRODUCTIVE_HOURS_PER_YEAR;

  const band = WORK_MODE_UTILIZATION_POLICY[input.workMode];
  const utilizationRate =
    input.utilizationRate !== null && input.utilizationRate !== undefined
      ? input.utilizationRate
      : band.defaultRate;

  const withinBand = utilizationRate >= band.minRate && utilizationRate <= band.maxRate;
  if (!withinBand && !input.allowOutOfBandOverride) {
    throw new Error(
      `Utilization rate ${utilizationRate} is outside ${input.workMode} valid band [${band.minRate}, ${band.maxRate}].`,
    );
  }
  if (utilizationRate <= 0.1 || utilizationRate > 1.0) {
    throw new Error('utilizationRate must be in (0.1, 1.0].');
  }

  const feriepengePct = input.feriepengePct ?? preset.feriepengePct;
  const shFritvalgPct = input.shFritvalgPct ?? preset.shFritvalgPct;
  const employerPensionPct = input.employerPensionPct ?? preset.employerPensionPct;
  const healthSchemePct = input.healthSchemePct ?? preset.healthSchemePct;
  const annualStatutoryFixedDkk = input.annualStatutoryFixedDkk ?? preset.annualStatutoryFixedDkk;
  const collectiveFundDkkPerHour =
    input.collectiveFundDkkPerHour ?? preset.collectiveFundDkkPerHour;

  const includeStatistical = input.includeStatisticalLoad !== false;
  const workersCompPct = includeStatistical ? (input.workersCompPct ?? preset.workersCompPct) : 0;
  const sickPayPct = includeStatistical ? (input.sickPayPct ?? preset.sickPayPct) : 0;
  const gDaysPct = includeStatistical ? (input.gDaysPct ?? preset.gDaysPct) : 0;

  // Compounded OK25 formula: pension + health scheme apply on (salary + særlig opsparing / fritvalg)
  const directCompoundedBurden =
    feriepengePct + shFritvalgPct + (employerPensionPct + healthSchemePct) * (1.0 + shFritvalgPct);
  const statisticalLoad = workersCompPct + sickPayPct + gDaysPct;
  const fixedStatutoryPerHr = annualStatutoryFixedDkk / productiveHoursBase;

  const directCompoundedPay = input.baseHourlyWageDkk * (1.0 + directCompoundedBurden);
  const statisticalLoadPerHr = input.baseHourlyWageDkk * statisticalLoad;
  const loadedCostPerPresenceHr =
    directCompoundedPay + statisticalLoadPerHr + fixedStatutoryPerHr + collectiveFundDkkPerHour;
  const totalBurdenPct =
    (loadedCostPerPresenceHr - input.baseHourlyWageDkk) / input.baseHourlyWageDkk;
  const effectiveBillableCost = loadedCostPerPresenceHr / utilizationRate;

  return {
    workMode: input.workMode,
    tradeAgreement,
    productiveHoursBase,
    utilizationRate: round4(utilizationRate),
    utilizationWithinModeBand: withinBand,
    billableHoursPerYear: round2(productiveHoursBase * utilizationRate),
    baseHourlyWageDkk: round2(input.baseHourlyWageDkk),
    directCompoundedBurdenPct: round4(directCompoundedBurden),
    directCompoundedPayPerPresenceHourDkk: round2(directCompoundedPay),
    statutoryFixedPerProductiveHourDkk: round4(fixedStatutoryPerHr),
    collectiveFundPerProductiveHourDkk: round4(collectiveFundDkkPerHour),
    statisticalLoadPct: round4(statisticalLoad),
    statisticalLoadPerPresenceHourDkk: round4(statisticalLoadPerHr),
    totalEmployerBurdenPct: round4(totalBurdenPct),
    loadedCostPerPresenceHourDkk: round2(loadedCostPerPresenceHr),
    effectiveBillableCostPerHourDkk: round2(effectiveBillableCost),
  };
}

const TILE_PATTERN = /(^|[_\s-])(tile|tiles|flise|fliser|klinke|klinker)($|[_\s-])/i;

export function isTileMaterial(
  mat: Pick<SupplierMaterialRecord, 'canonical_category' | 'name' | 'material_type'>,
  ruleCanonicalCategory?: string,
): boolean {
  if (mat.material_type === 'tile') return true;
  if (mat.material_type === 'standard') return false;
  return (
    TILE_PATTERN.test(mat.canonical_category) ||
    TILE_PATTERN.test(mat.name) ||
    (ruleCanonicalCategory ? TILE_PATTERN.test(ruleCanonicalCategory) : false)
  );
}

/**
 * Deterministic VAL-COST-003 material waste resolver.
 * Standard materials default to 1.10 (0.10) and tiles to 1.15 (0.15) when no verified override exists.
 */
export function resolveMaterialWasteFactor(input: {
  ruleWasteOverride?: number | null;
  materialDefaultWaste?: number | null;
  profile: Pick<
    EconomicProfileRecord,
    'default_waste_factor_pct' | 'standard_waste_factor_pct' | 'tile_waste_factor_pct' | 'waste_override_verified'
  >;
  isTile: boolean;
}): { wastePct: number; multiplier: number; wasteSource: string } {
  if (input.ruleWasteOverride !== null && input.ruleWasteOverride !== undefined) {
    const w = clamp(input.ruleWasteOverride, 0, 0.5);
    return { wastePct: round4(w), multiplier: round4(1 + w), wasteSource: 'rule_override' };
  }
  if (input.materialDefaultWaste !== null && input.materialDefaultWaste !== undefined) {
    const w = clamp(input.materialDefaultWaste, 0, 0.5);
    return { wastePct: round4(w), multiplier: round4(1 + w), wasteSource: 'item_override' };
  }
  if (
    input.isTile &&
    input.profile.tile_waste_factor_pct !== null &&
    input.profile.tile_waste_factor_pct !== undefined
  ) {
    const w = clamp(input.profile.tile_waste_factor_pct, 0, 0.5);
    return { wastePct: round4(w), multiplier: round4(1 + w), wasteSource: 'policy_tile_override' };
  }
  if (
    !input.isTile &&
    input.profile.standard_waste_factor_pct !== null &&
    input.profile.standard_waste_factor_pct !== undefined
  ) {
    const w = clamp(input.profile.standard_waste_factor_pct, 0, 0.5);
    return {
      wastePct: round4(w),
      multiplier: round4(1 + w),
      wasteSource: 'policy_standard_override',
    };
  }
  if (
    input.profile.waste_override_verified === true &&
    input.profile.default_waste_factor_pct !== null &&
    input.profile.default_waste_factor_pct !== undefined
  ) {
    const w = clamp(input.profile.default_waste_factor_pct, 0, 0.5);
    return {
      wastePct: round4(w),
      multiplier: round4(1 + w),
      wasteSource: 'policy_verified_override',
    };
  }
  const fallback = input.isTile ? DEFAULT_TILE_WASTE_PCT : DEFAULT_STANDARD_WASTE_PCT;
  return {
    wastePct: fallback,
    multiplier: round4(1 + fallback),
    wasteSource: input.isTile ? 'default_tile_1_15' : 'default_standard_1_10',
  };
}

export function resolvePropertyEraFromYear(
  year: number | null | undefined,
  fallbackEra?: PropertyEra | null,
): PropertyEra {
  if (typeof year === 'number' && Number.isInteger(year) && year >= 1700 && year <= 2100) {
    if (year < 1960) return 'pre_1960';
    if (year <= 1969) return '1960_1969';
    if (year <= 2000) return '1970_2000';
    return 'post_2000';
  }
  return fallbackEra ?? 'unknown';
}

export interface ContingencyPolicyInput {
  propertyAgeYear?: number | null;
  propertyEra?: PropertyEra | null;
  buildingType?: BuildingType | null;
  workScopeType?: WorkScopeType | null;
  includesMep?: boolean | null;
  riskSeverity?: 'low' | 'medium' | 'high' | 'critical' | null;
  modelRecommendedPct?: number | null;
  profileDefaultContingencyPct?: number | null;
  templateTradeType?: string | null;
  activeHazardCount?: number;
  hasTier1Hazard?: boolean;
}

/**
 * Deterministic VAL-COST-004 contingency policy resolver.
 * Precedence:
 *  1) Scope escalation: full_renovation > mep > wetroom_kitchen > cosmetic (cosmetic + includesMep -> mep)
 *  2) Age/era floor + building type (unknown never silently drops to modern 10%)
 *  3) Risk severity escalation
 *  4) Model recommendation can raise within [floor, 0.25], NEVER lower below mandatory floor.
 */
export function resolveContingencyPolicy(input: ContingencyPolicyInput): ContingencyPolicyResult {
  const resolvedEra = resolvePropertyEraFromYear(input.propertyAgeYear, input.propertyEra);
  const buildingType: BuildingType = input.buildingType ?? 'unknown';
  const isAgeUnknown = resolvedEra === 'unknown';
  const isBuildingTypeUnknown = buildingType === 'unknown';
  const includesMep = Boolean(input.includesMep);

  let inferredScope: WorkScopeType = 'wetroom_kitchen';
  if (input.templateTradeType) {
    const t = input.templateTradeType.toLowerCase();
    if (/el|vvs|plumbing|kloak|mep|wiring|heating/.test(t)) inferredScope = 'mep';
    else if (/bath|kitchen|wetroom/.test(t)) inferredScope = 'wetroom_kitchen';
    else if (/extension|renovation|roof/.test(t)) inferredScope = 'full_renovation';
    else if (/paint|maler|cosmetic/.test(t)) inferredScope = 'cosmetic';
  }

  const requestedScopeType = input.workScopeType ?? null;
  let effectiveScopeType: WorkScopeType = requestedScopeType ?? inferredScope;
  if (includesMep && effectiveScopeType === 'cosmetic') {
    effectiveScopeType = 'mep';
  }
  if (
    requestedScopeType === null &&
    includesMep &&
    effectiveScopeType === 'wetroom_kitchen'
  ) {
    effectiveScopeType = 'mep';
  }

  const hazardCount = input.activeHazardCount ?? 0;
  const riskSeverity: 'low' | 'medium' | 'high' | 'critical' =
    input.riskSeverity ??
    (input.hasTier1Hazard ? 'critical' : hazardCount >= 2 ? 'high' : hazardCount === 1 ? 'medium' : 'low');

  let mandatoryFloorPct = 0.15;
  let baseRecommendedPct = 0.15;
  let policyMaxPct = 0.20;

  if (resolvedEra === 'post_2000') {
    if (effectiveScopeType === 'cosmetic') {
      mandatoryFloorPct = 0.10;
      baseRecommendedPct = 0.10;
      policyMaxPct = 0.10;
    } else if (effectiveScopeType === 'wetroom_kitchen') {
      mandatoryFloorPct = 0.10;
      baseRecommendedPct = 0.12;
      policyMaxPct = 0.15;
    } else {
      mandatoryFloorPct = 0.15;
      baseRecommendedPct = 0.15;
      policyMaxPct = 0.20;
    }
  } else if (resolvedEra === '1970_2000') {
    if (effectiveScopeType === 'cosmetic') {
      mandatoryFloorPct = 0.10;
      baseRecommendedPct = 0.10;
      policyMaxPct = 0.10;
    } else if (effectiveScopeType === 'wetroom_kitchen') {
      mandatoryFloorPct = 0.15;
      baseRecommendedPct = buildingType === 'apartment' ? 0.18 : 0.15;
      policyMaxPct = 0.20;
    } else if (effectiveScopeType === 'mep') {
      mandatoryFloorPct = 0.20;
      baseRecommendedPct = 0.20;
      policyMaxPct = 0.22;
    } else {
      mandatoryFloorPct = 0.20;
      baseRecommendedPct = buildingType === 'apartment' ? 0.22 : 0.20;
      policyMaxPct = 0.25;
    }
  } else if (resolvedEra === '1960_1969') {
    if (effectiveScopeType === 'cosmetic') {
      mandatoryFloorPct = 0.10;
      baseRecommendedPct = 0.10;
      policyMaxPct = 0.15;
    } else if (effectiveScopeType === 'wetroom_kitchen') {
      mandatoryFloorPct = 0.18;
      baseRecommendedPct = 0.20;
      policyMaxPct = 0.22;
    } else {
      mandatoryFloorPct = 0.20;
      baseRecommendedPct = buildingType === 'apartment' || effectiveScopeType === 'full_renovation' ? 0.22 : 0.20;
      policyMaxPct = 0.25;
    }
  } else if (resolvedEra === 'pre_1960') {
    if (effectiveScopeType === 'cosmetic') {
      mandatoryFloorPct = 0.10;
      baseRecommendedPct = 0.10;
      policyMaxPct = 0.15;
    } else if (effectiveScopeType === 'full_renovation') {
      mandatoryFloorPct = 0.20;
      baseRecommendedPct = 0.25;
      policyMaxPct = 0.25;
    } else {
      mandatoryFloorPct = 0.20;
      baseRecommendedPct = buildingType === 'apartment' ? 0.25 : 0.22;
      policyMaxPct = 0.25;
    }
  } else {
    // Unknown age/era: conservative floor, never silently lowered to 10% modern cosmetic
    if (effectiveScopeType === 'cosmetic') {
      mandatoryFloorPct = 0.15;
      baseRecommendedPct = 0.15;
      policyMaxPct = 0.20;
    } else if (effectiveScopeType === 'wetroom_kitchen') {
      mandatoryFloorPct = 0.15;
      baseRecommendedPct = buildingType === 'apartment' ? 0.20 : 0.18;
      policyMaxPct = 0.22;
    } else {
      mandatoryFloorPct = 0.20;
      baseRecommendedPct = 0.22;
      policyMaxPct = 0.25;
    }
  }

  // Strict >= 20% floor whenever MEP (electrical / VVS) is involved in pre-2001 or unknown buildings
  if (includesMep && resolvedEra !== 'post_2000') {
    mandatoryFloorPct = Math.max(mandatoryFloorPct, 0.20);
    baseRecommendedPct = Math.max(baseRecommendedPct, 0.20);
    policyMaxPct = Math.max(policyMaxPct, 0.22);
  }

  // Risk severity escalation
  if (riskSeverity === 'high' || riskSeverity === 'critical') {
    if (effectiveScopeType !== 'cosmetic' || isAgeUnknown || hazardCount > 0) {
      baseRecommendedPct = Math.min(policyMaxPct, Math.max(baseRecommendedPct, mandatoryFloorPct + 0.05));
    }
  } else if (riskSeverity === 'medium') {
    if (resolvedEra === '1970_2000' && effectiveScopeType === 'wetroom_kitchen') {
      baseRecommendedPct = Math.min(policyMaxPct, Math.max(baseRecommendedPct, 0.18));
    }
  }

  const hasExplicitPolicyContext =
    input.propertyAgeYear !== null && input.propertyAgeYear !== undefined ||
    (input.propertyEra !== null && input.propertyEra !== undefined) ||
    requestedScopeType !== null ||
    input.includesMep !== null && input.includesMep !== undefined ||
    buildingType !== 'unknown';

  const legacyProfileFloor =
    !hasExplicitPolicyContext && input.profileDefaultContingencyPct != null
      ? input.profileDefaultContingencyPct
      : 0;

  const modelPct =
    input.modelRecommendedPct !== null && input.modelRecommendedPct !== undefined
      ? clamp(input.modelRecommendedPct, 0, 0.5)
      : null;
  const modelOverrideBlocked = modelPct !== null && modelPct < mandatoryFloorPct;

  const appliedContingencyPct = round2(
    clamp(
      Math.max(mandatoryFloorPct, baseRecommendedPct, legacyProfileFloor, modelPct ?? 0),
      mandatoryFloorPct,
      0.25,
    ),
  );

  const explicitUnknownFlags: string[] = [];
  if (isAgeUnknown) explicitUnknownFlags.push('property_age_unknown');
  if (isBuildingTypeUnknown) explicitUnknownFlags.push('building_type_unknown');
  if (requestedScopeType === null) explicitUnknownFlags.push('work_scope_inferred_from_template');

  const rationaleDa = isAgeUnknown
    ? `Byggeår ukendt – konservativ uforudset-buffer på ${Math.round(appliedContingencyPct * 100)}% (minimum ${Math.round(mandatoryFloorPct * 100)}%, aldrig nedjusteret til 10% nybyg).`
    : `Ejendomsårgang ${resolvedEra} (${buildingType}, ${effectiveScopeType}${includesMep ? ' inkl. VVS/El' : ''}) → ${Math.round(appliedContingencyPct * 100)}% buffer (gulv ${Math.round(mandatoryFloorPct * 100)}%).`;

  return {
    resolvedEra,
    propertyAgeYear: input.propertyAgeYear ?? null,
    buildingType,
    requestedScopeType,
    effectiveScopeType,
    includesMep,
    riskSeverity,
    mandatoryFloorPct: round2(mandatoryFloorPct),
    policyMinPct: round2(mandatoryFloorPct),
    policyMaxPct: round2(policyMaxPct),
    appliedContingencyPct,
    modelRecommendedPct: modelPct !== null ? round2(modelPct) : null,
    modelOverrideBlocked,
    isAgeUnknown,
    isBuildingTypeUnknown,
    explicitUnknownFlags,
    rationaleDa,
  };
}

export function normalizeMunicipalityName(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/\s+kommune$/i, '')
    .trim();
  if (
    clean === 'københavn' ||
    clean === 'kobenhavn' ||
    clean === 'copenhagen' ||
    clean === 'kbh'
  ) {
    return 'kobenhavn';
  }
  if (clean === 'frederiksberg') {
    return 'frederiksberg';
  }
  return clean;
}

/**
 * Deterministic VAL-COST-005 municipal access & street-use allowances.
 * Models verified Copenhagen & Frederiksberg schedules and flags unsupported municipalities explicitly
 * without ever inventing flat fees for unsupported cities.
 */
export function computeMunicipalAccessAllowances(input: {
  access: MunicipalAccessInput | null | undefined;
  siteDaysMin: number;
  siteDaysMax: number;
  billableHoursPerDay: number;
  vatRate: number;
  existingSubcontractorCodes?: Set<string>;
  fleetParkingIncludedExVatDkk?: number;
  verifiedHoistRateExVatDkk?: number | null;
  hasStructuralWallPermit?: boolean;
}): MunicipalAccessAllowanceResult {
  const access = input.access ?? null;
  const vatMult = 1 + input.vatRate;
  const existingSubs = input.existingSubcontractorCodes ?? new Set<string>();
  const unknownItems: string[] = [];

  const rawMuni = access?.municipality?.trim() || null;
  const canonical = normalizeMunicipalityName(rawMuni);
  const override = access?.municipalRateOverride ?? null;

  let status: MunicipalAccessAllowanceResult['status'] = 'not_specified';
  let requiresManualLookup = false;
  let parkingZone: MunicipalAccessAllowanceResult['parkingZone'] = access?.parkingZone ?? null;
  let parkingRateSource: string | null = null;
  let parkingCostIncVatDkk: DkkRange | null = null;
  let streetOccupancyRateDescription: string | null = null;
  let streetOccupancyCostIncVatDkk: DkkRange | null = null;
  let municipalPermitFeeIncVatDkk: DkkRange | null = null;
  let permitLeadDaysMin: number | null = null;
  let permitLeadDaysMax: number | null = null;
  let structuralPermitLeadDaysEstimate: number | null = null;

  const occM2 = Math.max(0, access?.streetOccupancyM2 ?? 0);
  const occDays = Math.max(0, access?.streetOccupancyDays ?? input.siteDaysMax);
  const hoursPerDay = clamp(input.billableHoursPerDay || 8, 1, 12);

  if (override && (override.streetOccupancyPerM2PerDayDkk != null || override.streetOccupancyPer15M2PerDayDkk != null || override.parkingPerHourDkk != null)) {
    status = 'tenant_override';
    permitLeadDaysMin = override.permitLeadDaysMin ?? null;
    permitLeadDaysMax = override.permitLeadDaysMax ?? null;
    if (occM2 > 0 && occDays > 0) {
      if (override.streetOccupancyPer15M2PerDayDkk != null) {
        const blocks = Math.ceil(occM2 / 15);
        const total = blocks * override.streetOccupancyPer15M2PerDayDkk * occDays;
        streetOccupancyCostIncVatDkk = makeRange(total, total);
        streetOccupancyRateDescription = `Lejer-takst: ${override.streetOccupancyPer15M2PerDayDkk} kr./dag pr. 15 m²`;
      } else if (override.streetOccupancyPerM2PerDayDkk != null) {
        const total = occM2 * override.streetOccupancyPerM2PerDayDkk * occDays;
        streetOccupancyCostIncVatDkk = makeRange(total, total);
        streetOccupancyRateDescription = `Lejer-takst: ${override.streetOccupancyPerM2PerDayDkk} kr./m²/dag`;
      }
    }
    if (override.parkingPerHourDkk != null && (input.fleetParkingIncludedExVatDkk ?? 0) === 0) {
      parkingCostIncVatDkk = makeRange(
        override.parkingPerHourDkk * hoursPerDay * input.siteDaysMin,
        override.parkingPerHourDkk * hoursPerDay * input.siteDaysMax,
      );
      parkingRateSource = 'tenant_municipal_override';
    }
    if (override.permitFeeDkk != null) {
      municipalPermitFeeIncVatDkk = makeRange(override.permitFeeDkk, override.permitFeeDkk);
    }
  } else if (canonical === 'kobenhavn') {
    status = 'verified_municipal_schedule';
    streetOccupancyRateDescription = 'Københavns Kommune: 0,49 kr./m²/dag (alle 7 dage/uge)';
    permitLeadDaysMin = 10;
    permitLeadDaysMax = 15;
    if (input.hasStructuralWallPermit || access?.requiresBuildingPermit) {
      structuralPermitLeadDaysEstimate = 90; // ~3 måneder gennemsnitlig byggetilladelse i Kbh
    }
    if (occM2 > 0 && occDays > 0) {
      const occCost = occM2 * 0.49 * occDays;
      streetOccupancyCostIncVatDkk = makeRange(occCost, occCost);
    }
    // Building permit fee in Copenhagen is 0 kr. since 2019
    if (access?.requiresBuildingPermit || input.hasStructuralWallPermit) {
      municipalPermitFeeIncVatDkk = makeRange(0, 0);
    }
    // Parking in Copenhagen (Red/Green 45, Blue 26, Yellow 17 kr./t)
    const zone = parkingZone ?? 'unknown';
    parkingZone = zone;
    if ((input.fleetParkingIncludedExVatDkk ?? 0) === 0) {
      const zoneRates: Record<string, [number, number]> = {
        red: [45, 45],
        green: [45, 45],
        blue: [26, 26],
        yellow: [17, 17],
        unknown: [17, 45],
      };
      const [rMin, rMax] = zoneRates[zone] ?? [17, 45];
      if (zone === 'unknown') {
        unknownItems.push('copenhagen_parking_zone');
      }
      parkingCostIncVatDkk = makeRange(
        rMin * hoursPerDay * input.siteDaysMin,
        rMax * hoursPerDay * input.siteDaysMax,
      );
      parkingRateSource = `kobenhavn_gadeparkering_${zone}`;
    }
  } else if (canonical === 'frederiksberg') {
    status = 'verified_municipal_schedule';
    streetOccupancyRateDescription = 'Frederiksberg Kommune: 75,00 kr./dag pr. påbegyndt 15 m² (5,00 kr./m²/dag)';
    permitLeadDaysMin = 7;
    permitLeadDaysMax = 14;
    if (input.hasStructuralWallPermit || access?.requiresBuildingPermit) {
      structuralPermitLeadDaysEstimate = 49; // ~7 uger gennemsnit på Frederiksberg
    }
    if (occM2 > 0 && occDays > 0) {
      const blocks = Math.ceil(occM2 / 15);
      const occCost = blocks * 75.0 * occDays;
      streetOccupancyCostIncVatDkk = makeRange(occCost, occCost);
    }
    // Frederiksberg building permit fee: 1,411 kr./hour
    if (access?.requiresBuildingPermit || input.hasStructuralWallPermit) {
      const permitHoursMin = access?.buildingPermitHoursEstimate ?? 4;
      const permitHoursMax = access?.buildingPermitHoursEstimate ?? 10;
      municipalPermitFeeIncVatDkk = makeRange(permitHoursMin * 1411, permitHoursMax * 1411);
    }
    // Frederiksberg parking: 10–27 kr./t (Københavner-licenser gælder ikke!)
    parkingZone = 'frederiksberg';
    if ((input.fleetParkingIncludedExVatDkk ?? 0) === 0) {
      parkingCostIncVatDkk = makeRange(
        10 * hoursPerDay * input.siteDaysMin,
        27 * hoursPerDay * input.siteDaysMax,
      );
      parkingRateSource = 'frederiksberg_gadeparkering';
    }
  } else if (canonical !== null) {
    // Unsupported municipality: NEVER invent a fake flat rate or fake lead time!
    status = 'unsupported_municipality';
    requiresManualLookup = true;
    unknownItems.push(
      'municipal_street_occupancy_rate',
      'municipal_parking_rate',
      'municipal_permit_fee_and_lead_time',
    );
  } else {
    status = 'not_specified';
    if (occM2 > 0) {
      requiresManualLookup = true;
      unknownItems.push('municipality_not_specified_for_street_occupancy');
    }
  }

  // Equipment allowances (scaffolding, hoist, chute, container, >1t waste sorting)
  const equipmentAllowances: MunicipalAccessAllowanceResult['equipmentAllowances'] = [];

  if (access?.requiresScaffolding) {
    if (existingSubs.has('stillads_tag') || existingSubs.has('stillads_facade')) {
      equipmentAllowances.push({
        kind: 'scaffolding',
        labelDa: 'Facadestillads (allerede inkluderet i grundtilbud)',
        triggered: true,
        deduplicatedFromBase: true,
        pricingStatus: 'deduplicated_in_base',
        incVatDkk: null,
        source: 'template_subcontractor_deduplicated',
        noteDa: 'Stillads indgår allerede i basisentreprisen og dobbelttælles ikke.',
      });
    } else if (access.scaffoldingAreaM2 && access.scaffoldingAreaM2 > 0) {
      const isFacade = access.scaffoldingKind !== 'roof';
      const setupIncVatPerM2 = isFacade ? 297.0 : 275.0;
      const dailyIncVatPerM2 = isFacade ? 2.75 : 2.42;
      const days = Math.max(1, access.scaffoldingDays ?? input.siteDaysMax);
      const total = access.scaffoldingAreaM2 * (setupIncVatPerM2 + dailyIncVatPerM2 * days);
      equipmentAllowances.push({
        kind: 'scaffolding',
        labelDa: `Facadestillads (${access.scaffoldingAreaM2} m² i ${days} dage inkl. moms)`,
        triggered: true,
        deduplicatedFromBase: false,
        pricingStatus: 'priced',
        incVatDkk: makeRange(total, total),
        source: 'dansk_byggeri_benchmark_2026',
        noteDa: `${setupIncVatPerM2} kr./m² opstilling/nedtagning + ${dailyIncVatPerM2} kr./m²/dag leje inkl. moms.`,
      });
    } else {
      unknownItems.push('scaffolding_facade_area_m2');
      equipmentAllowances.push({
        kind: 'scaffolding',
        labelDa: 'Facadestillads (facadeareal m² mangler)',
        triggered: true,
        deduplicatedFromBase: false,
        pricingStatus: 'unpriced_assessment_required',
        incVatDkk: null,
        source: 'dansk_byggeri_benchmark_2026',
        noteDa: 'Kræver opmåling af facadeareal (m²), før stilladspris (275–297 kr./m² + leje) beregnes.',
      });
    }
  }

  if (access?.requiresChute) {
    const heightLm =
      access.chuteHeightLm && access.chuteHeightLm > 0
        ? access.chuteHeightLm
        : access.floorNumber && access.floorNumber >= 2
          ? access.floorNumber * 3.0
          : null;
    if (heightLm !== null) {
      const days = Math.max(1, access.chuteDays ?? input.siteDaysMax);
      const minIncVat = heightLm * (240 + 9 * days);
      const maxIncVat = heightLm * (264 + 10 * days);
      equipmentAllowances.push({
        kind: 'chute',
        labelDa: `Nedfaldsskakt (${heightLm} lbm i ${days} dage inkl. moms)`,
        triggered: true,
        deduplicatedFromBase: false,
        pricingStatus: 'priced',
        incVatDkk: makeRange(minIncVat, maxIncVat),
        source: 'dansk_byggeri_benchmark_2026',
        noteDa: '240–264 kr./lbm montage + 9–10 kr./lbm/dag inkl. moms.',
      });
    } else {
      unknownItems.push('chute_height_lm');
      equipmentAllowances.push({
        kind: 'chute',
        labelDa: 'Nedfaldsskakt (etagehøjde/lbm ukendt)',
        triggered: true,
        deduplicatedFromBase: false,
        pricingStatus: 'unpriced_assessment_required',
        incVatDkk: null,
        source: 'dansk_byggeri_benchmark_2026',
        noteDa: 'Angiv etage eller højde i lbm for skakt-kalkulation.',
      });
    }
  }

  const narrowStairTriggered =
    (access?.stairWidthCm != null && access.stairWidthCm < 85) ||
    (access?.hasElevator === false && (access?.floorNumber ?? 0) >= 2);
  const hoistNeeded = Boolean(access?.requiresHoist || (narrowStairTriggered && !access?.manualHaulWorkaroundAccepted));

  if (hoistNeeded) {
    if (input.verifiedHoistRateExVatDkk != null && input.verifiedHoistRateExVatDkk > 0) {
      const days = Math.max(1, access?.hoistDays ?? input.siteDaysMax);
      const hoistIncVat = input.verifiedHoistRateExVatDkk * days * vatMult;
      equipmentAllowances.push({
        kind: 'hoist',
        labelDa: `Udvendig materialehejs (${days} dage)`,
        triggered: true,
        deduplicatedFromBase: false,
        pricingStatus: 'priced',
        incVatDkk: makeRange(hoistIncVat, hoistIncVat),
        source: 'tenant_subcontractor_rate',
        noteDa: 'Udløst pga. trappeadgang / manglende elevator.',
      });
    } else {
      unknownItems.push('material_hoist_quote');
      equipmentAllowances.push({
        kind: 'hoist',
        labelDa: 'Udvendig materialehejs (kræver leverandørtilbud)',
        triggered: true,
        deduplicatedFromBase: false,
        pricingStatus: 'unpriced_assessment_required',
        incVatDkk: null,
        source: 'ergonomic_access_gate',
        noteDa:
          'Smal trappe (<85 cm) eller manglende elevator på etage: manuel opbæring frarådes/blokeres indtil hejs eller kvalificeret alternativ er prissat.',
      });
    }
  }

  if (access?.requiresContainer) {
    if (existingSubs.has('affald_container')) {
      equipmentAllowances.push({
        kind: 'container',
        labelDa: 'Affaldscontainer (inkluderet i grundtilbud)',
        triggered: true,
        deduplicatedFromBase: true,
        pricingStatus: 'deduplicated_in_base',
        incVatDkk: null,
        source: 'template_subcontractor_deduplicated',
        noteDa: 'Basiscontainer er allerede prissat under entreprise-underentreprenører.',
      });
    } else {
      const kind = access.containerKind ?? 'combustible';
      const rates: Record<string, [number, number]> = {
        clean_masonry: [2983, 3699],
        combustible: [4599, 4799],
        gypsum_insulation: [4799, 5599],
      };
      const [cMin, cMax] = rates[kind] ?? [4599, 4799];
      const extraDays = Math.max(0, (access.containerDays ?? input.siteDaysMax) - 10);
      const dayFeeMin = extraDays * 55;
      const dayFeeMax = extraDays * 56.25;
      equipmentAllowances.push({
        kind: 'container',
        labelDa: `Affaldscontainer (${kind}, inkl. 10 hverdage + ${extraDays} ekstra døgn)`,
        triggered: true,
        deduplicatedFromBase: false,
        pricingStatus: 'priced',
        incVatDkk: makeRange(cMin + dayFeeMin, cMax + dayFeeMax),
        source: 'dansk_byggeri_benchmark_2026',
        noteDa: 'Inkl. levering/afhentning og standardfraktion; overvægt afregnes pr. ton.',
      });
    }
  }

  if (access?.estimatedWasteKg != null && access.estimatedWasteKg > 1000) {
    // > 1 ton (1001 kg+) triggers mandatory waste sorting & 14-day municipal affaldsanmeldelse
    const extraTonnes = Math.max(0, (access.estimatedWasteKg - 1000) / 1000);
    const sortingMin = 2495 + extraTonnes * 1375;
    const sortingMax = 4500 + extraTonnes * 1500;
    equipmentAllowances.push({
      kind: 'waste_sorting_over_1t',
      labelDa: `Lovpligtig kildesortering & kommunal affaldsanmeldelse (>1 ton: ${Math.round(access.estimatedWasteKg)} kg)`,
      triggered: true,
      deduplicatedFromBase: false,
      pricingStatus: 'priced',
      incVatDkk: makeRange(sortingMin, sortingMax),
      source: 'dansk_byggeri_benchmark_2026',
      noteDa: 'Affaldsmængde >1 ton udløser miljøscreening/anmeldelse min. 14 dage før opstart samt kildesortering.',
    });
  }

  let totalPriced: DkkRange = { min: 0, mid: 0, max: 0 };
  if (streetOccupancyCostIncVatDkk) totalPriced = addRanges(totalPriced, streetOccupancyCostIncVatDkk);
  if (parkingCostIncVatDkk) totalPriced = addRanges(totalPriced, parkingCostIncVatDkk);
  if (municipalPermitFeeIncVatDkk) totalPriced = addRanges(totalPriced, municipalPermitFeeIncVatDkk);
  for (const eq of equipmentAllowances) {
    if (eq.pricingStatus === 'priced' && eq.incVatDkk) {
      totalPriced = addRanges(totalPriced, eq.incVatDkk);
    }
  }

  return {
    municipalityInput: rawMuni,
    canonicalMunicipality: canonical,
    status,
    requiresManualLookup,
    unknownItems,
    parkingZone,
    parkingRateSource,
    parkingCostIncVatDkk,
    streetOccupancyRateDescription,
    streetOccupancyCostIncVatDkk,
    municipalPermitFeeIncVatDkk,
    permitLeadDaysMin,
    permitLeadDaysMax,
    structuralPermitLeadDaysEstimate,
    equipmentAllowances,
    totalPricedAccessIncVatDkk: totalPriced,
  };
}

interface CanonicalHazardSpec {
  canonicalDefect: string;
  labelDa: string;
  regulatoryTier: RegulatoryTier;
  minIncVatDkk: number | null;
  maxIncVatDkk: number | null;
  perM2MinIncVatDkk?: number;
  perM2MaxIncVatDkk?: number;
  perLmMinIncVatDkk?: number;
  perLmMaxIncVatDkk?: number;
  unitRateDescription?: string;
  extraDays: number;
  permitLeadDaysEstimate: number | null;
  stopWorkRequired: boolean;
  insuranceNotificationRequired: boolean;
  requiresAuthorizedTrade: string | null;
  hazmatGroup?: string;
  overlappingTemplateKeys: string[];
  noteDa: string;
}

const CANONICAL_HAZARD_SPECS: Record<string, CanonicalHazardSpec> = {
  asbestos: {
    canonicalDefect: 'asbestos',
    labelDa: 'Skjult asbest (fliseklæb, rørisolering, eternit)',
    regulatoryTier: 'tier_2_authorization_gate',
    minIncVatDkk: 12000,
    maxIncVatDkk: 25000,
    extraDays: 8,
    permitLeadDaysEstimate: 14,
    stopWorkRequired: false,
    insuranceNotificationRequired: false,
    requiresAuthorizedTrade: 'Autoriseret asbestvirksomhed (BEK nr. 1002 / Lov nr. 629)',
    overlappingTemplateKeys: ['asbestos_abatement'],
    noteDa: 'Kræver autoriseret asbestfirma, AT-anmeldelse (min. 3 dage) og akkrediteret prøve (5 hverdage).',
  },
  lead: {
    canonicalDefect: 'lead',
    labelDa: 'Blymaling / blyholdige lag eller rør',
    regulatoryTier: 'tier_2_authorization_gate',
    minIncVatDkk: null,
    maxIncVatDkk: null,
    perM2MinIncVatDkk: 600,
    perM2MaxIncVatDkk: 700,
    unitRateDescription: '600–700 kr./m² inkl. moms (blysanering) + 1.500 kr./ton farligt affald',
    extraDays: 5,
    permitLeadDaysEstimate: 14,
    stopWorkRequired: false,
    insuranceNotificationRequired: false,
    requiresAuthorizedTrade: 'Miljøsanitør / farligt affald',
    hazmatGroup: 'env_hazmat_screening',
    overlappingTemplateKeys: [],
    noteDa: 'Uafhængig blydetektion; kræver miljøscreening og kommunal affaldsanmeldelse (14 dage).',
  },
  pcb: {
    canonicalDefect: 'pcb',
    labelDa: 'PCB i fuger, maling eller termoruder (1950–1977)',
    regulatoryTier: 'tier_2_authorization_gate',
    minIncVatDkk: null,
    maxIncVatDkk: null,
    unitRateDescription: '1.500 kr./ton farligt affald + akkrediteret PCB-sanering (tilbud efter prøve)',
    extraDays: 5,
    permitLeadDaysEstimate: 14,
    stopWorkRequired: false,
    insuranceNotificationRequired: false,
    requiresAuthorizedTrade: 'Autoriseret miljøsanitør (PCB)',
    hazmatGroup: 'env_hazmat_screening',
    overlappingTemplateKeys: [],
    noteDa: 'Uafhængig PCB-detektion; må ikke spredes til nabomaterialer. Kræver lab-prøve (2–3 dage) og 14 dages affaldsanmeldelse.',
  },
  pah: {
    canonicalDefect: 'pah',
    labelDa: 'PAH (tjærepap, sort gulvlim eller bitumen)',
    regulatoryTier: 'tier_2_authorization_gate',
    minIncVatDkk: null,
    maxIncVatDkk: null,
    unitRateDescription: '1.500 kr./ton deponi/farligt affald + specialsanering efter lab-analyse',
    extraDays: 5,
    permitLeadDaysEstimate: 14,
    stopWorkRequired: false,
    insuranceNotificationRequired: false,
    requiresAuthorizedTrade: 'Miljøsanitør (PAH)',
    hazmatGroup: 'env_hazmat_screening',
    overlappingTemplateKeys: [],
    noteDa: 'Uafhængig PAH-detektion; kræver miljøscreening, lab-test og affaldsanmeldelse (14 dage).',
  },
  structural_dry_rot: {
    canonicalDefect: 'structural_dry_rot',
    labelDa: 'Mistanke om ægte hussvamp (Serpula lacrymans)',
    regulatoryTier: 'tier_1_stop_work',
    minIncVatDkk: 150000,
    maxIncVatDkk: 400000,
    extraDays: 21,
    permitLeadDaysEstimate: null,
    stopWorkRequired: true,
    insuranceNotificationRequired: true,
    requiresAuthorizedTrade: 'Svampekyndig rådgiver & akkrediteret laboratorium',
    overlappingTemplateKeys: [],
    noteDa: 'TIER 1 ARBEJDSSTOP: Beklæd eller fjern intet før svampe-/ejerskifteforsikring er anmeldt og lab-prøve bekræfter art.',
  },
  uneven_joists: {
    canonicalDefect: 'uneven_joists',
    labelDa: 'Skæve eller underdimensionerede træbjælkelag',
    regulatoryTier: 'tier_2_authorization_gate',
    minIncVatDkk: 5000,
    maxIncVatDkk: 8500,
    perM2MinIncVatDkk: 1200,
    perM2MaxIncVatDkk: 1500,
    unitRateDescription: 'Statisk vurdering 5.000–8.500 kr. + nye strøer/undergulv 1.200–1.500 kr./m² inkl. moms',
    extraDays: 7,
    permitLeadDaysEstimate: 10,
    stopWorkRequired: false,
    insuranceNotificationRequired: false,
    requiresAuthorizedTrade: 'Rådgivende ingeniør & tømrer',
    overlappingTemplateKeys: ['subfloor_prep', 'uneven_subfloor'],
    noteDa: 'Kræver statisk eftervisning ved øget gulvlast over ældre træbjælkelag.',
  },
  apartment_structural_wall: {
    canonicalDefect: 'apartment_structural_wall',
    labelDa: 'Bærende/stabiliserende væg i etageejendom (KK2 & byggetilladelse)',
    regulatoryTier: 'tier_2_authorization_gate',
    minIncVatDkk: 88745,
    maxIncVatDkk: 113745,
    extraDays: 10,
    permitLeadDaysEstimate: 90,
    stopWorkRequired: false,
    insuranceNotificationRequired: false,
    requiresAuthorizedTrade: 'Certificeret statiker (KK2, ~32.495 kr.) + murer/tømrer',
    overlappingTemplateKeys: ['load_bearing_beam'],
    noteDa: 'Video kan aldrig frikende væg: kræver originale tegninger, certificeret statiker (SBi 271) og ca. 3 måneders planlægningstid til byggetilladelse.',
  },
  cast_iron_risers: {
    canonicalDefect: 'cast_iron_risers',
    labelDa: 'Tærede støbejernsfaldstammer, galvaniserede rør & gulvafløb',
    regulatoryTier: 'tier_2_authorization_gate',
    minIncVatDkk: 15000,
    maxIncVatDkk: 60000,
    extraDays: 5,
    permitLeadDaysEstimate: null,
    stopWorkRequired: false,
    insuranceNotificationRequired: false,
    requiresAuthorizedTrade: 'Autoriseret VVS-installatør (ofte foreningsansvar)',
    overlappingTemplateKeys: ['relocate_plumbing'],
    noteDa: 'Kræver autoriseret VVS og koordinering med ejer-/andelsforening samt evt. underbo.',
  },
  cloth_wiring: {
    canonicalDefect: 'cloth_wiring',
    labelDa: 'Gamle stofledninger, manglende jord (PE) eller ulovlige el-samlinger',
    regulatoryTier: 'tier_2_authorization_gate',
    minIncVatDkk: 25000,
    maxIncVatDkk: 150000,
    extraDays: 7,
    permitLeadDaysEstimate: null,
    stopWorkRequired: false,
    insuranceNotificationRequired: false,
    requiresAuthorizedTrade: 'Autoriseret el-installatør (Erhvervsstyrelsen)',
    overlappingTemplateKeys: ['legacy_wiring'],
    noteDa: 'Må ikke genindbygges; ældre jordstikdåser før 1975 kræver VERIFY_PE_CONTINUITY_AUTHORIZED_EL.',
  },
  sewer_subslab: {
    canonicalDefect: 'sewer_subslab',
    labelDa: 'Kloakskader & manglende kapillarbrydende lag under terrændæk',
    regulatoryTier: 'tier_2_authorization_gate',
    minIncVatDkk: 1500,
    maxIncVatDkk: 5000,
    perLmMinIncVatDkk: 1000,
    perLmMaxIncVatDkk: 2400,
    unitRateDescription: 'TV-inspektion 1.500–5.000 kr. + strømpeforing 1.000–2.400 kr./lbm (eller terrændæk 2.750–4.000 kr./m²)',
    extraDays: 5,
    permitLeadDaysEstimate: null,
    stopWorkRequired: false,
    insuranceNotificationRequired: false,
    requiresAuthorizedTrade: 'Autoriseret kloakmester',
    overlappingTemplateKeys: ['poor_soil_piling'],
    noteDa: 'Inkluderer obligatorisk TV-inspektion af kloak; opgravning/strømpeforing og byzone-jordprøver prissættes efter måling.',
  },
};

const HAZARD_ALIAS_TO_CANONICAL: Record<string, string> = {
  asbestos: 'asbestos',
  asbestos_abatement: 'asbestos',
  asbestos_suspect: 'asbestos',
  asbest: 'asbestos',
  lead: 'lead',
  lead_paint: 'lead',
  lead_pipes: 'lead',
  bly: 'lead',
  blymaling: 'lead',
  pcb: 'pcb',
  pcb_sealant: 'pcb',
  pcb_fuger: 'pcb',
  pah: 'pah',
  pah_tar: 'pah',
  tjaerepap: 'pah',
  structural_dry_rot: 'structural_dry_rot',
  dry_rot: 'structural_dry_rot',
  aegte_hussvamp: 'structural_dry_rot',
  hussvamp: 'structural_dry_rot',
  serpula_lacrymans: 'structural_dry_rot',
  uneven_joists: 'uneven_joists',
  uneven_subfloor: 'uneven_joists',
  subfloor_prep: 'uneven_joists',
  skaeve_bjaelkelag: 'uneven_joists',
  apartment_structural_wall: 'apartment_structural_wall',
  load_bearing_beam: 'apartment_structural_wall',
  load_bearing_wall: 'apartment_structural_wall',
  baerende_vaeg: 'apartment_structural_wall',
  cast_iron_risers: 'cast_iron_risers',
  relocate_plumbing: 'cast_iron_risers',
  faldstamme: 'cast_iron_risers',
  cloth_wiring: 'cloth_wiring',
  legacy_wiring: 'cloth_wiring',
  stofledninger: 'cloth_wiring',
  missing_pe_continuity: 'cloth_wiring',
  sewer_subslab: 'sewer_subslab',
  kloak_subslab: 'sewer_subslab',
  poor_soil_piling: 'sewer_subslab',
};

export function evaluateHiddenDefectAdders(input: {
  activeRiskKeys: string[];
  buildingType: BuildingType;
  municipalityCanonical: string | null;
  templateRiskAdders: TradeTemplateRecord['risk_adders'];
  vatMultiplier: number;
  affectedAreasByHazard?: Record<string, number> | null;
  hasPre1990AsbestosGate?: boolean;
  hasApartmentWallGate?: boolean;
  hasDryRotGate?: boolean;
  hasClothWiringGate?: boolean;
}): {
  assessments: HiddenDefectAssessment[];
  hazmatScreeningTriggered: boolean;
  hazmatScreeningRangeIncVat: DkkRange | null;
  suppressedTemplateKeys: Set<string>;
} {
  const triggeredCanonicalOrder: string[] = [];
  const seenCanonical = new Set<string>();
  const addCanonical = (c: string) => {
    if (!seenCanonical.has(c)) {
      seenCanonical.add(c);
      triggeredCanonicalOrder.push(c);
    }
  };

  for (const rawKey of input.activeRiskKeys) {
    const norm = rawKey.trim().toLowerCase();
    const mapped = HAZARD_ALIAS_TO_CANONICAL[norm];
    if (mapped) addCanonical(mapped);
  }
  if (input.hasPre1990AsbestosGate) addCanonical('asbestos');
  if (input.hasApartmentWallGate) addCanonical('apartment_structural_wall');
  if (input.hasDryRotGate) addCanonical('structural_dry_rot');
  if (input.hasClothWiringGate) addCanonical('cloth_wiring');

  const templateMap = new Map(input.templateRiskAdders.map((r) => [r.key, r]));
  const suppressedTemplateKeys = new Set<string>();
  const assessments: HiddenDefectAssessment[] = [];
  let hazmatScreeningTriggered = false;

  for (const canonicalKey of triggeredCanonicalOrder) {
    const spec = CANONICAL_HAZARD_SPECS[canonicalKey];
    if (!spec) continue;

    if (spec.hazmatGroup === 'env_hazmat_screening') {
      hazmatScreeningTriggered = true;
    }

    // Check if an overlapping template adder should be preferred or superseded
    let matchingTemplateKey: string | null = null;
    for (const tk of spec.overlappingTemplateKeys) {
      if (templateMap.has(tk)) {
        matchingTemplateKey = tk;
        break;
      }
    }

    // Tier 1 structural dry rot supersedes generic template hidden_moisture_rot to prevent double-counting
    if (canonicalKey === 'structural_dry_rot' && templateMap.has('hidden_moisture_rot')) {
      suppressedTemplateKeys.add('hidden_moisture_rot');
    }

    // Special handling: Apartment structural wall KK2 overrides generic load_bearing_beam when building is apartment/unknown;
    // for villa, KK1 (35,000–70,500 kr. inc VAT) applies if apartment_structural_wall wasn't explicitly forced.
    if (canonicalKey === 'apartment_structural_wall') {
      const explicitApartmentWall =
        input.activeRiskKeys.includes('apartment_structural_wall') ||
        input.buildingType === 'apartment' ||
        input.buildingType === 'unknown';
      const permitEst =
        input.municipalityCanonical === 'frederiksberg'
          ? 49
          : spec.permitLeadDaysEstimate;

      if (matchingTemplateKey) {
        suppressedTemplateKeys.add(matchingTemplateKey);
      }

      if (explicitApartmentWall) {
        assessments.push({
          key: canonicalKey,
          canonicalDefect: spec.canonicalDefect,
          labelDa: spec.labelDa,
          detected: true,
          regulatoryTier: spec.regulatoryTier,
          pricingStatus: 'priced',
          deduplicatedGroup: null,
          incVatDkk: makeRange(spec.minIncVatDkk!, spec.maxIncVatDkk!),
          unitRateDescription: null,
          extraDays: spec.extraDays,
          permitLeadDaysEstimate: permitEst,
          stopWorkRequired: false,
          insuranceNotificationRequired: false,
          requiresAuthorizedTrade: spec.requiresAuthorizedTrade,
          source: 'dansk_byggeri_benchmark_2026_kk2',
          noteDa: spec.noteDa,
        });
      } else {
        assessments.push({
          key: 'villa_structural_wall',
          canonicalDefect: spec.canonicalDefect,
          labelDa: 'Bærende væg i enfamiliehus (KK1 statik & stålbjælke)',
          detected: true,
          regulatoryTier: 'tier_2_authorization_gate',
          pricingStatus: 'priced',
          deduplicatedGroup: null,
          incVatDkk: makeRange(35000, 70500),
          unitRateDescription: null,
          extraDays: 14,
          permitLeadDaysEstimate: 14,
          stopWorkRequired: false,
          insuranceNotificationRequired: false,
          requiresAuthorizedTrade: 'Rådgivende ingeniør (KK1 statik 5.400–8.000 kr.)',
          source: 'dansk_byggeri_benchmark_2026_kk1',
          noteDa: 'Enfamiliehus (KK1): kræver statisk beregning (5,4–8 t.kr.) og stålbjælke, men typisk ikke certificeret statiker.',
        });
      }
      continue;
    }

    if (matchingTemplateKey && spec.minIncVatDkk !== null) {
      const tpl = templateMap.get(matchingTemplateKey)!;
      suppressedTemplateKeys.add(matchingTemplateKey);
      assessments.push({
        key: canonicalKey,
        canonicalDefect: spec.canonicalDefect,
        labelDa: tpl.label_da,
        detected: true,
        regulatoryTier: spec.regulatoryTier,
        pricingStatus: 'priced',
        deduplicatedGroup: null,
        incVatDkk: makeRange(tpl.min_ex_vat_dkk * input.vatMultiplier, tpl.max_ex_vat_dkk * input.vatMultiplier),
        unitRateDescription: null,
        extraDays: tpl.extra_days,
        permitLeadDaysEstimate: spec.permitLeadDaysEstimate,
        stopWorkRequired: spec.stopWorkRequired,
        insuranceNotificationRequired: spec.insuranceNotificationRequired,
        requiresAuthorizedTrade: spec.requiresAuthorizedTrade,
        source: `template_risk_adder:${tpl.key}`,
        noteDa: spec.noteDa,
      });
      continue;
    }

    const areaM2 = input.affectedAreasByHazard?.[canonicalKey] ?? null;
    if (canonicalKey === 'lead') {
      if (areaM2 != null && areaM2 > 0) {
        assessments.push({
          key: 'lead',
          canonicalDefect: 'lead',
          labelDa: spec.labelDa,
          detected: true,
          regulatoryTier: spec.regulatoryTier,
          pricingStatus: 'priced',
          deduplicatedGroup: spec.hazmatGroup ?? null,
          incVatDkk: makeRange(600 * areaM2, 700 * areaM2),
          unitRateDescription: spec.unitRateDescription ?? null,
          extraDays: spec.extraDays,
          permitLeadDaysEstimate: spec.permitLeadDaysEstimate,
          stopWorkRequired: false,
          insuranceNotificationRequired: false,
          requiresAuthorizedTrade: spec.requiresAuthorizedTrade,
          source: 'dansk_byggeri_benchmark_2026',
          noteDa: spec.noteDa,
        });
      } else {
        assessments.push({
          key: 'lead',
          canonicalDefect: 'lead',
          labelDa: spec.labelDa,
          detected: true,
          regulatoryTier: spec.regulatoryTier,
          pricingStatus: 'unit_rate_pending_measurement',
          deduplicatedGroup: spec.hazmatGroup ?? null,
          incVatDkk: null,
          unitRateDescription: spec.unitRateDescription ?? null,
          extraDays: spec.extraDays,
          permitLeadDaysEstimate: spec.permitLeadDaysEstimate,
          stopWorkRequired: false,
          insuranceNotificationRequired: false,
          requiresAuthorizedTrade: spec.requiresAuthorizedTrade,
          source: 'dansk_byggeri_benchmark_2026',
          noteDa: spec.noteDa,
        });
      }
      continue;
    }

    if (canonicalKey === 'pcb' || canonicalKey === 'pah') {
      assessments.push({
        key: canonicalKey,
        canonicalDefect: spec.canonicalDefect,
        labelDa: spec.labelDa,
        detected: true,
        regulatoryTier: spec.regulatoryTier,
        pricingStatus: 'unpriced_assessment_required',
        deduplicatedGroup: spec.hazmatGroup ?? null,
        incVatDkk: null,
        unitRateDescription: spec.unitRateDescription ?? null,
        extraDays: spec.extraDays,
        permitLeadDaysEstimate: spec.permitLeadDaysEstimate,
        stopWorkRequired: false,
        insuranceNotificationRequired: false,
        requiresAuthorizedTrade: spec.requiresAuthorizedTrade,
        source: 'dansk_byggeri_benchmark_2026',
        noteDa: spec.noteDa,
      });
      continue;
    }

    if (canonicalKey === 'uneven_joists' && areaM2 != null && areaM2 > 0) {
      if (matchingTemplateKey) suppressedTemplateKeys.add(matchingTemplateKey);
      assessments.push({
        key: 'uneven_joists',
        canonicalDefect: 'uneven_joists',
        labelDa: `${spec.labelDa} (${areaM2} m²)`,
        detected: true,
        regulatoryTier: spec.regulatoryTier,
        pricingStatus: 'priced',
        deduplicatedGroup: null,
        incVatDkk: makeRange(5000 + 1200 * areaM2, 8500 + 1500 * areaM2),
        unitRateDescription: spec.unitRateDescription ?? null,
        extraDays: spec.extraDays,
        permitLeadDaysEstimate: spec.permitLeadDaysEstimate,
        stopWorkRequired: false,
        insuranceNotificationRequired: false,
        requiresAuthorizedTrade: spec.requiresAuthorizedTrade,
        source: 'dansk_byggeri_benchmark_2026',
        noteDa: spec.noteDa,
      });
      continue;
    }

    if (spec.minIncVatDkk !== null && spec.maxIncVatDkk !== null) {
      if (matchingTemplateKey) suppressedTemplateKeys.add(matchingTemplateKey);
      assessments.push({
        key: canonicalKey,
        canonicalDefect: spec.canonicalDefect,
        labelDa: spec.labelDa,
        detected: true,
        regulatoryTier: spec.regulatoryTier,
        pricingStatus: 'priced',
        deduplicatedGroup: null,
        incVatDkk: makeRange(spec.minIncVatDkk, spec.maxIncVatDkk),
        unitRateDescription: spec.unitRateDescription ?? null,
        extraDays: spec.extraDays,
        permitLeadDaysEstimate: spec.permitLeadDaysEstimate,
        stopWorkRequired: spec.stopWorkRequired,
        insuranceNotificationRequired: spec.insuranceNotificationRequired,
        requiresAuthorizedTrade: spec.requiresAuthorizedTrade,
        source: 'dansk_byggeri_benchmark_2026',
        noteDa: spec.noteDa,
      });
    }
  }

  const hazmatScreeningRangeIncVat = hazmatScreeningTriggered ? makeRange(2495, 12000) : null;

  return {
    assessments,
    hazmatScreeningTriggered,
    hazmatScreeningRangeIncVat,
    suppressedTemplateKeys,
  };
}

export function evaluateMediaAccessAndSafetyGates(input: {
  video: VideoInspectionResult | null;
  resolvedEra: PropertyEra;
  buildingType: BuildingType;
  access: MunicipalAccessInput | null | undefined;
  activeRiskKeys: string[];
}): SafetyGateItem[] {
  const gates: SafetyGateItem[] = [];
  const existingCodes = new Set(input.video?.safety_gates ?? []);
  const riskSet = new Set(input.activeRiskKeys.map((k) => k.toLowerCase()));

  const needsAsbestosGate =
    existingCodes.has('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY') ||
    input.video?.pre_1990_surface_unverified === true ||
    riskSet.has('asbestos') ||
    riskSet.has('asbestos_abatement') ||
    riskSet.has('asbestos_suspect');

  if (needsAsbestosGate) {
    gates.push({
      code: 'ASBESTOS_SUSPECT_LAB_TEST_MANDATORY',
      status: 'blocked',
      severity: 'tier_2_authorization_gate',
      messageDa:
        'Præ-1990 overflade/materiale kan ikke frikendes visuelt eller ved OCR alene. Akkrediteret asbestprøve (660–1.500 kr.) og evt. autoriseret sanering er påkrævet.',
      blocksAutomatedQuoteExecution: true,
      blocksManualStairHaul: false,
      requiredActionDa: 'Indsend DANAK-akkrediteret asbestanalyse eller autoriseret saneringsplan.',
    });
  }

  const needsWallGate =
    existingCodes.has('APARTMENT_STRUCTURAL_DRAWING_AND_STATIKER_REQUIRED') ||
    (input.buildingType === 'apartment' &&
      (input.video?.proposed_wall_removal === true ||
        riskSet.has('apartment_structural_wall') ||
        riskSet.has('load_bearing_beam')));

  if (needsWallGate) {
    gates.push({
      code: 'APARTMENT_STRUCTURAL_DRAWING_AND_STATIKER_REQUIRED',
      status: 'blocked',
      severity: 'tier_2_authorization_gate',
      messageDa:
        'Indgreb i væg i etageejendom kan aldrig godkendes ud fra video alene. Kræver originale konstruktionstegninger, certificeret statiker (KK2) og byggetilladelse (~3 mdr. i Kbh).',
      blocksAutomatedQuoteExecution: true,
      blocksManualStairHaul: false,
      requiredActionDa: 'Fremskaf bygningstegninger (Weblager/Filarkiv) og certificeret statiker-erklæring.',
    });
  }

  const needsPeGate =
    existingCodes.has('VERIFY_PE_CONTINUITY_AUTHORIZED_EL') ||
    input.video?.pre_1975_grounded_socket_unverified === true ||
    riskSet.has('missing_pe_continuity');

  if (needsPeGate) {
    gates.push({
      code: 'VERIFY_PE_CONTINUITY_AUTHORIZED_EL',
      status: 'assessment_required',
      severity: 'tier_2_authorization_gate',
      messageDa:
        'Stikkontakt med jordben i præ-1975 bolig kan ikke antages at have aktiv jordforbindelse ud fra dækslet alene.',
      blocksAutomatedQuoteExecution: false,
      blocksManualStairHaul: false,
      requiredActionDa: 'Autoriseret el-installatør skal måle og dokumentere virksom beskyttelsesleder (PE).',
    });
  }

  const needsDryRotGate =
    existingCodes.has('DRY_ROT_STOP_WORK_INSURANCE_GATE') ||
    input.video?.dry_rot_suspected === true ||
    riskSet.has('structural_dry_rot') ||
    riskSet.has('dry_rot') ||
    riskSet.has('aegte_hussvamp');

  if (needsDryRotGate) {
    gates.push({
      code: 'DRY_ROT_STOP_WORK_INSURANCE_GATE',
      status: 'blocked',
      severity: 'tier_1_stop_work',
      messageDa:
        'TIER 1 ARBEJDSSTOP: Mistanke om ægte hussvamp (art kan ikke bekræftes via video alene). Undlad at nedbryde eller tildække området, og anmeld til svampe-/ejerskifteforsikring straks.',
      blocksAutomatedQuoteExecution: true,
      blocksManualStairHaul: false,
      requiredActionDa: 'Anmeld til forsikringsselskab og afvent akkrediteret laboratorieanalyse.',
    });
  }

  const stairWidth = input.access?.stairWidthCm ?? input.video?.stair_width_cm ?? null;
  const hasElevator = input.access?.hasElevator ?? input.video?.has_elevator ?? null;
  const floorNumber = input.access?.floorNumber ?? input.video?.floor_number ?? null;
  const manualWorkaroundAccepted = Boolean(input.access?.manualHaulWorkaroundAccepted);
  const narrowStairUnsafe =
    (stairWidth !== null && stairWidth < 85) ||
    (hasElevator === false && floorNumber !== null && floorNumber >= 2);

  if (existingCodes.has('NARROW_STAIR_MANUAL_HAUL_BLOCKED') || narrowStairUnsafe) {
    gates.push({
      code: 'NARROW_STAIR_MANUAL_HAUL_BLOCKED',
      status: manualWorkaroundAccepted ? 'cleared_by_verified_evidence' : 'blocked',
      severity: 'tier_2_authorization_gate',
      messageDa: manualWorkaroundAccepted
        ? 'Adgangsvurdering gennemført og kvalificeret løfte-/hejseløsning godkendt for trappeadgang.'
        : 'Smal trappe (<85 cm) eller etagetransport uden elevator udløser ergonomisk arbejdspladsvurdering; manuel trappebæring er blokeret indtil hejs/skakt eller godkendt arbejdsmetode foreligger.',
      blocksAutomatedQuoteExecution: false,
      blocksManualStairHaul: !manualWorkaroundAccepted,
      requiredActionDa: 'Planlæg udvendigt materialehejs/nedfaldsskakt eller godkend dokumenteret transportplan.',
    });
  }

  const wasteKg = input.access?.estimatedWasteKg ?? input.video?.estimated_waste_kg ?? null;
  if (existingCodes.has('WASTE_SORTING_OVER_1T_MANDATORY') || (wasteKg !== null && wasteKg > 1000)) {
    gates.push({
      code: 'WASTE_SORTING_OVER_1T_MANDATORY',
      status: 'assessment_required',
      severity: 'tier_2_authorization_gate',
      messageDa: `Affaldsmængde overstiger 1 ton (${wasteKg !== null ? Math.round(wasteKg) : '>1.000'} kg): udløser lovpligtig kildesortering, miljøscreening og kommunal affaldsanmeldelse senest 14 dage før opstart.`,
      blocksAutomatedQuoteExecution: false,
      blocksManualStairHaul: false,
      requiredActionDa: 'Udfyld kommunal affaldsanmeldelse og planlæg fraktionscontainere.',
    });
  }

  return gates;
}

/**
 * Pure deterministic enterprise unit-economics engine.
 * Computes exact materials, loaded labor, service-van dispatch + km, subcontractors,
 * overhead, margin (dækningsgrad), 25% Danish VAT, realistic hours + calendar days,
 * municipal logistics, 9 hidden-defect adders, and reconciled 3-section structured ledger.
 * Never delegates math to an LLM.
 */
export function computeUnitEconomicsQuote(
  ledger: TenantCostLedger,
  input: UnitEconomicsCalcInput,
): UnitEconomicsQuoteResult {
  const template = ledger.templates.find((t) => t.catalog_item_id === input.catalogItemId);
  if (!template) {
    throw new Error(`No trade template found for catalog item "${input.catalogItemId}".`);
  }

  const profile = ledger.profile;
  const video = input.videoInspection ?? null;

  const hours = input.explicitHours === undefined ? input.scopeValue : input.explicitHours;
  if (template.pricing_unit === 'hour' && (hours == null || !Number.isFinite(hours) || hours <= 0 ||
      hours < template.min_scope_value || hours > template.max_scope_value)) {
    throw new Error('Explicit hours within the configured range are required.');
  }
  const rawScope = template.pricing_unit === 'hour' ? hours :
    input.scopeValue ?? resolveTrustedVisualScopeValue(video) ?? template.default_scope_value;
  const scope =
    template.pricing_unit === 'fixed' || template.pricing_unit === 'callout'
      ? 1
      : clamp(
          finiteOr(Number(rawScope), template.default_scope_value),
          template.min_scope_value,
          template.max_scope_value,
        );

  const complexity = clamp(
    finiteOr(input.complexityFactor ?? video?.complexity_factor ?? 1.0, 1.0),
    0.85,
    1.35,
  );

  const isEmergency = Boolean(
    input.isEmergency || template.emergency_supported || video?.active_emergency_detected,
  );

  const defaultKm = finiteOr(template.fleet_rules.default_roundtrip_km, 30);
  const roundtripKm = Math.max(
    0,
    finiteOr(input.roundtripKm, defaultKm),
  );

  const workMode: WorkMode =
    input.workMode ??
    template.work_mode ??
    (template.pricing_unit === 'hour' || template.pricing_unit === 'callout'
      ? 'service'
      : 'project');

  const lineItems: UnitEconomicsLineItem[] = [];

  // 1. Materials (net wholesaler cost + waste [1.10 standard / 1.15 tile default] + material markup)
  const finishTierMultiplier =
    input.finishTier === 'budget' ? 0.8 : input.finishTier === 'premium' ? 1.35 : 1.0;
  const customerSuppliedMaterials = input.materialsSuppliedBy === 'customer';
  let materialsCostExVat = 0;
  if (!customerSuppliedMaterials) {
    for (const rule of template.bom_material_rules) {
      const qty = Math.max(0, rule.qty_base + rule.qty_per_unit * scope);
      if (qty <= 0) continue;
      const mat = ledger.materials.find((m) => m.canonical_category === rule.canonical_category);
      if (!mat) {
        throw new Error(`Missing required supplier material category "${rule.canonical_category}" in tenant cost ledger.`);
      }
      const isTile = isTileMaterial(mat, rule.canonical_category);
      const { wastePct, wasteSource } = resolveMaterialWasteFactor({
        ruleWasteOverride: rule.waste_pct_override,
        materialDefaultWaste: mat.default_waste_pct,
        profile,
        isTile,
      });
      const markupPct = profile.default_material_markup_pct;
      const adjustedUnitCost = mat.net_unit_cost_dkk * finishTierMultiplier;
      const lineCost = qty * (1 + wastePct) * adjustedUnitCost * (1 + markupPct);
      materialsCostExVat += lineCost;
      lineItems.push({
        kind: 'material',
        code: mat.supplier_sku,
        label: `${mat.name} (${mat.supplier_name})`,
        quantity: round2(qty),
        unit: mat.base_unit,
        unitCostExVatDkk: round2(adjustedUnitCost),
        wasteFactorPct: round2(wastePct),
        markupPct: round2(markupPct),
        lineCostExVatDkk: round2(lineCost),
        source: mat.supplier_name,
        supplierSku: mat.supplier_sku,
        ...(mat.cost_basis ? { costBasis: mat.cost_basis } : {}),
        ...(mat.list_price_ex_vat_dkk !== undefined
          ? { listPriceExVatDkk: mat.list_price_ex_vat_dkk }
          : {}),
        ...(mat.discount_pct !== undefined ? { discountPct: mat.discount_pct } : {}),
        wasteSource,
        ledgerSection: 'base_renovation_scope',
      });
    }
  }

  // 2. Loaded Labor (OK25 compounded employer burden + service/project utilization)
  let laborCostExVat = 0;
  let totalManHours = 0;
  let maxSingleTradeHours = 0;
  let sumTradeBaseHours = 0;
  let activeTradeCount = 0;
  const laborBreakdown: Ok25LaborBreakdownItem[] = [];
  for (const rule of template.labor_rules) {
    const baseHrs = Math.max(0, (rule.hours_base + rule.hours_per_unit * scope) * complexity);
    const manHours = baseHrs * Math.max(1, rule.crew_size || 1);
    if (manHours <= 0) continue;
    const role = ledger.laborRoles.find((r) => r.role_code === rule.role_code);
    if (!role) {
      throw new Error(`Missing required labor role "${rule.role_code}" in tenant cost ledger.`);
    }

    const tradeAgreement = role.trade_agreement ?? inferTradeAgreementFromRoleCode(role.role_code);
    const useOk25 =
      role.base_hourly_wage_dkk != null &&
      role.base_hourly_wage_dkk > 0 &&
      (role.effective_billable_cost_per_hour_dkk == null ||
        role.prefer_ok25_decomposition === true ||
        input.recomputeLaborFromOk25 === true ||
        input.workMode != null);

    let baseEffectiveRate: number;
    if (useOk25) {
      const modeOverrideUtil =
        workMode === 'service' ? role.service_utilization_rate : role.project_utilization_rate;
      const candidateUtil =
        modeOverrideUtil ??
        (role.utilization_override_verified ? role.utilization_rate : null) ??
        null;
      const ok25 = computeOk25LoadedLaborRate({
        baseHourlyWageDkk: role.base_hourly_wage_dkk!,
        workMode,
        tradeAgreement,
        utilizationRate: candidateUtil,
        allowOutOfBandOverride: Boolean(role.utilization_override_verified),
        productiveHoursBase: role.productive_hours_per_year ?? PRODUCTIVE_HOURS_PER_YEAR,
        feriepengePct: role.feriepenge_pct,
        shFritvalgPct: role.sh_fritvalg_pct,
        employerPensionPct: role.employer_pension_pct,
        healthSchemePct: role.health_scheme_pct,
        annualStatutoryFixedDkk: role.annual_statutory_fixed_dkk,
        collectiveFundDkkPerHour: role.collective_fund_dkk_per_hour,
        workersCompPct: role.workers_comp_pct,
        sickPayPct: role.sick_pay_pct,
        gDaysPct: role.g_days_pct,
      });
      baseEffectiveRate = ok25.effectiveBillableCostPerHourDkk;
      laborBreakdown.push({
        roleCode: role.role_code,
        roleName: role.role_name,
        workMode,
        tradeAgreement,
        rateSource: 'ok25_decomposed',
        productiveHoursBase: ok25.productiveHoursBase,
        utilizationRate: ok25.utilizationRate,
        utilizationWithinModeBand: ok25.utilizationWithinModeBand,
        billableHoursPerYear: ok25.billableHoursPerYear,
        baseHourlyWageDkk: ok25.baseHourlyWageDkk,
        directCompoundedBurdenPct: ok25.directCompoundedBurdenPct,
        statisticalLoadPct: ok25.statisticalLoadPct,
        statutoryFixedPerProductiveHourDkk: ok25.statutoryFixedPerProductiveHourDkk,
        collectiveFundPerProductiveHourDkk: ok25.collectiveFundPerProductiveHourDkk,
        totalEmployerBurdenPct: ok25.totalEmployerBurdenPct,
        loadedCostPerPresenceHourDkk: ok25.loadedCostPerPresenceHourDkk,
        effectiveBillableCostPerHourDkk: ok25.effectiveBillableCostPerHourDkk,
      });
    } else {
      baseEffectiveRate = role.effective_billable_cost_per_hour_dkk;
      const util =
        role.utilization_rate ?? WORK_MODE_UTILIZATION_POLICY[workMode].defaultRate;
      const band = WORK_MODE_UTILIZATION_POLICY[workMode];
      laborBreakdown.push({
        roleCode: role.role_code,
        roleName: role.role_name,
        workMode,
        tradeAgreement,
        rateSource: 'explicit_effective_rate',
        productiveHoursBase: role.productive_hours_per_year ?? PRODUCTIVE_HOURS_PER_YEAR,
        utilizationRate: round4(util),
        utilizationWithinModeBand: util >= band.minRate && util <= band.maxRate,
        billableHoursPerYear: round2((role.productive_hours_per_year ?? PRODUCTIVE_HOURS_PER_YEAR) * util),
        baseHourlyWageDkk: role.base_hourly_wage_dkk ?? null,
        directCompoundedBurdenPct: null,
        statisticalLoadPct: null,
        statutoryFixedPerProductiveHourDkk: null,
        collectiveFundPerProductiveHourDkk: null,
        totalEmployerBurdenPct: null,
        loadedCostPerPresenceHourDkk: null,
        effectiveBillableCostPerHourDkk: round2(baseEffectiveRate),
      });
    }

    const applyOvertime = Boolean(rule.overtime || (isEmergency && template.emergency_supported));
    const overtimeFactor = applyOvertime
      ? Math.max(role.overtime_multiplier, profile.emergency_overtime_multiplier)
      : 1;
    const effectiveRate = baseEffectiveRate * overtimeFactor;
    const lineCost = manHours * effectiveRate;
    laborCostExVat += lineCost;
    totalManHours += manHours;
    maxSingleTradeHours = Math.max(maxSingleTradeHours, baseHrs);
    sumTradeBaseHours += baseHrs;
    activeTradeCount += 1;
    lineItems.push({
      kind: 'labor',
      code: role.role_code,
      label: `${role.role_name}${applyOvertime ? ' (akut/overtid)' : ''}`,
      quantity: round2(manHours),
      unit: 'timer',
      unitCostExVatDkk: round2(effectiveRate),
      wasteFactorPct: 0,
      markupPct: 0,
      lineCostExVatDkk: round2(lineCost),
      source: useOk25 ? `ok25_labor:${role.role_code}:${workMode}` : `labor_ledger:${role.role_code}`,
      ledgerSection: 'base_renovation_scope',
    });
  }

  // 3. Service van (fixed monthly lease/insurance amortized per job + km cost)
  let fleetCostExVat = 0;
  let fleetParkingIncludedExVatDkk = 0;
  const fleetRule = template.fleet_rules || {};
  const trips = Math.max(
    1,
    Math.ceil((fleetRule.trips_base ?? 1) + (fleetRule.trips_per_unit ?? 0) * scope),
  );
  const fleetProfile =
    ledger.fleetProfiles.find((f) => f.vehicle_class === fleetRule.vehicle_class) ??
    ledger.fleetProfiles[0];
  if (fleetProfile) {
    fleetParkingIncludedExVatDkk = fleetProfile.parking_toll_default_dkk;
    const costPerTrip =
      fleetProfile.fixed_dispatch_fee_dkk +
      roundtripKm * fleetProfile.variable_dkk_per_km +
      fleetProfile.parking_toll_default_dkk;
    fleetCostExVat = trips * costPerTrip;
    lineItems.push({
      kind: 'fleet',
      code: fleetProfile.vehicle_class,
      label: `${fleetProfile.label} (${trips} besøg × ${roundtripKm} km t/r)`,
      quantity: trips,
      unit: 'kørsel',
      unitCostExVatDkk: round2(costPerTrip),
      wasteFactorPct: 0,
      markupPct: 0,
      lineCostExVatDkk: round2(fleetCostExVat),
      source: `fleet_profile:${fleetProfile.vehicle_class}`,
      ledgerSection: 'base_renovation_scope',
    });
  }

  // 4. Subcontractors & fixed equipment (stillads, waste skips, etc.)
  let subCostExVat = 0;
  const existingSubcontractorCodes = new Set<string>();
  for (const rule of template.subcontractor_rules) {
    const qty = Math.max(0, rule.qty_base + rule.qty_per_unit * scope);
    if (qty <= 0) continue;
    const sub = ledger.subcontractors.find((s) => s.rate_code === rule.rate_code);
    if (!sub) {
      throw new Error(`Missing required subcontractor rate "${rule.rate_code}" in tenant cost ledger.`);
    }
    existingSubcontractorCodes.add(sub.rate_code);
    const markupPct = sub.markup_pct_override ?? profile.default_subcontractor_markup_pct;
    const lineCost = qty * sub.unit_cost_ex_vat_dkk * (1 + markupPct);
    subCostExVat += lineCost;
    lineItems.push({
      kind: 'subcontractor',
      code: sub.rate_code,
      label: sub.label,
      quantity: round2(qty),
      unit: sub.unit,
      unitCostExVatDkk: round2(sub.unit_cost_ex_vat_dkk),
      wasteFactorPct: 0,
      markupPct: round2(markupPct),
      lineCostExVatDkk: round2(lineCost),
      source: `subcontractor:${sub.rate_code}`,
      ledgerSection: 'base_renovation_scope',
    });
  }

  const directCogs = materialsCostExVat + laborCostExVat + fleetCostExVat + subCostExVat;
  const overhead = directCogs * profile.overhead_allocation_pct;
  if (overhead > 0) {
    lineItems.push({
      kind: 'overhead',
      code: 'overhead_allocation',
      label: `Administration, værktøj & garanti (${Math.round(profile.overhead_allocation_pct * 100)}%)`,
      quantity: 1,
      unit: 'sats',
      unitCostExVatDkk: round2(overhead),
      wasteFactorPct: 0,
      markupPct: 0,
      lineCostExVatDkk: round2(overhead),
      source: 'economic_profile_overhead',
      ledgerSection: 'base_renovation_scope',
    });
  }
  const totalCogs = directCogs + overhead;

  // Emergency dispatch surcharge if emergency was detected on non-emergency template
  const emergencyAdderExVat = isEmergency && !template.emergency_supported ? 2200 : 0;
  if (emergencyAdderExVat > 0) {
    lineItems.push({
      kind: 'overhead',
      code: 'emergency_dispatch_surcharge',
      label: 'Akut udrykningstillæg (ex. moms)',
      quantity: 1,
      unit: 'sats',
      unitCostExVatDkk: emergencyAdderExVat,
      wasteFactorPct: 0,
      markupPct: 0,
      lineCostExVatDkk: emergencyAdderExVat,
      source: 'emergency_dispatch_policy',
      ledgerSection: 'base_renovation_scope',
    });
  }

  // Target gross margin formula (dækningsgrad DG = DB / Salgspris -> Cost / (1 - targetMargin))
  const targetMargin = clamp(
    template.target_gross_margin_override ?? profile.default_target_gross_margin,
    0,
    0.85,
  );
  const baseSellMidExVat = (totalCogs + emergencyAdderExVat) / (1 - targetMargin);

  // Deterministic self-learning calibration from tenant's recorded quote_pricing_lessons
  const matchingLessons = (input.pricingLessons ?? []).filter(
    (l) => !l.catalogItemId || l.catalogItemId === template.catalog_item_id,
  );
  let rawSellMidExVat = baseSellMidExVat;
  // A learned calibration may never push the sell price below the direct COGS
  // floor (that would sell at a loss); when it does, we clamp and flag it.
  if (matchingLessons.length > 0) {
    const totalPct = clamp(
      matchingLessons.reduce((acc, l) => acc + finiteOr(l.adjustmentPct, 0), 0),
      -0.3,
      0.5,
    );
    const totalFixed = clamp(
      matchingLessons.reduce((acc, l) => acc + finiteOr(l.fixedAdderExVatDkk, 0), 0),
      -50000,
      150000,
    );
    const rawCalibrated = Math.max(0, baseSellMidExVat * (1 + totalPct) + totalFixed);
    const calibrated = Math.max(totalCogs, rawCalibrated);
    const flooredAtCogs = rawCalibrated < totalCogs;
    const delta = round2(calibrated - baseSellMidExVat);
    if (delta !== 0) {
      lineItems.push({
        kind: 'overhead',
        code: 'learned_pricing_calibration',
        label: `Priskalibrering fra ${matchingLessons.length} læring(er): ${matchingLessons.map((l) => l.correctionRule).join(' · ').slice(0, 140)}${flooredAtCogs ? ' (justeret op til kostpris)' : ''}`,
        quantity: 1,
        unit: 'kalibrering',
        unitCostExVatDkk: delta,
        wasteFactorPct: 0,
        markupPct: 0,
        lineCostExVatDkk: delta,
        source: 'quote_pricing_lessons',
        ledgerSection: 'base_renovation_scope',
      });
    }
    rawSellMidExVat = calibrated;
  }

  const sellMidExVat = Math.max(template.min_charge_ex_vat_dkk, rawSellMidExVat);
  const band = clamp(finiteOr(profile.uncertainty_band_pct, 0.10), 0.02, 0.40);
  const sellMinExVat = Math.max(template.min_charge_ex_vat_dkk, sellMidExVat * (1 - band));
  const sellMaxExVat = sellMidExVat * (1 + band);
  const projectedGrossProfit = sellMidExVat - totalCogs;

  const vatMultiplier = 1 + profile.vat_rate;
  const sellIncVatMin = Math.round(sellMinExVat * vatMultiplier);
  const sellIncVatMid = Math.round(sellMidExVat * vatMultiplier);
  const sellIncVatMax = Math.round(sellMaxExVat * vatMultiplier);

  // Realistic Hours & Calendar Days calculation
  const hoursMin = round2(Math.max(1, totalManHours * 0.9));
  const hoursMax = round2(Math.max(hoursMin, totalManHours * 1.15));
  const rawBillablePerDay = finiteOr(profile.billable_hours_per_day, 6.5);
  const billablePerDay = rawBillablePerDay > 0 ? rawBillablePerDay : 6.5;
  const effectiveSiteHours =
    activeTradeCount >= 2
      ? maxSingleTradeHours + 0.35 * (sumTradeBaseHours - maxSingleTradeHours)
      : maxSingleTradeHours;
  const siteDaysMin = Math.max(
    1,
    Math.ceil((effectiveSiteHours * 0.9 || hoursMin) / billablePerDay),
  );
  const siteDaysMax = Math.max(
    siteDaysMin,
    Math.ceil((effectiveSiteHours * 1.15 || hoursMax) / billablePerDay),
  );
  const curingAndLeadDays = template.curing_days_base + template.lead_time_days_base;
  const calendarDaysMin = Math.max(1, siteDaysMin + curingAndLeadDays);
  const calendarDaysMax = Math.max(
    calendarDaysMin,
    siteDaysMax + curingAndLeadDays + Math.ceil(siteDaysMax * 0.15),
  );

  // Collect all triggered hazard / risk flags cleanly
  const videoHazards = (video?.suspected_hazards ?? []).map((h) =>
    typeof h === 'string' ? h : h.hazard,
  );
  const affectedAreasByHazard: Record<string, number> = {
    ...(input.affectedAreasByHazard ?? {}),
  };
  for (const h of video?.suspected_hazards ?? []) {
    if (typeof h === 'object' && h !== null && h.affected_area_m2 != null) {
      affectedAreasByHazard[h.hazard] = h.affected_area_m2;
    }
  }
  const activeRiskKeys = Array.from(
    new Set([
      ...(input.activeRiskKeys ?? []),
      ...(video?.occluded_risk_flags ?? []),
      ...videoHazards,
    ]),
  );
  const flagSet = new Set(activeRiskKeys);

  const propertyAgeYear = input.propertyAgeYear ?? video?.building_age_year ?? null;
  const propertyEra = resolvePropertyEraFromYear(
    propertyAgeYear,
    input.propertyEra ?? video?.building_era ?? null,
  );
  const buildingType: BuildingType = input.buildingType ?? video?.building_type ?? 'unknown';

  const safetyGates = evaluateMediaAccessAndSafetyGates({
    video,
    resolvedEra: propertyEra,
    buildingType,
    access: input.access,
    activeRiskKeys,
  });

  const municipalityCanonical = normalizeMunicipalityName(
    input.access?.municipality ?? video?.municipality ?? null,
  );
  const hoistSub = ledger.subcontractors.find(
    (s) => s.rate_code === 'materialehejs' || s.rate_code === 'hoist',
  );
  const hasStructuralWallPermit =
    buildingType === 'apartment' &&
    (flagSet.has('apartment_structural_wall') ||
      flagSet.has('load_bearing_beam') ||
      video?.proposed_wall_removal === true);

  const mergedAccess: MunicipalAccessInput | null =
    input.access ||
    video?.municipality != null ||
    video?.stair_width_cm != null ||
    video?.has_elevator != null ||
    video?.estimated_waste_kg != null ||
    video?.floor_number != null
      ? {
          ...(input.access ?? {}),
          municipality: input.access?.municipality ?? video?.municipality ?? null,
          stairWidthCm: input.access?.stairWidthCm ?? video?.stair_width_cm ?? null,
          hasElevator: input.access?.hasElevator ?? video?.has_elevator ?? null,
          floorNumber: input.access?.floorNumber ?? video?.floor_number ?? null,
          estimatedWasteKg: input.access?.estimatedWasteKg ?? video?.estimated_waste_kg ?? null,
        }
      : null;

  const municipalAccess = computeMunicipalAccessAllowances({
    access: mergedAccess,
    siteDaysMin,
    siteDaysMax,
    billableHoursPerDay: billablePerDay,
    vatRate: profile.vat_rate,
    existingSubcontractorCodes,
    fleetParkingIncludedExVatDkk,
    verifiedHoistRateExVatDkk: hoistSub?.unit_cost_ex_vat_dkk ?? null,
    hasStructuralWallPermit,
  });

  const defectResult = evaluateHiddenDefectAdders({
    activeRiskKeys,
    buildingType,
    municipalityCanonical,
    templateRiskAdders: template.risk_adders,
    vatMultiplier,
    affectedAreasByHazard,
    hasPre1990AsbestosGate: safetyGates.some(
      (g) => g.code === 'ASBESTOS_SUSPECT_LAB_TEST_MANDATORY',
    ),
    hasApartmentWallGate: safetyGates.some(
      (g) => g.code === 'APARTMENT_STRUCTURAL_DRAWING_AND_STATIKER_REQUIRED',
    ),
    hasDryRotGate: safetyGates.some((g) => g.code === 'DRY_ROT_STOP_WORK_INSURANCE_GATE'),
    hasClothWiringGate: safetyGates.some(
      (g) => g.code === 'VERIFY_PE_CONTINUITY_AUTHORIZED_EL',
    ),
  });

  const contingencyPolicy = resolveContingencyPolicy({
    propertyAgeYear,
    propertyEra,
    buildingType,
    workScopeType: input.workScopeType ?? video?.work_scope_type ?? null,
    includesMep: input.includesMep,
    riskSeverity: input.riskSeverity,
    modelRecommendedPct:
      input.recommendedContingencyPct ?? video?.recommended_contingency_pct ?? null,
    profileDefaultContingencyPct: profile.default_contingency_pct,
    templateTradeType: template.trade_type,
    activeHazardCount: defectResult.assessments.length + activeRiskKeys.length,
    hasTier1Hazard: safetyGates.some((g) => g.severity === 'tier_1_stop_work'),
  });

  const contingencyPct = contingencyPolicy.appliedContingencyPct;
  const contingencyMinIncVat = Math.round(sellIncVatMin * contingencyPct);
  const contingencyMaxIncVat = Math.round(sellIncVatMax * contingencyPct);

  const riskFactors: ComputedRiskFactor[] = template.risk_adders.map((adder) => ({
    key: adder.key,
    labelDa: adder.label_da,
    triggeredByVideo: flagSet.has(adder.key),
    minExtraIncVatDkk: Math.round(adder.min_ex_vat_dkk * vatMultiplier),
    maxExtraIncVatDkk: Math.round(adder.max_ex_vat_dkk * vatMultiplier),
    extraDays: adder.extra_days,
  }));

  const triggeredRiskMax = riskFactors
    .filter((rf) => rf.triggeredByVideo)
    .reduce((acc, rf) => acc + rf.maxExtraIncVatDkk, 0);

  // Build Section 2: Triggered Statutory Compliance & Access/Logistics Adders
  const section2Items: StructuredLedgerItem[] = [];
  const section2UnpricedItems: StructuredLedgerItem[] = [];

  if (municipalAccess.streetOccupancyCostIncVatDkk) {
    section2Items.push({
      code: 'municipal_street_occupancy',
      label: `Råden over vejareal (${municipalAccess.canonicalMunicipality})`,
      source: municipalAccess.streetOccupancyRateDescription ?? 'municipal_schedule',
      quantity: mergedAccess?.streetOccupancyM2 ?? 1,
      unit: 'm2_dage',
      incVatDkk: municipalAccess.streetOccupancyCostIncVatDkk,
      pricingStatus: 'priced',
      adopted: true,
      deduplicatedFrom: null,
    });
  }
  if (municipalAccess.parkingCostIncVatDkk) {
    section2Items.push({
      code: 'municipal_parking',
      label: `Gadeparkering servicebil (${municipalAccess.parkingZone ?? 'zone'})`,
      source: municipalAccess.parkingRateSource ?? 'municipal_schedule',
      quantity: siteDaysMax,
      unit: 'dage',
      incVatDkk: municipalAccess.parkingCostIncVatDkk,
      pricingStatus: 'priced',
      adopted: true,
      deduplicatedFrom: null,
    });
  }
  if (
    municipalAccess.municipalPermitFeeIncVatDkk &&
    municipalAccess.municipalPermitFeeIncVatDkk.max > 0
  ) {
    section2Items.push({
      code: 'municipal_permit_fee',
      label: `Kommunalt byggesagsgebyr (${municipalAccess.canonicalMunicipality})`,
      source: `municipal_schedule:${municipalAccess.canonicalMunicipality}`,
      quantity: 1,
      unit: 'sag',
      incVatDkk: municipalAccess.municipalPermitFeeIncVatDkk,
      pricingStatus: 'priced',
      adopted: true,
      deduplicatedFrom: null,
    });
  }
  for (const eq of municipalAccess.equipmentAllowances) {
    if (eq.pricingStatus === 'deduplicated_in_base') continue;
    const item: StructuredLedgerItem = {
      code: `access_${eq.kind}`,
      label: eq.labelDa,
      source: eq.source,
      quantity: 1,
      unit: 'sats',
      incVatDkk: eq.incVatDkk ?? makeRange(0, 0),
      pricingStatus:
        eq.pricingStatus === 'priced' ? 'priced' : 'unpriced_assessment_required',
      adopted: true,
      deduplicatedFrom: null,
      noteDa: eq.noteDa,
    };
    if (eq.pricingStatus === 'priced') section2Items.push(item);
    else section2UnpricedItems.push(item);
  }
  if (municipalAccess.requiresManualLookup) {
    section2UnpricedItems.push({
      code: 'municipal_access_unknown',
      label: `Ukendte kommunale takster for "${municipalAccess.municipalityInput ?? 'ukendt kommune'}"`,
      source: 'municipal_lookup_required',
      quantity: 1,
      unit: 'sag',
      incVatDkk: makeRange(0, 0),
      pricingStatus: 'unpriced_assessment_required',
      adopted: true,
      deduplicatedFrom: null,
      noteDa: `Kommunale satser mangler for: ${municipalAccess.unknownItems.join(', ')}`,
    });
  }

  // Triggered template risk adders (not already superseded by canonical defect assessments)
  for (const rf of riskFactors) {
    if (!rf.triggeredByVideo) continue;
    if (defectResult.suppressedTemplateKeys.has(rf.key)) continue;
    section2Items.push({
      code: `risk_${rf.key}`,
      label: rf.labelDa,
      source: `template_risk_adder:${rf.key}`,
      quantity: 1,
      unit: 'tillæg',
      incVatDkk: makeRange(rf.minExtraIncVatDkk, rf.maxExtraIncVatDkk),
      pricingStatus: 'priced',
      adopted: true,
      deduplicatedFrom: null,
    });
  }

  // Grouped environmental screening for lead/PCB/PAH counted ONCE
  if (defectResult.hazmatScreeningTriggered && defectResult.hazmatScreeningRangeIncVat) {
    section2Items.push({
      code: 'env_hazmat_screening',
      label: 'Lovpligtig miljøscreening & affaldsanmeldelse (bly / PCB / PAH)',
      source: 'dansk_byggeri_benchmark_2026_grouped_hazmat',
      quantity: 1,
      unit: 'pakke',
      incVatDkk: defectResult.hazmatScreeningRangeIncVat,
      pricingStatus: 'priced',
      adopted: true,
      deduplicatedFrom: null,
      noteDa: 'Grupperet én gang på tværs af udløste bly/PCB/PAH-detektioner for at undgå dobbelttælling.',
    });
  }

  for (const defect of defectResult.assessments) {
    if (defect.pricingStatus === 'priced' && defect.incVatDkk) {
      section2Items.push({
        code: `defect_${defect.key}`,
        label: defect.labelDa,
        source: defect.source,
        quantity: 1,
        unit: 'tillæg',
        incVatDkk: defect.incVatDkk,
        pricingStatus: 'priced',
        adopted: true,
        deduplicatedFrom: null,
        noteDa: defect.noteDa,
      });
    } else {
      section2UnpricedItems.push({
        code: `defect_${defect.key}`,
        label: defect.labelDa,
        source: defect.source,
        quantity: 1,
        unit: 'vurdering',
        incVatDkk: makeRange(0, 0),
        pricingStatus: 'unpriced_assessment_required',
        adopted: true,
        deduplicatedFrom: defect.deduplicatedGroup,
        noteDa: defect.unitRateDescription ? `${defect.unitRateDescription} — ${defect.noteDa}` : defect.noteDa,
      });
    }
  }

  let section2Total: DkkRange = { min: 0, mid: 0, max: 0 };
  for (const it of section2Items) {
    section2Total = addRanges(section2Total, it.incVatDkk);
  }

  // Build Section 3: Recommended Contingency & Pre-Inspection Package (outside binding unless adopted)
  const baseRange = {
    min: sellIncVatMin,
    mid: sellIncVatMid,
    max: sellIncVatMax,
  };
  const contingencyRange = makeRange(contingencyMinIncVat, contingencyMaxIncVat);

  const preInspectionRecommended =
    contingencyPolicy.effectiveScopeType !== 'cosmetic' ||
    contingencyPolicy.isAgeUnknown ||
    defectResult.assessments.length > 0;

  // Deduplicate pre-inspection package components already triggered in Section 2
  const preEnvRange = defectResult.hazmatScreeningTriggered
    ? makeRange(0, 0)
    : makeRange(10000, 15000);
  const preSewerRange = defectResult.assessments.some((a) => a.canonicalDefect === 'sewer_subslab')
    ? makeRange(0, 0)
    : makeRange(1500, 5000);
  const preElRange = makeRange(1250, 1771);
  const preEngRange = defectResult.assessments.some(
    (a) =>
      a.canonicalDefect === 'apartment_structural_wall' ||
      a.canonicalDefect === 'uneven_joists',
  )
    ? makeRange(0, 0)
    : makeRange(3500, 3500);

  const preInspectionPackageRange = preInspectionRecommended
    ? addRanges(addRanges(preEnvRange, preSewerRange), addRanges(preElRange, preEngRange))
    : makeRange(0, 0);

  const adoptContingency = Boolean(input.adoptRecommendedContingency);
  const adoptPreInspection = Boolean(input.adoptPreInspectionPackage);

  const section3Items: StructuredLedgerItem[] = [
    {
      code: 'recommended_contingency_reserve',
      label: `Anbefalet uforudset-buffer (${Math.round(contingencyPct * 100)}%, ${contingencyPolicy.resolvedEra})`,
      source: 'contingency_policy_val_cost_004',
      quantity: 1,
      unit: 'reserve',
      incVatDkk: contingencyRange,
      pricingStatus: 'priced',
      adopted: adoptContingency,
      deduplicatedFrom: null,
      noteDa: contingencyPolicy.rationaleDa,
    },
  ];

  if (preInspectionRecommended) {
    section3Items.push({
      code: 'recommended_pre_inspection_package',
      label: 'Anbefalet forundersøgelsespakke (miljøscreening, TV-kloak, el-tjek & ingeniør)',
      source: 'dansk_byggeri_benchmark_2026_forundersoegelse',
      quantity: 1,
      unit: 'pakke',
      incVatDkk: preInspectionPackageRange,
      pricingStatus: 'priced',
      adopted: adoptPreInspection,
      deduplicatedFrom:
        defectResult.hazmatScreeningTriggered ||
        defectResult.assessments.some((a) => a.canonicalDefect === 'sewer_subslab')
          ? 'triggered_compliance_deduplicated'
          : null,
      noteDa: 'Reduktion af skjulte byggerisici før fastprisaftale; eventuelle allerede udløste delprøver i sektion 2 er fratrukket.',
    });
  }

  const totalRecommendedReserves = addRanges(contingencyRange, preInspectionPackageRange);
  const adoptedReserves = addRanges(
    adoptContingency ? contingencyRange : makeRange(0, 0),
    adoptPreInspection ? preInspectionPackageRange : makeRange(0, 0),
  );
  const committedSubtotal = addRanges(baseRange, section2Total);
  const bindingTotal = addRanges(committedSubtotal, adoptedReserves);
  const recommendedOutsideBinding: DkkRange = {
    min: totalRecommendedReserves.min - adoptedReserves.min,
    mid: totalRecommendedReserves.mid - adoptedReserves.mid,
    max: totalRecommendedReserves.max - adoptedReserves.max,
  };
  const advisoryTotal = addRanges(committedSubtotal, totalRecommendedReserves);

  // Reconcile item sums vs section totals
  const section2SumMin = section2Items.reduce((a, b) => a + b.incVatDkk.min, 0);
  const section2SumMid = section2Items.reduce((a, b) => a + b.incVatDkk.mid, 0);
  const section2SumMax = section2Items.reduce((a, b) => a + b.incVatDkk.max, 0);
  const section3SumMin = section3Items.reduce((a, b) => a + b.incVatDkk.min, 0);
  const section3SumMid = section3Items.reduce((a, b) => a + b.incVatDkk.mid, 0);
  const section3SumMax = section3Items.reduce((a, b) => a + b.incVatDkk.max, 0);

  const reconciliationCheckPassed =
    section2Total.min === section2SumMin &&
    section2Total.mid === section2SumMid &&
    section2Total.max === section2SumMax &&
    totalRecommendedReserves.min === section3SumMin &&
    totalRecommendedReserves.mid === section3SumMid &&
    totalRecommendedReserves.max === section3SumMax &&
    committedSubtotal.min === baseRange.min + section2Total.min &&
    committedSubtotal.mid === baseRange.mid + section2Total.mid &&
    committedSubtotal.max === baseRange.max + section2Total.max &&
    bindingTotal.min === committedSubtotal.min + adoptedReserves.min &&
    bindingTotal.mid === committedSubtotal.mid + adoptedReserves.mid &&
    bindingTotal.max === committedSubtotal.max + adoptedReserves.max &&
    advisoryTotal.min === committedSubtotal.min + totalRecommendedReserves.min &&
    advisoryTotal.mid === committedSubtotal.mid + totalRecommendedReserves.mid &&
    advisoryTotal.max === committedSubtotal.max + totalRecommendedReserves.max;

  const structuredLedger: StructuredLedger = {
    roundingRule: 'integer_dkk_round_half_up',
    baseRenovationScope: {
      titleDa: '1. Basisrenovering & Entrepriseomfang',
      incVatDkk: baseRange,
      exVatExactDkk: {
        min: round2(sellMinExVat),
        mid: round2(sellMidExVat),
        max: round2(sellMaxExVat),
      },
      lineItemCount: lineItems.length,
    },
    triggeredComplianceAndLogistics: {
      titleDa: '2. Udløste Myndigheds-, Sanerings- & Adgangstillæg',
      incVatDkk: section2Total,
      items: section2Items,
      unpricedItems: section2UnpricedItems,
    },
    recommendedContingencyAndPreInspection: {
      titleDa: '3. Anbefalet Uforudset-Buffer & Forundersøgelsespakke (uden for bindende tilbud)',
      contingencyReserveIncVatDkk: contingencyRange,
      preInspectionPackageIncVatDkk: preInspectionPackageRange,
      preInspectionRecommended,
      totalRecommendedIncVatDkk: totalRecommendedReserves,
      adoptedReservesIncVatDkk: adoptedReserves,
      adoptRecommendedContingency: adoptContingency,
      adoptPreInspectionPackage: adoptPreInspection,
      items: section3Items,
    },
    reconciliation: {
      baseRenovationIncVatDkk: baseRange,
      triggeredComplianceAndLogisticsIncVatDkk: section2Total,
      committedSubtotalIncVatDkk: committedSubtotal,
      recommendedReservesOutsideBindingIncVatDkk: recommendedOutsideBinding,
      adoptedReservesIncVatDkk: adoptedReserves,
      bindingTotalIncVatDkk: bindingTotal,
      advisoryTotalIncludingReservesIncVatDkk: advisoryTotal,
      reconciliationCheckPassed,
    },
  };

  const worstCaseIncVatMaxDkk =
    sellIncVatMax +
    Math.max(section2Total.max, triggeredRiskMax) +
    contingencyMaxIncVat;

  return {
    engineVersion: 'unit-econ-v1',
    templateId: template.id,
    catalogItemId: template.catalog_item_id,
    serviceName: template.name,
    pricingUnit: template.pricing_unit,
    scopeValue: scope,
    roundtripKm,
    isEmergency,
    costsExVatDkk: {
      materials: round2(materialsCostExVat),
      labor: round2(laborCostExVat),
      fleet: round2(fleetCostExVat),
      subcontractors: round2(subCostExVat),
      overhead: round2(overhead),
      totalCogs: round2(totalCogs),
    },
    economics: {
      targetGrossMargin: round2(targetMargin),
      projectedGrossProfitDkk: round2(projectedGrossProfit),
      sellPriceExVatMidDkk: round2(sellMidExVat),
      sellPriceExVatMinDkk: round2(sellMinExVat),
      sellPriceExVatMaxDkk: round2(sellMaxExVat),
      vatRate: profile.vat_rate,
      sellPriceIncVatMidDkk: sellIncVatMid,
      sellPriceIncVatMinDkk: sellIncVatMin,
      sellPriceIncVatMaxDkk: sellIncVatMax,
    },
    duration: {
      estimatedHoursMin: hoursMin,
      estimatedHoursMax: hoursMax,
      activeSiteDaysMin: siteDaysMin,
      activeSiteDaysMax: siteDaysMax,
      curingAndLeadDays,
      calendarDaysMin,
      calendarDaysMax,
    },
    riskAndContingency: {
      contingencyPct: round2(contingencyPct),
      contingencyMinIncVatDkk: contingencyMinIncVat,
      contingencyMaxIncVatDkk: contingencyMaxIncVat,
      worstCaseIncVatMaxDkk,
      riskFactors,
      inclusionsDa: template.inclusions_da,
      exclusionsDa: template.exclusions_da,
    },
    lineItems,
    laborBreakdown,
    contingencyPolicy,
    municipalAccess,
    hiddenDefectAssessments: defectResult.assessments,
    safetyGates,
    structuredLedger,
  };
}

export async function loadTenantCostLedger(tenantId: string): Promise<TenantCostLedger | null> {
  return loadTenantCostLedgerRecord(tenantId);
}

export async function tryCalculateTenantUnitEconomics(
  tenantId: string,
  input: UnitEconomicsCalcInput,
): Promise<UnitEconomicsQuoteResult | null> {
  const [ledger, activeLessons] = await Promise.all([
    loadTenantCostLedger(tenantId).catch((err) => {
      console.error('[unit-economics] failed to load tenant cost ledger:', err);
      return null;
    }),
    input.pricingLessons === undefined
      ? listActiveQuoteLessonsRecord(tenantId).catch(() => [])
      : Promise.resolve(input.pricingLessons ?? []),
  ]);
  if (!ledger) return null;
  if (!ledger.templates.some((t) => t.catalog_item_id === input.catalogItemId)) {
    return null;
  }
  return computeUnitEconomicsQuote(ledger, {
    ...input,
    pricingLessons: activeLessons,
  });
}
