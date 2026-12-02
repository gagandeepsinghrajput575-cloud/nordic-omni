import { z } from 'zod';

export const CostBasisSchema = z.enum([
  'verified_net',
  'gross_minus_discount',
  'unverified_gross_list',
  'unknown',
]);
export type CostBasis = z.infer<typeof CostBasisSchema>;

export const PropertyEraSchema = z.enum([
  'pre_1960',
  '1960_1969',
  '1970_2000',
  'post_2000',
  'unknown',
]);
export type PropertyEra = z.infer<typeof PropertyEraSchema>;

export const BuildingTypeSchema = z.enum(['villa', 'apartment', 'unknown']);
export type BuildingType = z.infer<typeof BuildingTypeSchema>;

export const WorkScopeTypeSchema = z.enum([
  'cosmetic',
  'wetroom_kitchen',
  'mep',
  'full_renovation',
]);
export type WorkScopeType = z.infer<typeof WorkScopeTypeSchema>;

export const WorkModeSchema = z.enum(['service', 'project']);
export type WorkMode = z.infer<typeof WorkModeSchema>;

export const TradeAgreementSchema = z.enum(['di_3f', 'maler', 'vvs', 'elektriker']);
export type TradeAgreement = z.infer<typeof TradeAgreementSchema>;

export const InspectionPassStageSchema = z.enum([
  'pass_1_triage',
  'pass_2_recapture',
  'verified_review',
]);
export type InspectionPassStage = z.infer<typeof InspectionPassStageSchema>;

export const EpistemicVerificationStateSchema = z.enum([
  'VISUAL_CONFIRMED',
  'VISUAL_SUSPECT_LAB_OR_DRAWING_REQUIRED',
  'CONCEALED_UNINSPECTABLE',
]);
export type EpistemicVerificationState = z.infer<typeof EpistemicVerificationStateSchema>;

export const RegulatoryTierSchema = z.enum([
  'tier_1_stop_work',
  'tier_2_authorization_gate',
  'tier_3_investigation',
]);
export type RegulatoryTier = z.infer<typeof RegulatoryTierSchema>;

export const SAFETY_GATE_CODES = [
  'ASBESTOS_SUSPECT_LAB_TEST_MANDATORY',
  'APARTMENT_STRUCTURAL_DRAWING_AND_STATIKER_REQUIRED',
  'VERIFY_PE_CONTINUITY_AUTHORIZED_EL',
  'DRY_ROT_STOP_WORK_INSURANCE_GATE',
  'NARROW_STAIR_MANUAL_HAUL_BLOCKED',
  'WASTE_SORTING_OVER_1T_MANDATORY',
] as const;

export const SuspectedHazardObjectSchema = z.object({
  hazard: z.string().min(1).max(80),
  verification_state: EpistemicVerificationStateSchema.default(
    'VISUAL_SUSPECT_LAB_OR_DRAWING_REQUIRED',
  ),
  regulatory_tier: RegulatoryTierSchema.default('tier_3_investigation'),
  evidence_note: z.string().max(300).optional(),
  affected_area_m2: z.number().finite().nonnegative().nullable().optional(),
  affected_length_lm: z.number().finite().nonnegative().nullable().optional(),
});
export type SuspectedHazardObject = z.infer<typeof SuspectedHazardObjectSchema>;

export const SuspectedHazardEntrySchema = z.union([
  z.string().min(1).max(80),
  SuspectedHazardObjectSchema,
]);
export type SuspectedHazardEntry = z.infer<typeof SuspectedHazardEntrySchema>;

export const RecaptureRequestObjectSchema = z.object({
  target: z.string().min(1).max(120),
  prompt_da: z.string().min(1).max(400),
  duration_seconds_min: z.number().int().min(5).max(60).default(15),
  duration_seconds_max: z.number().int().min(5).max(60).default(30),
  ocr_hold_seconds: z.number().int().min(0).max(15).optional(),
});
export type RecaptureRequestObject = z.infer<typeof RecaptureRequestObjectSchema>;

export const RecaptureRequestEntrySchema = z.union([
  z.string().min(1).max(400),
  RecaptureRequestObjectSchema,
]);
export type RecaptureRequestEntry = z.infer<typeof RecaptureRequestEntrySchema>;

export const PriorClaimsSchema = z.object({
  areaM2: z.number().finite().positive().max(10_000).nullable().optional(),
  roomType: z.string().trim().min(1).max(80).nullable().optional(),
  buildingYear: z.number().int().min(1700).max(2100).nullable().optional(),
  statedCondition: z
    .enum(['cosmetic', 'minor_repair', 'major_renovation', 'damage_suspected'])
    .nullable()
    .optional(),
  customerUncertainty: z.boolean().default(false),
  rawNotes: z.string().max(1200).nullable().optional(),
});
export type PriorClaims = z.infer<typeof PriorClaimsSchema>;

export const InspectionDiscrepancySchema = z.object({
  field: z.enum(['area_m2', 'building_year', 'condition', 'room_type', 'material_hazard']),
  claimedValue: z.string().min(1).max(160),
  observedVisualCue: z.string().min(1).max(240),
  severity: z.enum(['minor', 'material', 'safety_critical']),
  confidence: z.enum(['low', 'medium', 'high']),
  politeDanishQuestion: z.string().min(10).max(300),
});
export type InspectionDiscrepancy = z.infer<typeof InspectionDiscrepancySchema>;

export const VideoInspectionResultSchema = z.object({
  detected_project_category: z.string().min(1).max(160),
  catalog_item_id: z.string().min(1).max(80).nullable().default(null),
  estimated_scope_value: z.number().finite().positive().max(100_000).nullable().default(null),
  scope_unit: z.enum(['m2', 'lm', 'hour', 'fixed', 'callout']).default('m2'),
  complexity_factor: z.number().finite().min(0.85).max(1.35).default(1.0),
  recommended_contingency_pct: z.number().finite().min(0.10).max(0.25).default(0.15),
  visible_observations: z.array(z.string().min(1).max(300)).max(12).default([]),
  occluded_risk_flags: z.array(z.string().min(1).max(80)).max(10).default([]),
  active_emergency_detected: z.boolean().default(false),
  emergency_reason: z.string().max(400).nullable().default(null),
  danish_customer_summary: z.string().min(1).max(800),
  confidence: z.number().finite().min(0).max(1).default(0.75),
  // Context-aware discrepancy & humble verification fields
  discrepancies: z.array(InspectionDiscrepancySchema).max(3).default([]),
  needs_clarification: z.boolean().default(false),
  gentle_followup_da: z.string().max(260).nullable().default(null),
  // Lane 2 / VAL-MEDIA-001..006 & VAL-COST-004..006 prep fields (optional with safe defaults)
  building_era: PropertyEraSchema.default('unknown'),
  building_age_year: z.number().int().min(1700).max(2100).nullable().default(null),
  building_type: BuildingTypeSchema.default('unknown'),
  work_scope_type: WorkScopeTypeSchema.nullable().default(null),
  municipality: z.string().max(80).nullable().default(null),
  suspected_hazards: z.array(SuspectedHazardEntrySchema).max(16).default([]),
  recapture_requests: z.array(RecaptureRequestEntrySchema).max(10).default([]),
  safety_gates: z.array(z.string().min(1).max(120)).max(12).default([]),
  stair_width_cm: z.number().finite().positive().max(500).nullable().default(null),
  has_elevator: z.boolean().nullable().default(null),
  floor_number: z.number().int().min(-2).max(50).nullable().default(null),
  estimated_waste_kg: z.number().finite().nonnegative().max(1_000_000).nullable().default(null),
  pass_stage: InspectionPassStageSchema.default('pass_1_triage'),
  proposed_wall_removal: z.boolean().default(false),
  pre_1990_surface_unverified: z.boolean().default(false),
  pre_1975_grounded_socket_unverified: z.boolean().default(false),
  dry_rot_suspected: z.boolean().default(false),
});
export type VideoInspectionResult = z.infer<typeof VideoInspectionResultSchema>;

export const RiskAdderSchema = z.object({
  key: z.string().min(1),
  label_da: z.string().min(1),
  min_ex_vat_dkk: z.number().finite().nonnegative(),
  max_ex_vat_dkk: z.number().finite().nonnegative(),
  extra_days: z.number().int().nonnegative().default(0),
});
export type RiskAdderRule = z.infer<typeof RiskAdderSchema>;

export const LedgerSectionKeySchema = z.enum([
  'base_renovation_scope',
  'triggered_compliance_and_logistics',
  'recommended_contingency_and_pre_inspection',
]);
export type LedgerSectionKey = z.infer<typeof LedgerSectionKeySchema>;

export const UnitEconomicsLineItemSchema = z.object({
  kind: z.enum(['material', 'labor', 'fleet', 'subcontractor', 'overhead']),
  code: z.string().min(1),
  label: z.string().min(1),
  quantity: z.number().nonnegative(),
  unit: z.string().min(1),
  unitCostExVatDkk: z.number().nonnegative(),
  wasteFactorPct: z.number().min(0).default(0),
  markupPct: z.number().min(0).default(0),
  lineCostExVatDkk: z.number().nonnegative(),
  source: z.string().min(1).optional(),
  supplierSku: z.string().min(1).optional(),
  costBasis: CostBasisSchema.optional(),
  listPriceExVatDkk: z.number().nonnegative().nullable().optional(),
  discountPct: z.number().min(0).max(1).nullable().optional(),
  wasteSource: z.string().optional(),
  ledgerSection: LedgerSectionKeySchema.optional(),
});
export type UnitEconomicsLineItem = z.infer<typeof UnitEconomicsLineItemSchema>;

export const ComputedRiskFactorSchema = z.object({
  key: z.string(),
  labelDa: z.string(),
  triggeredByVideo: z.boolean(),
  minExtraIncVatDkk: z.number().nonnegative(),
  maxExtraIncVatDkk: z.number().nonnegative(),
  extraDays: z.number().int().nonnegative(),
});
export type ComputedRiskFactor = z.infer<typeof ComputedRiskFactorSchema>;

export const DkkRangeSchema = z.object({
  min: z.number().int().nonnegative(),
  mid: z.number().int().nonnegative(),
  max: z.number().int().nonnegative(),
});
export type DkkRange = z.infer<typeof DkkRangeSchema>;

export const Ok25LaborBreakdownItemSchema = z.object({
  roleCode: z.string().min(1),
  roleName: z.string().min(1),
  workMode: WorkModeSchema,
  tradeAgreement: TradeAgreementSchema,
  rateSource: z.enum(['ok25_decomposed', 'explicit_effective_rate']),
  productiveHoursBase: z.number().positive(),
  utilizationRate: z.number().positive().max(1),
  utilizationWithinModeBand: z.boolean(),
  billableHoursPerYear: z.number().positive(),
  baseHourlyWageDkk: z.number().positive().nullable(),
  directCompoundedBurdenPct: z.number().nonnegative().nullable(),
  statisticalLoadPct: z.number().nonnegative().nullable(),
  statutoryFixedPerProductiveHourDkk: z.number().nonnegative().nullable(),
  collectiveFundPerProductiveHourDkk: z.number().nonnegative().nullable(),
  totalEmployerBurdenPct: z.number().nonnegative().nullable(),
  loadedCostPerPresenceHourDkk: z.number().nonnegative().nullable(),
  effectiveBillableCostPerHourDkk: z.number().nonnegative(),
});
export type Ok25LaborBreakdownItem = z.infer<typeof Ok25LaborBreakdownItemSchema>;

export const ContingencyPolicyResultSchema = z.object({
  resolvedEra: PropertyEraSchema,
  propertyAgeYear: z.number().int().nullable(),
  buildingType: BuildingTypeSchema,
  requestedScopeType: WorkScopeTypeSchema.nullable(),
  effectiveScopeType: WorkScopeTypeSchema,
  includesMep: z.boolean(),
  riskSeverity: z.enum(['low', 'medium', 'high', 'critical']),
  mandatoryFloorPct: z.number().min(0.10).max(0.25),
  policyMinPct: z.number().min(0.10).max(0.25),
  policyMaxPct: z.number().min(0.10).max(0.25),
  appliedContingencyPct: z.number().min(0.10).max(0.25),
  modelRecommendedPct: z.number().nullable(),
  modelOverrideBlocked: z.boolean(),
  isAgeUnknown: z.boolean(),
  isBuildingTypeUnknown: z.boolean(),
  explicitUnknownFlags: z.array(z.string()),
  rationaleDa: z.string(),
});
export type ContingencyPolicyResult = z.infer<typeof ContingencyPolicyResultSchema>;

export const MunicipalAccessAllowanceResultSchema = z.object({
  municipalityInput: z.string().nullable(),
  canonicalMunicipality: z.string().nullable(),
  status: z.enum(['verified_municipal_schedule', 'tenant_override', 'unsupported_municipality', 'not_specified']),
  requiresManualLookup: z.boolean(),
  unknownItems: z.array(z.string()),
  parkingZone: z.enum(['red', 'green', 'blue', 'yellow', 'frederiksberg', 'unknown']).nullable(),
  parkingRateSource: z.string().nullable(),
  parkingCostIncVatDkk: DkkRangeSchema.nullable(),
  streetOccupancyRateDescription: z.string().nullable(),
  streetOccupancyCostIncVatDkk: DkkRangeSchema.nullable(),
  municipalPermitFeeIncVatDkk: DkkRangeSchema.nullable(),
  permitLeadDaysMin: z.number().int().nonnegative().nullable(),
  permitLeadDaysMax: z.number().int().nonnegative().nullable(),
  structuralPermitLeadDaysEstimate: z.number().int().nonnegative().nullable(),
  equipmentAllowances: z.array(
    z.object({
      kind: z.enum(['scaffolding', 'hoist', 'chute', 'container', 'waste_sorting_over_1t']),
      labelDa: z.string(),
      triggered: z.boolean(),
      deduplicatedFromBase: z.boolean(),
      pricingStatus: z.enum(['priced', 'unpriced_assessment_required', 'deduplicated_in_base']),
      incVatDkk: DkkRangeSchema.nullable(),
      source: z.string(),
      noteDa: z.string(),
    }),
  ),
  totalPricedAccessIncVatDkk: DkkRangeSchema,
});
export type MunicipalAccessAllowanceResult = z.infer<typeof MunicipalAccessAllowanceResultSchema>;

export const HiddenDefectAssessmentSchema = z.object({
  key: z.string(),
  canonicalDefect: z.string(),
  labelDa: z.string(),
  detected: z.boolean(),
  regulatoryTier: RegulatoryTierSchema,
  pricingStatus: z.enum([
    'priced',
    'grouped_into_hazmat_screening',
    'unit_rate_pending_measurement',
    'unpriced_assessment_required',
    'deduplicated_template_adder',
  ]),
  deduplicatedGroup: z.string().nullable(),
  incVatDkk: DkkRangeSchema.nullable(),
  unitRateDescription: z.string().nullable(),
  extraDays: z.number().int().nonnegative(),
  permitLeadDaysEstimate: z.number().int().nonnegative().nullable(),
  stopWorkRequired: z.boolean(),
  insuranceNotificationRequired: z.boolean(),
  requiresAuthorizedTrade: z.string().nullable(),
  source: z.string(),
  noteDa: z.string(),
});
export type HiddenDefectAssessment = z.infer<typeof HiddenDefectAssessmentSchema>;

export const SafetyGateItemSchema = z.object({
  code: z.string(),
  status: z.enum(['blocked', 'assessment_required', 'cleared_by_verified_evidence']),
  severity: RegulatoryTierSchema,
  messageDa: z.string(),
  blocksAutomatedQuoteExecution: z.boolean(),
  blocksManualStairHaul: z.boolean(),
  requiredActionDa: z.string(),
});
export type SafetyGateItem = z.infer<typeof SafetyGateItemSchema>;

export const StructuredLedgerItemSchema = z.object({
  code: z.string(),
  label: z.string(),
  source: z.string(),
  quantity: z.number().nonnegative(),
  unit: z.string(),
  incVatDkk: DkkRangeSchema,
  pricingStatus: z.enum(['priced', 'unpriced_assessment_required', 'deduplicated']),
  adopted: z.boolean().default(true),
  deduplicatedFrom: z.string().nullable().default(null),
  noteDa: z.string().optional(),
});
export type StructuredLedgerItem = z.infer<typeof StructuredLedgerItemSchema>;

export const StructuredLedgerSchema = z.object({
  roundingRule: z.literal('integer_dkk_round_half_up'),
  baseRenovationScope: z.object({
    titleDa: z.string(),
    incVatDkk: DkkRangeSchema,
    exVatExactDkk: z.object({
      min: z.number().nonnegative(),
      mid: z.number().nonnegative(),
      max: z.number().nonnegative(),
    }),
    lineItemCount: z.number().int().nonnegative(),
  }),
  triggeredComplianceAndLogistics: z.object({
    titleDa: z.string(),
    incVatDkk: DkkRangeSchema,
    items: z.array(StructuredLedgerItemSchema),
    unpricedItems: z.array(StructuredLedgerItemSchema),
  }),
  recommendedContingencyAndPreInspection: z.object({
    titleDa: z.string(),
    contingencyReserveIncVatDkk: DkkRangeSchema,
    preInspectionPackageIncVatDkk: DkkRangeSchema,
    preInspectionRecommended: z.boolean(),
    totalRecommendedIncVatDkk: DkkRangeSchema,
    adoptedReservesIncVatDkk: DkkRangeSchema,
    adoptRecommendedContingency: z.boolean(),
    adoptPreInspectionPackage: z.boolean(),
    items: z.array(StructuredLedgerItemSchema),
  }),
  reconciliation: z.object({
    baseRenovationIncVatDkk: DkkRangeSchema,
    triggeredComplianceAndLogisticsIncVatDkk: DkkRangeSchema,
    committedSubtotalIncVatDkk: DkkRangeSchema,
    recommendedReservesOutsideBindingIncVatDkk: DkkRangeSchema,
    adoptedReservesIncVatDkk: DkkRangeSchema,
    bindingTotalIncVatDkk: DkkRangeSchema,
    advisoryTotalIncludingReservesIncVatDkk: DkkRangeSchema,
    reconciliationCheckPassed: z.boolean(),
  }),
});
export type StructuredLedger = z.infer<typeof StructuredLedgerSchema>;

export const UnitEconomicsQuoteResultSchema = z.object({
  engineVersion: z.literal('unit-econ-v1'),
  templateId: z.string().uuid().nullable(),
  catalogItemId: z.string().min(1),
  serviceName: z.string().min(1),
  pricingUnit: z.enum(['fixed', 'm2', 'lm', 'hour', 'point', 'callout']),
  scopeValue: z.number().nonnegative(),
  roundtripKm: z.number().nonnegative(),
  isEmergency: z.boolean(),
  costsExVatDkk: z.object({
    materials: z.number().nonnegative(),
    labor: z.number().nonnegative(),
    fleet: z.number().nonnegative(),
    subcontractors: z.number().nonnegative(),
    overhead: z.number().nonnegative(),
    totalCogs: z.number().nonnegative(),
  }),
  economics: z.object({
    targetGrossMargin: z.number().min(0).max(0.90),
    projectedGrossProfitDkk: z.number(),
    sellPriceExVatMidDkk: z.number().nonnegative(),
    sellPriceExVatMinDkk: z.number().nonnegative(),
    sellPriceExVatMaxDkk: z.number().nonnegative(),
    vatRate: z.number().min(0).max(0.5),
    sellPriceIncVatMidDkk: z.number().nonnegative(),
    sellPriceIncVatMinDkk: z.number().nonnegative(),
    sellPriceIncVatMaxDkk: z.number().nonnegative(),
  }),
  duration: z.object({
    estimatedHoursMin: z.number().nonnegative(),
    estimatedHoursMax: z.number().nonnegative(),
    activeSiteDaysMin: z.number().int().positive(),
    activeSiteDaysMax: z.number().int().positive(),
    curingAndLeadDays: z.number().int().nonnegative(),
    calendarDaysMin: z.number().int().positive(),
    calendarDaysMax: z.number().int().positive(),
  }),
  riskAndContingency: z.object({
    contingencyPct: z.number().min(0).max(0.5),
    contingencyMinIncVatDkk: z.number().nonnegative(),
    contingencyMaxIncVatDkk: z.number().nonnegative(),
    worstCaseIncVatMaxDkk: z.number().nonnegative(),
    riskFactors: z.array(ComputedRiskFactorSchema),
    inclusionsDa: z.string(),
    exclusionsDa: z.string(),
  }),
  lineItems: z.array(UnitEconomicsLineItemSchema),
  laborBreakdown: z.array(Ok25LaborBreakdownItemSchema).optional(),
  contingencyPolicy: ContingencyPolicyResultSchema.optional(),
  municipalAccess: MunicipalAccessAllowanceResultSchema.optional(),
  hiddenDefectAssessments: z.array(HiddenDefectAssessmentSchema).optional(),
  safetyGates: z.array(SafetyGateItemSchema).optional(),
  structuredLedger: StructuredLedgerSchema.optional(),
});
export type UnitEconomicsQuoteResult = z.infer<typeof UnitEconomicsQuoteResultSchema>;

export const DocumentTypeSchema = z.enum([
  'supplier_pricelist',
  'supplier_invoice',
  'payroll_sheet',
  'fleet_ledger',
  'past_quote',
]);
export type CostDocumentType = z.infer<typeof DocumentTypeSchema>;

export const NormalizedCostRowSchema = z.object({
  rowIndex: z.number().int().nonnegative(),
  targetTable: z.enum([
    'supplier_materials',
    'labor_roles',
    'fleet_cost_profiles',
    'subcontractor_rates',
  ]),
  rawRow: z.record(z.string(), z.string()),
  normalized: z.record(z.string(), z.unknown()),
  confidence: z.number().min(0).max(1),
  validationErrors: z.array(z.string()),
  priceDeltaPct: z.number().nullable(),
  reviewStatus: z.enum(['auto_valid', 'needs_review']),
  costBasis: CostBasisSchema.optional(),
});
export type NormalizedCostRow = z.infer<typeof NormalizedCostRowSchema>;
