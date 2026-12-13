import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import {
  inferenceEuZdrMultimodalJson,
  hasEuZdrMultimodalProviderConfigured,
  type EuZdrInferencePolicyConfig,
  type EuZdrRouteProof,
  type MultimodalContentPart,
} from './inference';
import {
  VideoInspectionResultSchema,
  type BuildingType,
  type InspectionDiscrepancy,
  type InspectionPassStage,
  type PriorClaims,
  type PropertyEra,
  type RecaptureRequestObject,
  type SuspectedHazardObject,
  type UnitEconomicsQuoteResult,
  type VideoInspectionResult,
} from '@/contracts/unit-economics';
import {
  getContactConversationContextRecord,
  getContactMediaFileRecord,
  getTenantAndContactForMediaEscalationRecord,
  listRecentContactMediaInspectionsRecord,
  saveContactMediaInspectionRecord,
} from '@/lib/db/trusted-records';
import { tryCalculateTenantUnitEconomics } from '@/lib/quotes/unit-economics-engine';
import { resolveTrustedVisualScopeValue } from '@/lib/identity/customer-linking';
import {
  preprocessMediaForEuInspection,
  type EuPreprocessPolicyConfig,
  type LocalEuOcrExtractor,
  type MediaStreamAudit,
  type PreprocessedEuMediaResult,
  type RedactionBox,
  type SanitizedAsbestosStampCandidate,
  type SanitizedConstructionOcrEvidence,
  type VideoKeyframeExtractor,
} from '@/lib/media/privacy-scrub';
import { recordEscalation } from './escalation';

const KNOWN_RISK_KEYS = [
  'hidden_moisture_rot',
  'relocate_plumbing',
  'legacy_wiring',
  'move_installations',
  'uneven_subfloor',
  'poor_soil_piling',
  'add_wetroom',
  'asbestos_abatement',
  'damaged_rafters',
  'hidden_structural',
  'subfloor_prep',
  'severe_structural_emergency',
  'load_bearing_beam',
  'hidden_damp_mold',
] as const;

export type RegulatoryRiskTier =
  | 'TIER_1_STOP_WORK'
  | 'TIER_2_AUTHORIZATION_GATE'
  | 'TIER_3_INVESTIGATION_RESERVE';

export type EpistemicVerificationState =
  | 'VISUAL_CONFIRMED'
  | 'VISUAL_SUSPECT_LAB_OR_DRAWING_REQUIRED'
  | 'CONCEALED_UNINSPECTABLE';

export type SafetyGateCode =
  | 'ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'
  | 'APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED'
  | 'VERIFY_PE_CONTINUITY_AUTHORIZED_EL'
  | 'AEGTE_HUSSVAMP_TIER1_STOP_WORK_INSURANCE_GATE'
  | 'MANUAL_STAIR_HAUL_PROHIBITED_ASSESSMENT'
  | 'BEK810_SOURCE_SORTING_REQUIRED';

export interface SafetyGateRecord {
  code: SafetyGateCode;
  status: 'active_blocked' | 'cleared_by_qualified_verification';
  tier: RegulatoryRiskTier;
  epistemicState: EpistemicVerificationState;
  summaryDa: string;
  requiredActionDa: string;
  preservedFromPriorPass: boolean;
  priorGateMediaId?: string | null;
  details: Record<string, unknown>;
}

export interface InspectionEvidenceGap {
  code:
    | 'MISSING_WETROOM_DRAIN_AND_30MM_THRESHOLD'
    | 'MISSING_ATTIC_ROOF_UNDERSIDE_AND_STAMP'
    | 'MISSING_ELECTRICAL_PANEL_3S_OCR'
    | 'MISSING_STAIRS_TO_CURB_ACCESS_WALK'
    | 'MISSING_STRUCTURAL_WALL_AND_WEBLAGER_CONTEXT'
    | 'MISSING_LOFT_BEAM_POCKET_MACRO';
  domain:
    | 'wetroom_macro'
    | 'attic_asbestos'
    | 'electrical_panel_ocr'
    | 'stairs_to_curb_access'
    | 'structural_timber';
  reasonDa: string;
}

export interface Pass2RecapturePrompt {
  gapCode: InspectionEvidenceGap['code'];
  domain: InspectionEvidenceGap['domain'];
  reasonDa: string;
  titleDa: string;
  instructionDa: string;
  durationSeconds: { min: number; max: number };
  steadyHoldSeconds?: number;
  usesSanitizedLocalOcr: boolean;
  ocrBoundary?: 'EU_SANITIZED_LOCAL_OCR_PRIVACY_002';
  safetyConstraintsDa: string;
  checklistItemsDa: string[];
}

export interface Pass2RecapturePlan {
  recaptureRequired: boolean;
  envelopeSeconds: { min: 15; max: 30 };
  gaps: InspectionEvidenceGap[];
  prompts: Pass2RecapturePrompt[];
}

export interface InspectionLineage {
  inspectionSessionId: string;
  passNumber: 1 | 2;
  mediaId: string | null;
  parentMediaId: string | null;
  tenantId: string | null;
  contactId: string | null;
  relatedMediaIds: string[];
  linkedPass1GapsAddressed: string[];
}

export interface AsbestosProfessionalAction {
  decision: 'cleared_no_asbestos_detected' | 'asbestos_confirmed' | 'inconclusive';
  accreditedLabName: string;
  sampleReportRef: string;
  verifiedByAuthorizedPerson: string;
  sampleDateIso?: string;
}

export interface StructuralReviewVerification {
  qualifiedReviewerName: string;
  certificateId: string;
  officialDrawingsChecked: boolean;
  drawingArchiveSource: 'weblager.dk' | 'public.filarkiv.dk' | 'other_official';
  drawingArchiveRef: string;
  conclusion: 'non_load_bearing_cleared' | 'load_bearing_requires_beam_and_permit';
}

export interface PermitDeterminationVerification {
  status: 'approved' | 'exempt_confirmed' | 'pending' | 'rejected';
  permitRef?: string;
  authority?: string;
}

export interface ElectricalPeVerification {
  continuityVerified: boolean;
  authorizedInstallerName: string;
  authorizedInstallerLicense: string;
  measurementMethod: 'pe_continuity_and_loop_impedance_test' | 'earth_rod_installed_and_verified';
  measuredAtIso?: string;
}

export interface DryRotInsuranceAndLabVerification {
  insurerNotified: boolean;
  insurerName?: string;
  claimRef?: string;
  mycologicalLabName?: string;
  labReportRef?: string;
  confirmedSpecies?: string | null;
  remediationCleared?: boolean;
}

export interface InspectionContextInput {
  constructionYear?: number | null;
  buildingTypology?:
    | 'apartment'
    | 'single_family_house'
    | 'villa'
    | 'townhouse'
    | 'holiday_home'
    | 'unknown';
  isMultiStoryApartment?: boolean;
  wallRemovalProposed?: boolean;
  proposedScopeCategories?: string[];
  wetroomAreaM2?: number | null;
  wetroomWidthM?: number | null;
  groundedSocketFaceplateObserved?: boolean;
  socketTypeObserved?: 'dk_3pin' | 'schuko' | 'dk_2pin_ungrounded' | 'unknown';
  stairWidthCm?: number | null;
  doorwayWidthCm?: number | null;
  floorNumber?: number | null;
  hasUsableElevator?: boolean | null;
  demolitionWeightKg?: number | null;
  hazardousWasteSuspected?: boolean;
  pre1978ThermoPanesPresent?: boolean;
  municipalPolicy?: {
    municipalityCode?: string;
    wasteNotificationThresholdKg?: number;
    areaThresholdM2?: number;
    roadPermitWorkingDays?: number;
  };
  inspectionPass?: 1 | 2;
  inspectionSessionId?: string;
  parentMediaId?: string | null;
  manualHandlingWorkaroundAccepted?: {
    accepted: boolean;
    method:
      | 'exterior_material_hoist'
      | 'debris_chute'
      | 'crane'
      | 'reduced_format_elevator'
      | 'qualified_assessment_exempt';
    approvedBy: string;
    notes?: string;
  } | null;
  priorClaims?: PriorClaims | null;
  professionalVerification?: {
    asbestosLabAssay?: AsbestosProfessionalAction | null;
    structuralReview?: StructuralReviewVerification | null;
    permitDetermination?: PermitDeterminationVerification | null;
    electricalPeVerification?: ElectricalPeVerification | null;
    dryRotInsuranceAndLab?: DryRotInsuranceAndLabVerification | null;
  } | null;
}

export interface AsbestosGateEvaluation {
  gateActive: boolean;
  abatementWorkflowGated: boolean;
  code: 'ASBESTOS_SUSPECT_LAB_TEST_MANDATORY';
  ocrAloneCanClear: false;
  samplingCostEstimateDkk: { min: 660; max: 1500; unit: 'per_sample_incl_vat' };
  evidenceProvenance: {
    modelObservations: string[];
    ocrCandidates: SanitizedAsbestosStampCandidate[];
    qualifiedProfessionalAction: AsbestosProfessionalAction | null;
    provenanceSeparation: 'model_and_ocr_isolated_from_professional_clearance';
  };
  preservedFromPriorPass: boolean;
  priorGateMediaId: string | null;
}

export interface ApartmentWallStructuralGateEvaluation {
  gateActive: boolean;
  workGateCleared: boolean;
  code: 'APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED';
  isApartment: boolean;
  wallRemovalProposed: boolean;
  officialDrawingsRequired: boolean;
  drawingSources: readonly ['weblager.dk', 'public.filarkiv.dk'];
  certifiedStructuralEngineerRequired: boolean;
  planningLeadTimeEstimate: {
    months: 3;
    isEstimate: true;
    labelDa: string;
  };
  videoConfidenceBypassBlocked: true;
  structuralReviewRecord: StructuralReviewVerification | null;
  permitDeterminationRecord: PermitDeterminationVerification | null;
}

export interface ProtectiveEarthGateEvaluation {
  gateActive: boolean;
  code: 'VERIFY_PE_CONTINUITY_AUTHORIZED_EL';
  faceplatesProveContinuity: false;
  pre1975OrUnknownAge: boolean;
  groundedSocketFaceplateObserved: boolean;
  authorizedVerificationRecord: ElectricalPeVerification | null;
}

export interface DryRotStopWorkGateEvaluation {
  gateActive: boolean;
  code: 'AEGTE_HUSSVAMP_TIER1_STOP_WORK_INSURANCE_GATE';
  tier: 'TIER_1_STOP_WORK' | null;
  evidenceStrength: 'positive_suspect' | 'ambiguous_suspect' | 'absent';
  stopWorkActive: boolean;
  doNotDisturbOrCover: boolean;
  speciesConfirmedFromVideo: false;
  insurerNotificationRequired: boolean;
  insuranceChannels: readonly ['svampeforsikring', 'ejerskifteforsikring'];
  mycologicalLabRequired: boolean;
  renderedInstructionDa: string;
  professionalRecord: DryRotInsuranceAndLabVerification | null;
}

export interface StairAndWasteAccessEvaluation {
  stairGateActive: boolean;
  stairGateCode: 'MANUAL_STAIR_HAUL_PROHIBITED_ASSESSMENT' | null;
  manualStairHaulBlocked: boolean;
  requiresManualHandlingAssessment: boolean;
  stairWidthCm: number | null;
  doorwayWidthCm: number | null;
  floorNumber: number | null;
  hasUsableElevator: boolean | null;
  meetsBek1989Walkway80Cm: boolean | null;
  meetsTrolleyClearance85Cm: boolean | null;
  isUniversalWidthStatute: false;
  ruleBasis: {
    walkwayMin80Cm: string;
    trolleyClearance85Cm: string;
    manualStairCarryBan: string;
  };
  hoistAndChutePlan: string[];
  workaroundAccepted: InspectionContextInput['manualHandlingWorkaroundAccepted'];
  wasteGateActive: boolean;
  wasteGateCode: 'BEK810_SOURCE_SORTING_REQUIRED' | null;
  demolitionWeightKg: number | null;
  wasteThresholdKg: number;
  sourceSortingRequired: boolean;
  requiredSourceFractions: string[];
  municipalWasteNoticeLeadWeeks: number | null;
  hazardousWasteControlsActive: boolean;
  hazardousWasteControlsIndependent: true;
  hazardousWasteTriggers: string[];
}

export interface EnrichedVideoInspectionResult extends VideoInspectionResult {
  inspection_pass: 1 | 2;
  inspection_lineage: InspectionLineage;
  pass1_observations: string[];
  evidence_gaps: InspectionEvidenceGap[];
  pass2_recapture_plan: Pass2RecapturePlan;
  regulatory_risk_tier: RegulatoryRiskTier;
  epistemic_verification_state: EpistemicVerificationState;
  mandatory_gate_codes: SafetyGateCode[];
  safety_gates: string[];
  safety_gate_records: SafetyGateRecord[];
  asbestos_gate: AsbestosGateEvaluation;
  structural_wall_gate: ApartmentWallStructuralGateEvaluation;
  protective_earth_gate: ProtectiveEarthGateEvaluation;
  dry_rot_gate: DryRotStopWorkGateEvaluation;
  access_and_waste_gates: StairAndWasteAccessEvaluation;
  eu_privacy_audit?: MediaStreamAudit;
  eu_route_proof?: EuZdrRouteProof;
}

export interface PriorInspectionRef {
  mediaId: string;
  inspection: Partial<EnrichedVideoInspectionResult> & VideoInspectionResult;
}

export function buildKimiInspectionSystemPrompt(availableCatalogIds: readonly string[]): string {
  return `You are a senior Danish construction & renovation estimator (byggesagkyndig) inspecting EU-scrubbed, audio-free site keyframes and sanitized construction markings from a homeowner walkthrough for scoping and hidden-risk triage.
NEVER invent or output DKK prices or final krone quotes. Only classify the job, estimate physical scope/dimensions visible, assess site complexity, detect emergencies, log concrete evidence gaps for Pass 2 recapture, and flag hidden risks that could increase final cost once walls/floors/roofs are opened.

MANDATORY EPISTEMIC & REGULATORY RULES (DANISH BR18 / SBi 252 / BEK 1002 / BEK 1082):
1. Pre-1990 or unknown-age surfaces (eternit, tiles, pipe insulation, boards) can NEVER be cleared as asbestos-free visually or by OCR alone. However, do NOT blindly assume a home is pre-1990 or damaged when prior_claims confirm a post-1990 build and the visuals look modern and clean.
2. Apartment interior wall removals can NEVER be cleared as non-load-bearing from video/photos alone; official drawings (weblager.dk / public.filarkiv.dk) and a certified structural engineer are required.
3. Grounded 3-hole DK or Schuko socket faceplates in pre-1975 or unknown-age buildings NEVER prove protective earth (PE) continuity.
4. Any suspected ægte hussvamp (Serpula lacrymans) markers (rusty fruiting body, orange spore dust, gray brick-crossing strands, cubical brown rot) must be flagged ONLY as suspected Tier 1 stop-work — NEVER state species is confirmed from video alone.
5. Note missing evidence gaps (wetroom drain & 30 mm doorway threshold, attic roof underside, 3-second steady electrical panel shot, stairs-to-curb access walk).
6. PRIOR CONTEXT & HUMBLE CONTRAST CHECKING: Compare what you see against prior_claims from the customer's earlier chat/call. If the customer expressed uncertainty ("ved ikke" / "I don't know"), work warmly with what is visible without nagging. If there is a clear contrast (e.g., claimed 4 m2 vs visually ~10 m2, claimed post-1990 vs visibly pre-1990 materials, claimed cosmetic vs visible damp/water damage), NEVER accuse the customer — log it in discrepancies and write a humble, polite Danish question in gentle_followup_da (e.g., "Du nævnte X, men på billedet ligner det Y — er det vinklen der snyder mig, eller er du sikker på, at dine oplysninger passer?").

ALLOWED catalog_item_id values: ${availableCatalogIds.join(', ') || 'proj-bath, proj-kitchen, proj-extension, proj-roof, proj-renovation, trade-01, trade-02, callout-urgent'}
ALLOWED occluded_risk_flags: ${KNOWN_RISK_KEYS.join(', ')}

Return strictly ONE JSON object with:
- detected_project_category: short Danish title
- catalog_item_id: exact match from ALLOWED list, or null
- estimated_scope_value: positive number (e.g. m2 or hours) or null if impossible to estimate visually
- scope_unit: "m2" | "lm" | "hour" | "fixed" | "callout"
- complexity_factor: number between 0.85 (straightforward) and 1.35 (tight access/older building/complex layout)
- recommended_contingency_pct: number between 0.10 (new clean build) and 0.25 (older home / visible damp / structural unknowns)
- visible_observations: array of concise Danish factual observations seen in the scrubbed keyframes
- occluded_risk_flags: array of matching keys from ALLOWED occluded_risk_flags
- active_emergency_detected: boolean (true ONLY for active water leak, storm roof breach, collapse risk, electrical hazard, or suspected ægte hussvamp)
- emergency_reason: Danish explanation if active_emergency_detected is true, else null
- danish_customer_summary: 1-2 short polite Danish sentences summarizing what is visible and what cannot be seen until opening walls/floors
- discrepancies: optional array (max 3) of { field: "area_m2"|"building_year"|"condition"|"room_type"|"material_hazard", claimedValue, observedVisualCue, severity: "minor"|"material"|"safety_critical", confidence: "low"|"medium"|"high", politeDanishQuestion }
- needs_clarification: boolean (true when a material or safety_critical discrepancy needs polite confirmation)
- gentle_followup_da: short humble Danish verification question (or null if no contrast)
- confidence: number 0..1`;
}

export function buildKimiMediaContentParts(input: {
  mediaKind: 'image' | 'video';
  mimeType: string;
  base64Data: string;
  description?: string;
}): MultimodalContentPart[] {
  const dataUri = `data:${input.mimeType};base64,${input.base64Data}`;
  const textPrompt = input.description?.trim()
    ? `Kundens note: "${input.description.trim()}". Analysér mediet efter instruktionerne og returnér udelukkende JSON.`
    : 'Analysér kundens optagelse/billede efter instruktionerne og returnér udelukkende JSON.';

  return [
    { type: 'text', text: textPrompt },
    input.mediaKind === 'video'
      ? { type: 'video_url', video_url: { url: dataUri } }
      : { type: 'image_url', image_url: { url: dataUri } },
  ];
}

export function buildEuScrubbedMediaContentParts(
  preprocessed: PreprocessedEuMediaResult,
  extraContextSummary?: string,
): MultimodalContentPart[] {
  const typedOcrPayload = JSON.stringify(preprocessed.sanitizedOcr);
  const parts: string[] = [
    'Analysér disse EU-anonymiserede, lydløse stillbilleder (keyframes) uden metadata efter instruktionerne og returnér udelukkende JSON.',
  ];
  if (preprocessed.sanitizedDescription) {
    parts.push(`Kundens rensede note: "${preprocessed.sanitizedDescription}".`);
  }
  if (extraContextSummary) {
    parts.push(`Struktureret kontekst: ${extraContextSummary}`);
  }
  parts.push(`EU-filtrerede bygningsmærkninger (typiseret OCR uden råtekst): ${typedOcrPayload}`);

  return [
    { type: 'text', text: parts.join('\n') },
    ...preprocessed.keyframes.map(
      (frame): MultimodalContentPart => ({
        type: 'image_url',
        image_url: {
          url: `data:${frame.mimeType};base64,${frame.buffer.toString('base64')}`,
        },
      }),
    ),
  ];
}

export function hasMultimodalProviderConfigured(): boolean {
  return hasEuZdrMultimodalProviderConfigured();
}

// ============================================================================
// Deterministic Anti-Hallucination Safety Gate Evaluators (Post-LLM)
// ============================================================================

function collectCorpusText(
  base: VideoInspectionResult,
  description?: string,
): string {
  return [
    base.detected_project_category,
    base.danish_customer_summary,
    base.emergency_reason ?? '',
    ...base.visible_observations,
    description ?? '',
  ]
    .join(' ')
    .toLowerCase();
}

function addRiskKeyBounded(flags: string[], key: (typeof KNOWN_RISK_KEYS)[number]): string[] {
  if (flags.includes(key)) return flags;
  if (flags.length < 10) return [...flags, key];
  return flags;
}

function sanitizeDryRotOverclaimText(text: string): string {
  return text
    .replace(
      /\b(?:bekræftet|sikkert|med\s+sikkerhed|definitivt|påvist)\s+(?:ægte\s+)?hussvamp\b/gi,
      'mistanke om mulig ægte hussvamp (kræver mykologisk laboratorieanalyse — kan ikke bekræftes fra video alene)',
    )
    .replace(
      /\bconfirmed\s+(?:serpula\s+lacrymans|dry\s*rot)\b/gi,
      'suspected destructive dry rot (cannot be species-confirmed from video alone)',
    )
    .replace(
      /\b(?:er\s+asbestfri|uden\s+asbest|garanteret\s+asbestfri|ikke\s+asbest)\b/gi,
      'kan ikke erklæres asbestfri visuelt uden laboratorieanalyse',
    );
}

export function extractPriorClaimsFromConversation(input: {
  sharedMemorySummary?: string;
  recentCustomerMessages?: string[];
  description?: string;
}): PriorClaims {
  const combined = [
    input.sharedMemorySummary ?? '',
    ...(input.recentCustomerMessages ?? []),
    input.description ?? '',
  ]
    .filter(Boolean)
    .join(' \n ');
  const lower = combined.toLowerCase();

  let areaM2: number | null = null;
  const areaMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:m2|m²|kvm|kvadratmeter|sq\s*m)/i);
  if (areaMatch) {
    const parsed = Number(areaMatch[1].replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 10_000) areaM2 = parsed;
  }

  let buildingYear: number | null = null;
  const yearMatch = combined.match(
    /(?:bygget\s+(?:i\s+)?|opført\s+(?:i\s+)?|fra\s+|built\s+(?:in\s+)?|år\s+)?\b(18\d{2}|19\d{2}|20[0-2]\d)\b/i,
  );
  if (yearMatch) {
    const y = Number(yearMatch[1]);
    if (y >= 1800 && y <= 2030) buildingYear = y;
  }

  let roomType: string | null = null;
  const roomMatchers: ReadonlyArray<[RegExp, string]> = [
    [/\b(badeværelse|vådrum|bruseniche|bathroom)\b/i, 'badeværelse'],
    [/\b(køkken|kitchen)\b/i, 'køkken'],
    [/\b(tag|tagrenovering|eternit|roof)\b/i, 'tag'],
    [/\b(kælder|basement)\b/i, 'kælder'],
    [/\b(stue|værelse|entre|gang|living\s*room)\b/i, 'opholdsrum'],
  ];
  for (const [pattern, label] of roomMatchers) {
    if (pattern.test(lower)) {
      roomType = label;
      break;
    }
  }

  let statedCondition: PriorClaims['statedCondition'] = null;
  if (/\b(vandskade|fugt|skimmel|råd|utæt|lækage|damp|mold|leak|water\s*damage)\b/i.test(lower)) {
    statedCondition = 'damage_suspected';
  } else if (/\b(totalrenovering|fuld\s+renovering|nyt\s+badeværelse|nyt\s+tag|full\s+renovation)\b/i.test(lower)) {
    statedCondition = 'major_renovation';
  } else if (/\b(reparation|skifte\s+hane|fix|repair|lille\s+ting)\b/i.test(lower)) {
    statedCondition = 'minor_repair';
  } else if (/\b(kosmetisk|bare\s+male|malerarbejde|opfriskning|cosmetic|just\s+paint)\b/i.test(lower)) {
    statedCondition = 'cosmetic';
  }

  const customerUncertainty =
    /\b(ved\s+(?:det\s+)?ikke|aner\s+(?:det\s+)?ikke|har\s+ikke\s+forstand|ikke\s+sikker|don'?t\s+know|not\s+sure|no\s+idea|se\s+hvad\s+du\s+kan\s+gøre|see\s+what\s+you\s+can\s+do)\b/i.test(
      lower,
    );

  return {
    areaM2,
    roomType,
    buildingYear,
    statedCondition,
    customerUncertainty,
    rawNotes: combined.trim() ? combined.trim().slice(0, 1200) : null,
  };
}

export function evaluateDiscrepanciesAndClarification(input: {
  baseInspection: VideoInspectionResult;
  priorClaims?: PriorClaims | null;
}): {
  discrepancies: InspectionDiscrepancy[];
  needs_clarification: boolean;
  gentle_followup_da: string | null;
} {
  const claims = input.priorClaims;
  const filtered: InspectionDiscrepancy[] = (input.baseInspection.discrepancies ?? []).filter(
    (item) => !(item.severity === 'minor' && item.confidence === 'low'),
  );

  // Deterministic area contrast check (>= 45% divergence between claimed m2 and visual estimate)
  if (
    claims?.areaM2 != null &&
    claims.areaM2 > 0 &&
    input.baseInspection.scope_unit === 'm2' &&
    input.baseInspection.estimated_scope_value != null &&
    input.baseInspection.estimated_scope_value > 0 &&
    !filtered.some((d) => d.field === 'area_m2')
  ) {
    const claimed = claims.areaM2;
    const observed = input.baseInspection.estimated_scope_value;
    const ratioDiff = Math.abs(observed - claimed) / Math.max(claimed, 1);
    if (ratioDiff >= 0.45) {
      filtered.push({
        field: 'area_m2',
        claimedValue: `${claimed} m²`,
        observedVisualCue: `Visuelt estimat på ca. ${observed} m²`,
        severity: 'material',
        confidence: 'medium',
        politeDanishQuestion:
          `Du nævnte ca. ${claimed} m², men på billedet ligner det nærmere ${observed} m² — er det vinklen der snyder mig, eller er du sikker på, at dine mål passer?`,
      });
    }
  }

  const bounded = filtered.slice(0, 3);
  const severityRank: Record<InspectionDiscrepancy['severity'], number> = {
    safety_critical: 3,
    material: 2,
    minor: 1,
  };
  const topDiscrepancy = [...bounded].sort(
    (a, b) => severityRank[b.severity] - severityRank[a.severity],
  )[0];

  const needsClarification = Boolean(
    input.baseInspection.needs_clarification ||
      bounded.some((d) => d.severity === 'material' || d.severity === 'safety_critical'),
  );
  const gentleFollowup =
    input.baseInspection.gentle_followup_da?.trim() ||
    (needsClarification ? topDiscrepancy?.politeDanishQuestion ?? null : null);

  return {
    discrepancies: bounded,
    needs_clarification: needsClarification,
    gentle_followup_da: gentleFollowup ? gentleFollowup.slice(0, 260) : null,
  };
}

export function evaluateAsbestosGate(input: {
  baseInspection: VideoInspectionResult;
  context?: InspectionContextInput;
  sanitizedOcr?: SanitizedConstructionOcrEvidence;
  priorInspections?: PriorInspectionRef[];
  description?: string;
}): AsbestosGateEvaluation {
  const ctx = input.context;
  const corpus = collectCorpusText(input.baseInspection, input.description);
  const ocrCandidates = input.sanitizedOcr?.asbestosStampCandidates ?? [];
  const profAction = ctx?.professionalVerification?.asbestosLabAssay ?? null;

  // Check if any prior inspection in lineage already raised an active asbestos gate
  const priorAsbestos = (input.priorInspections ?? []).find(
    (p) =>
      p.inspection.asbestos_gate?.gateActive === true ||
      p.inspection.mandatory_gate_codes?.includes('ASBESTOS_SUSPECT_LAB_TEST_MANDATORY'),
  );
  const preservedFromPriorPass = Boolean(priorAsbestos);
  const priorGateMediaId = priorAsbestos?.mediaId ?? null;

  const year = ctx?.constructionYear ?? ctx?.priorClaims?.buildingYear ?? null;
  const hasVisualEraOrHazardContradiction = (input.baseInspection.discrepancies ?? []).some(
    (d) =>
      (d.field === 'building_year' || d.field === 'material_hazard') &&
      (d.severity === 'material' || d.severity === 'safety_critical'),
  );
  const isPre1990OrUnknown =
    year === undefined || year === null || year < 1990 || hasVisualEraOrHazardContradiction;

  const scopeCategories = (ctx?.proposedScopeCategories ?? []).map((s) => s.toLowerCase());
  const affectedAssemblyFromScope = scopeCategories.some((c) =>
    [
      'roof',
      'tag',
      'eternit',
      'wetroom',
      'bathroom',
      'badeværelse',
      'tiles',
      'fliser',
      'pipe_insulation',
      'rørisolering',
      'asbestos',
      'ceiling_boards',
      'renovation',
    ].includes(c),
  );

  const affectedAssemblyFromCatalog =
    input.baseInspection.catalog_item_id === 'proj-roof' ||
    input.baseInspection.catalog_item_id === 'proj-bath' ||
    input.baseInspection.catalog_item_id === 'proj-renovation';

  const affectedAssemblyFromText =
    /(?:eternit|bølgeplade|skifer|tagplade|tag-på-tag|kiselgur|asbest|rørisolering|fliseklæb|fliser|understrygning|magnesit|asbestolux|navilite|dæmpa|loftsbræt|badeværelse|vådrum|\btag(?:et|sten|værk|renovering)?\b)/i.test(
      corpus,
    ) ||
    input.baseInspection.occluded_risk_flags.includes('asbestos_abatement') ||
    ocrCandidates.length > 0 ||
    (input.sanitizedOcr?.materialMarkers ?? []).some((m) =>
      ['ETERNIT', 'SWISSPEARL', 'CEMBERIT', 'ALFIX', 'PUKKILA', 'ASBESTOLUX', 'NAVILITE'].includes(
        m,
      ),
    );

  const hasSuspectExposure =
    preservedFromPriorPass ||
    ocrCandidates.some((c) => c.patternKind === 'suspect_5_to_7_digit') ||
    (isPre1990OrUnknown &&
      (affectedAssemblyFromScope || affectedAssemblyFromCatalog || affectedAssemblyFromText));

  const clearedByQualifiedAssay =
    profAction !== null &&
    profAction.decision === 'cleared_no_asbestos_detected' &&
    Boolean(profAction.accreditedLabName?.trim()) &&
    Boolean(profAction.sampleReportRef?.trim()) &&
    Boolean(profAction.verifiedByAuthorizedPerson?.trim());

  const confirmedAsbestosByAssay = profAction?.decision === 'asbestos_confirmed';

  // OCR alone or repeated Pass 2 upload NEVER clears an asbestos gate
  const gateActive = (hasSuspectExposure || confirmedAsbestosByAssay) && !clearedByQualifiedAssay;

  return {
    gateActive,
    abatementWorkflowGated: gateActive,
    code: 'ASBESTOS_SUSPECT_LAB_TEST_MANDATORY',
    ocrAloneCanClear: false,
    samplingCostEstimateDkk: { min: 660, max: 1500, unit: 'per_sample_incl_vat' },
    evidenceProvenance: {
      modelObservations: input.baseInspection.visible_observations.slice(0, 12),
      ocrCandidates,
      qualifiedProfessionalAction: profAction,
      provenanceSeparation: 'model_and_ocr_isolated_from_professional_clearance',
    },
    preservedFromPriorPass,
    priorGateMediaId,
  };
}

export function evaluateApartmentWallStructuralGate(input: {
  baseInspection: VideoInspectionResult;
  context?: InspectionContextInput;
  priorInspections?: PriorInspectionRef[];
  description?: string;
}): ApartmentWallStructuralGateEvaluation {
  const ctx = input.context;
  const corpus = collectCorpusText(input.baseInspection, input.description);

  const priorWallGate = (input.priorInspections ?? []).find(
    (p) =>
      p.inspection.structural_wall_gate?.gateActive === true ||
      p.inspection.mandatory_gate_codes?.includes('APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED'),
  );

  const isApartment =
    ctx?.buildingTypology === 'apartment' ||
    ctx?.isMultiStoryApartment === true ||
    /(?:etageejendom|lejlighed|ejerlejlighed|andelsbolig|opgang|bagtrappe|underbo|overbo|\b[1-6]\.\s*sal\b)/i.test(
      corpus,
    );

  const scopeCategories = (ctx?.proposedScopeCategories ?? []).map((s) => s.toLowerCase());
  const wallRemovalProposed =
    ctx?.wallRemovalProposed === true ||
    scopeCategories.includes('wall_removal') ||
    input.baseInspection.occluded_risk_flags.includes('load_bearing_beam') ||
    /(?:nedrive\s+(?:en\s+)?væg|fjerne\s+(?:en\s+)?væg|vælte\s+(?:en\s+)?væg|væggenomslag|køkken-alrum|åbne\s+væg|bærende\s+væg|skillevæg|udmuret\s+bindingsværk)/i.test(
      corpus,
    ) ||
    Boolean(priorWallGate);

  const triggered = Boolean(isApartment && wallRemovalProposed);

  const structuralReview = ctx?.professionalVerification?.structuralReview ?? null;
  const permitDetermination = ctx?.professionalVerification?.permitDetermination ?? null;

  const hasQualifiedReview =
    structuralReview !== null &&
    structuralReview.officialDrawingsChecked === true &&
    Boolean(structuralReview.qualifiedReviewerName?.trim()) &&
    Boolean(structuralReview.certificateId?.trim()) &&
    Boolean(structuralReview.drawingArchiveRef?.trim());

  const hasPermitClearance =
    permitDetermination !== null &&
    (permitDetermination.status === 'approved' || permitDetermination.status === 'exempt_confirmed') &&
    Boolean(permitDetermination.permitRef?.trim());

  const workGateCleared = !triggered || (hasQualifiedReview && hasPermitClearance);
  const gateActive = triggered && !workGateCleared;

  return {
    gateActive,
    workGateCleared,
    code: 'APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED',
    isApartment,
    wallRemovalProposed,
    officialDrawingsRequired: triggered,
    drawingSources: ['weblager.dk', 'public.filarkiv.dk'],
    certifiedStructuralEngineerRequired: triggered,
    planningLeadTimeEstimate: {
      months: 3,
      isEstimate: true,
      labelDa:
        'Ca. 3 måneders planlægningsestimat (vejledende) til indhentning af tegninger, certificeret statiker (BR18 KK2/KK3) og kommunal byggetilladelse',
    },
    videoConfidenceBypassBlocked: true,
    structuralReviewRecord: structuralReview,
    permitDeterminationRecord: permitDetermination,
  };
}

export function evaluateProtectiveEarthContinuityGate(input: {
  baseInspection: VideoInspectionResult;
  context?: InspectionContextInput;
  priorInspections?: PriorInspectionRef[];
  description?: string;
}): ProtectiveEarthGateEvaluation {
  const ctx = input.context;
  const corpus = collectCorpusText(input.baseInspection, input.description);
  const year = ctx?.constructionYear;
  const pre1975OrUnknownAge = year === undefined || year === null || year < 1975;

  const priorPeGate = (input.priorInspections ?? []).find(
    (p) =>
      p.inspection.protective_earth_gate?.gateActive === true ||
      p.inspection.mandatory_gate_codes?.includes('VERIFY_PE_CONTINUITY_AUTHORIZED_EL'),
  );

  const groundedSocketFaceplateObserved =
    ctx?.groundedSocketFaceplateObserved === true ||
    ctx?.socketTypeObserved === 'dk_3pin' ||
    ctx?.socketTypeObserved === 'schuko' ||
    /(?:3-benet|3-hullers|3-pin|smiley\s*stik|type-k|schuko|stikkontakt\s+med\s+jord|jordet\s+stikkontakt|jordben|pindjord)/i.test(
      corpus,
    ) ||
    Boolean(priorPeGate);

  const peVerification = ctx?.professionalVerification?.electricalPeVerification ?? null;
  const clearedByAuthorizedElectrician =
    peVerification !== null &&
    peVerification.continuityVerified === true &&
    Boolean(peVerification.authorizedInstallerLicense?.trim()) &&
    Boolean(peVerification.authorizedInstallerName?.trim());

  const gateActive =
    pre1975OrUnknownAge && groundedSocketFaceplateObserved && !clearedByAuthorizedElectrician;

  return {
    gateActive,
    code: 'VERIFY_PE_CONTINUITY_AUTHORIZED_EL',
    faceplatesProveContinuity: false,
    pre1975OrUnknownAge,
    groundedSocketFaceplateObserved,
    authorizedVerificationRecord: peVerification,
  };
}

export function evaluateDryRotStopWorkGate(input: {
  baseInspection: VideoInspectionResult;
  context?: InspectionContextInput;
  priorInspections?: PriorInspectionRef[];
  description?: string;
}): DryRotStopWorkGateEvaluation {
  const ctx = input.context;
  const corpus = collectCorpusText(input.baseInspection, input.description);

  const priorDryRot = (input.priorInspections ?? []).find(
    (p) =>
      p.inspection.dry_rot_gate?.gateActive === true ||
      p.inspection.mandatory_gate_codes?.includes('AEGTE_HUSSVAMP_TIER1_STOP_WORK_INSURANCE_GATE'),
  );

  const positiveCue =
    /(?:ægte\s*hussvamp|hussvamp|serpula\s+lacrymans|kanelbrunt\s+frugtlegeme|rustbrunt\s+(?:spore)?støv|sporestøv|strenge\s+(?:over|på)\s+mur|myceliestrenge|terningbrud|brunmuld|cubical\s+brown\s+rot|gule\s+dråber\s+på\s+(?:hvidt\s+)?mycelium)/i.test(
      corpus,
    ) || Boolean(priorDryRot);

  const ambiguousCue =
    !positiveCue &&
    /(?:tømmersvamp|hvide\s+strenge|ukendt\s+svamp\s+i\s+(?:spær|træ|loft|kælder)|mycelium\s+(?:på|i)\s+(?:træ|bjælke|mur)|svampeangreb\s+i\s+(?:spær|bjælke|gulv)|destruktiv\s+træsvamp|dry\s*rot)/i.test(
      corpus,
    );

  const evidenceStrength: DryRotStopWorkGateEvaluation['evidenceStrength'] = positiveCue
    ? 'positive_suspect'
    : ambiguousCue
      ? 'ambiguous_suspect'
      : 'absent';

  const professionalRecord = ctx?.professionalVerification?.dryRotInsuranceAndLab ?? null;
  const clearedByInsuranceAndLab =
    professionalRecord !== null &&
    professionalRecord.insurerNotified === true &&
    Boolean(professionalRecord.mycologicalLabName?.trim()) &&
    Boolean(professionalRecord.labReportRef?.trim()) &&
    professionalRecord.remediationCleared === true;

  const triggered = evidenceStrength !== 'absent';
  const gateActive = triggered && !clearedByInsuranceAndLab;

  const renderedInstructionDa = gateActive
    ? 'TIER 1 STOP-WORK (MISTANKE OM ÆGTE HUSSVAMP): Nedriv, skrab, støvsug eller tildæk IKKE det berørte område. Video alene kan IKKE artsbestemme svamp. Anmeld straks mistanken til svampeforsikring / ejerskifteforsikring og afvent akkrediteret mykologisk laboratorieanalyse før alt videre arbejde.'
    : 'Ingen tegn på destruktiv hussvamp observeret i dette trin.';

  return {
    gateActive,
    code: 'AEGTE_HUSSVAMP_TIER1_STOP_WORK_INSURANCE_GATE',
    tier: gateActive ? 'TIER_1_STOP_WORK' : null,
    evidenceStrength,
    stopWorkActive: gateActive,
    doNotDisturbOrCover: gateActive,
    speciesConfirmedFromVideo: false,
    insurerNotificationRequired: gateActive,
    insuranceChannels: ['svampeforsikring', 'ejerskifteforsikring'],
    mycologicalLabRequired: gateActive,
    renderedInstructionDa,
    professionalRecord,
  };
}

export function evaluateStairAndWasteAccessGates(input: {
  baseInspection: VideoInspectionResult;
  context?: InspectionContextInput;
  asbestosGate: AsbestosGateEvaluation;
  description?: string;
}): StairAndWasteAccessEvaluation {
  const ctx = input.context;
  const corpus = collectCorpusText(input.baseInspection, input.description);

  const stairWidthCm = ctx?.stairWidthCm ?? null;
  const doorwayWidthCm = ctx?.doorwayWidthCm ?? null;
  const floorNumber = ctx?.floorNumber ?? null;
  const hasUsableElevator = ctx?.hasUsableElevator ?? null;

  const meetsBek1989Walkway80Cm = stairWidthCm !== null ? stairWidthCm >= 80 : null;
  const meetsTrolleyClearance85Cm =
    stairWidthCm !== null && doorwayWidthCm !== null
      ? stairWidthCm >= 85 && doorwayWidthCm >= 85
      : stairWidthCm !== null
        ? stairWidthCm >= 85
        : doorwayWidthCm !== null
          ? doorwayWidthCm >= 85
          : null;

  const isApartmentOrElevated =
    ctx?.buildingTypology === 'apartment' ||
    ctx?.isMultiStoryApartment === true ||
    (floorNumber !== null && floorNumber >= 1) ||
    /(?:etageejendom|bagtrappe|opgang|\b[1-6]\.\s*sal\b)/i.test(corpus);

  const narrowStairOrDoorway =
    (stairWidthCm !== null && stairWidthCm < 85) ||
    (doorwayWidthCm !== null && doorwayWidthCm < 85) ||
    /(?:smal\s+(?:bag)?trappe|snæver\s+trappe|bagtrappe|døråbning\s+under\s+85)/i.test(corpus);

  const missingUsableLiftOnUpperFloor =
    (hasUsableElevator === false && (isApartmentOrElevated || floorNumber === null)) ||
    /(?:ingen\s+elevator|mangler\s+elevator|uden\s+elevator)/i.test(corpus);

  // If on ground floor (floorNumber === 0) with wide >=85cm route and not apartment stairs, missing lift does not block
  const groundFloorWideClear =
    floorNumber === 0 &&
    (stairWidthCm === null || stairWidthCm >= 85) &&
    (doorwayWidthCm === null || doorwayWidthCm >= 85);

  const stairGateActive =
    narrowStairOrDoorway || (!groundFloorWideClear && missingUsableLiftOnUpperFloor);

  const workaroundAccepted = ctx?.manualHandlingWorkaroundAccepted ?? null;
  const manualStairHaulBlocked = stairGateActive && !(workaroundAccepted?.accepted === true);

  const hoistAndChutePlan: string[] = [];
  if (stairGateActive) {
    hoistAndChutePlan.push(
      'Arbejdsmiljøvurdering af manuel håndtering påkrævet (BFA juni 2026 / AT VEJ nr. 9207 forbyder manuel bæring af materialer og affald på trapper).',
    );
    hoistAndChutePlan.push(
      'Planlæg udvendigt materialehejs, nedfaldsskakt (nedfaldsskakt), stillads eller kran/reducerede pladeformater.',
    );
    if (isApartmentOrElevated) {
      hoistAndChutePlan.push(
        `Søg kommunal tilladelse til råden over vejareal ved opsætning på gade/fortov (typisk ${ctx?.municipalPolicy?.roadPermitWorkingDays ?? 10}–15 arbejdsdage).`,
      );
    }
  }

  // Demolition weight > 1,000 kg (> 1 ton) threshold — strictly independent of stair handling & hazardous waste
  const wasteThresholdKg = ctx?.municipalPolicy?.wasteNotificationThresholdKg ?? 1000;
  const demolitionWeightKg = ctx?.demolitionWeightKg ?? null;

  const weightExceedsThreshold =
    demolitionWeightKg !== null
      ? demolitionWeightKg > wasteThresholdKg
      : /(?:over\s+1\s*ton|>\s*1\s*ton|mere\s+end\s+1\s*ton|over\s+1\.?000\s*kg)/i.test(corpus);

  const wasteGateActive = weightExceedsThreshold;
  const requiredSourceFractions = wasteGateActive
    ? [
        'Gipsplader (skal opbevares overdækket jf. BEK 810 § 66 stk. 8)',
        'Fibergips & mineraluld',
        'Glas, plast, fliser, glaseret tegl og sanitet (må ikke blandes til eftersortering)',
        'Brændbart affald i klare gennemsigtige sække',
        'Rent beton/murbrok i separat fraktion',
      ]
    : [];

  // Hazardous waste controls remain completely independent of the >1,000 kg sorting threshold
  const hazardousWasteTriggers: string[] = [];
  if (input.asbestosGate.gateActive || ctx?.hazardousWasteSuspected) {
    hazardousWasteTriggers.push(
      'Asbest/miljøfarligt affald: kræver miljøscreening (BEK 496/2024), dobbeltemballering i ≥0,095 mm mærket plast og adskillelse fra almindelige containere (uanset vægt under eller over 1 ton).',
    );
  }
  if (ctx?.pre1978ThermoPanesPresent || /(?:termorude.*19[5-7]\d|pcb)/i.test(corpus)) {
    hazardousWasteTriggers.push(
      'PCB-risiko i 1950–1977 termoruder/fuger: særskilt miljøscreening og kommunal anmeldelse påkrævet uanset ton-grænse.',
    );
  }

  return {
    stairGateActive,
    stairGateCode: stairGateActive ? 'MANUAL_STAIR_HAUL_PROHIBITED_ASSESSMENT' : null,
    manualStairHaulBlocked,
    requiresManualHandlingAssessment: stairGateActive,
    stairWidthCm,
    doorwayWidthCm,
    floorNumber,
    hasUsableElevator,
    meetsBek1989Walkway80Cm,
    meetsTrolleyClearance85Cm,
    isUniversalWidthStatute: false,
    ruleBasis: {
      walkwayMin80Cm:
        'BEK nr. 1989 § 48 kræver min. 80 cm bredde på byggepladsens færdsels-/transportvej (ikke en universel breddelov for alle boligtrapper).',
      trolleyClearance85Cm:
        'Side-tippende gips-/pladevogne kræver praktisk fribredde ≥ 85 cm i døråbninger/sving (arbejdsplads- og udstyrsvejledning, ikke universel lovgrænse).',
      manualStairCarryBan:
        'BFA Bygge & Anlæg (juni 2026) & AT VEJ nr. 9207 (feb. 2026) forbyder planlagt manuel bæring af byggematerialer, maskiner og byggeaffald på trapper.',
    },
    hoistAndChutePlan,
    workaroundAccepted,
    wasteGateActive,
    wasteGateCode: wasteGateActive ? 'BEK810_SOURCE_SORTING_REQUIRED' : null,
    demolitionWeightKg,
    wasteThresholdKg,
    sourceSortingRequired: wasteGateActive,
    requiredSourceFractions,
    municipalWasteNoticeLeadWeeks: wasteGateActive ? 2 : null,
    hazardousWasteControlsActive: hazardousWasteTriggers.length > 0,
    hazardousWasteControlsIndependent: true,
    hazardousWasteTriggers,
  };
}

// ============================================================================
// Deterministic Two-Pass Evidence Gap & Guided Danish Re-Capture Planner
// ============================================================================

export function buildPass2RecapturePlan(input: {
  baseInspection: VideoInspectionResult;
  context?: InspectionContextInput;
  sanitizedOcr?: SanitizedConstructionOcrEvidence;
  asbestosGate: AsbestosGateEvaluation;
  structuralGate: ApartmentWallStructuralGateEvaluation;
  peGate: ProtectiveEarthGateEvaluation;
  dryRotGate: DryRotStopWorkGateEvaluation;
  accessWasteGates: StairAndWasteAccessEvaluation;
  description?: string;
}): Pass2RecapturePlan {
  const ctx = input.context;
  const corpus = collectCorpusText(input.baseInspection, input.description);
  const prompts: Pass2RecapturePrompt[] = [];
  const gaps: InspectionEvidenceGap[] = [];

  const isWetroom =
    input.baseInspection.catalog_item_id === 'proj-bath' ||
    (ctx?.proposedScopeCategories ?? []).some((s) => /bath|wetroom|\bbad\b|vådrum/i.test(s)) ||
    /(?:badeværelse|vådrum|bruseniche|gulvafløb|fliser|terrazzo)/i.test(corpus);

  if (
    isWetroom &&
    !/(?:30\s*mm|bassinkant|dørtrin|gulvafløb.*rist\s+løftet)/i.test(corpus)
  ) {
    gaps.push({
      code: 'MISSING_WETROOM_DRAIN_AND_30MM_THRESHOLD',
      domain: 'wetroom_macro',
      reasonDa: 'Manglende næroptagelse af gulvafløb uden rist og 30 mm dørtrinshøjde/bassinkant.',
    });
    prompts.push({
      gapCode: 'MISSING_WETROOM_DRAIN_AND_30MM_THRESHOLD',
      domain: 'wetroom_macro',
      reasonDa: 'Manglende næroptagelse af gulvafløb uden rist og 30 mm dørtrinshøjde/bassinkant.',
      titleDa: 'Vådrum: Gulvafløb & 30 mm dørtrin (15–25 sek.)',
      instructionDa:
        'Optag i 15–25 sek.: (1) Dørtrinnet i gulvhøjde for at vise 30 mm bassindybde/fald og evt. fugtmærker på ganggulv; (2) Ned i gulvafløbet med risten løftet og blitz tændt; (3) Hjørnefuger i brusenichen og evt. rørgennemføringer i gulvet.',
      durationSeconds: { min: 15, max: 25 },
      usesSanitizedLocalOcr: false,
      safetyConstraintsDa: 'Undgå stående vand på el-stik; brug mobilens blitz i afløbet.',
      checklistItemsDa: [
        '30 mm dørtrin og overgang til tilstødende gulv',
        'Gulvafløb med løftet rist og tændt blitz',
        'Væg-gulv hjørnefuger og rørgennemføringer i bruseniche',
      ],
    });
  }

  const needsAtticOrRoofCheck =
    input.asbestosGate.gateActive ||
    input.baseInspection.catalog_item_id === 'proj-roof' ||
    /(?:\btag(?:et|plade|sten|fod|værk|renovering)?\b|eternit|bølgeplade|\bloft(?:srum)?\b|\bspær\b)/i.test(corpus);

  if (needsAtticOrRoofCheck && !/(?:tagpladernes\s+underside|loftsrum\s+underside)/i.test(corpus)) {
    gaps.push({
      code: 'MISSING_ATTIC_ROOF_UNDERSIDE_AND_STAMP',
      domain: 'attic_asbestos',
      reasonDa: 'Manglende optagelse inde fra loftsrum op mod tagpladernes underside / eventuelle stempler.',
    });
    prompts.push({
      gapCode: 'MISSING_ATTIC_ROOF_UNDERSIDE_AND_STAMP',
      domain: 'attic_asbestos',
      reasonDa: 'Manglende optagelse inde fra loftsrum op mod tagpladernes underside / eventuelle stempler.',
      titleDa: 'Loft & tagunderside uden at gå på taget (15–30 sek.)',
      instructionDa:
        'Optag i 15–30 sek. inde fra loftsrummet skråt op mod undersiden af tagpladerne (for at fange skjult tag-på-tag, bagside-malingsdato >89 eller understrygning) samt spær ved tagfod. Kravl ALDRIG op på taget, og rør ikke hvidlærredsbeklædt rørisolering.',
      durationSeconds: { min: 15, max: 30 },
      usesSanitizedLocalOcr: true,
      ocrBoundary: 'EU_SANITIZED_LOCAL_OCR_PRIVACY_002',
      safetyConstraintsDa:
        'Kravl ALDRIG op på taget (asbestrisiko og nedstyrtningsfare). Rør eller tryk aldrig på rørisolering.',
      checklistItemsDa: [
        'Tagpladernes underside set nedefra inde i loftsrummet',
        'Evt. synlig tagplademærkning gennem sikkert tagvindue',
        'Spær og bjælkehoveder ved tagfod med lommelygte/blitz',
      ],
    });
  }

  const needsElectricalCheck =
    input.peGate.gateActive ||
    input.baseInspection.occluded_risk_flags.includes('legacy_wiring') ||
    /(?:eltavle|hpfi|hfi|sikring|stikkontakt|\bel\b|el-?installation|køkken|badeværelse|vådrum|totalrenovering)/i.test(corpus);

  if (needsElectricalCheck && !input.sanitizedOcr?.electricalPanel) {
    gaps.push({
      code: 'MISSING_ELECTRICAL_PANEL_3S_OCR',
      domain: 'electrical_panel_ocr',
      reasonDa: 'Manglende roligt 3-sekunders nærbillede af eltavle til lokal EU-OCR.',
    });
    prompts.push({
      gapCode: 'MISSING_ELECTRICAL_PANEL_3S_OCR',
      domain: 'electrical_panel_ocr',
      reasonDa: 'Manglende roligt 3-sekunders nærbillede af eltavle til lokal EU-OCR.',
      titleDa: 'Eltavle 3-sek. OCR & stikkontakt (15–30 sek.)',
      instructionDa:
        'Optag et klip på 15–30 sek.: Åbn eltavlens låge (uden at fjerne skruer/dæksler) og hold kameraet helt roligt i 3 sekunder på relæer og gruppeoversigt til lokal EU-OCR-aflæsning af HFI/HPFI, testknap og sikringsfarver; film derefter én stikkontakt i køkken og stue.',
      durationSeconds: { min: 15, max: 30 },
      steadyHoldSeconds: 3,
      usesSanitizedLocalOcr: true,
      ocrBoundary: 'EU_SANITIZED_LOCAL_OCR_PRIVACY_002',
      safetyConstraintsDa:
        'Åbn kun yderlågen — fjern aldrig dæksler med skruer og berør aldrig blotlagte ledere. Personfølsom tekst bortfiltreres lokalt i EU.',
      checklistItemsDa: [
        '3 sekunders helt roligt skud af eltavlens mærkater, HFI/HPFI og T-testknap',
        'Diazed-sikringsfarver og maks.-ampere-mærkning',
        'Nærbillede af stikkontakt i køkken og opholdsrum (2- vs. 3-hullers/Schuko)',
      ],
    });
  }

  const needsAccessWalk =
    input.accessWasteGates.stairGateActive ||
    input.accessWasteGates.wasteGateActive ||
    input.structuralGate.isApartment ||
    ctx?.buildingTypology === 'apartment';

  if (needsAccessWalk && !/(?:kantsten|bagtrappe.*port.*gade)/i.test(corpus)) {
    gaps.push({
      code: 'MISSING_STAIRS_TO_CURB_ACCESS_WALK',
      domain: 'stairs_to_curb_access',
      reasonDa: 'Manglende sammenhængende adgangsvideo fra opgang/trappe til gade og kantsten.',
    });
    prompts.push({
      gapCode: 'MISSING_STAIRS_TO_CURB_ACCESS_WALK',
      domain: 'stairs_to_curb_access',
      reasonDa: 'Manglende sammenhængende adgangsvideo fra opgang/trappe til gade og kantsten.',
      titleDa: 'Trappe-til-kantsten adgangsgang (25–30 sek.)',
      instructionDa:
        'Optag ét sammenhængende klip på 25–30 sek., hvor du går fra boligens entrédør ned ad trappen (vis smaleste sving, døråbning og trinbredde) gennem gården/porten ud til kantstenen, og vip kameraet op mod facaden for at vise etager, cykelsti, parkering og eventuelle luftledninger.',
      durationSeconds: { min: 25, max: 30 },
      usesSanitizedLocalOcr: false,
      safetyConstraintsDa: 'Se fremad på trappen under gang; hold andre personer og nummerplader ude af billedet.',
      checklistItemsDa: [
        'Smaleste trappesving og døråbning fra bolig ned til stueplan',
        'Gårdport/adgangsvej til offentlig gade eller fællesvej',
        'Facadeblik for etageantal, cykelsti og luftledninger',
      ],
    });
  }

  if (input.structuralGate.gateActive || input.dryRotGate.gateActive) {
    gaps.push({
      code: 'MISSING_LOFT_BEAM_POCKET_MACRO',
      domain: 'structural_timber',
      reasonDa:
        'Manglende karmtykkelse/etageoversigt eller nærbillede af bjælkehoveder/tagfod med blitz.',
    });
    prompts.push({
      gapCode: 'MISSING_LOFT_BEAM_POCKET_MACRO',
      domain: 'structural_timber',
      reasonDa:
        'Manglende karmtykkelse/etageoversigt eller nærbillede af bjælkehoveder/tagfod med blitz.',
      titleDa: 'Konstruktion & træværk makro (15–30 sek.)',
      instructionDa:
        'Optag 15–30 sek. med mobilblitz: mål/vis vægtykkelse ved en dørkarm (med hånd eller kort som skala) samt et roligt klip af tagfod/indmurede bjælkehoveder uden at skrabe, støvsuge eller tildække mistænkelige belægninger.',
      durationSeconds: { min: 15, max: 30 },
      usesSanitizedLocalOcr: false,
      safetyConstraintsDa:
        'Rør, skrab, støvsug eller tildæk IKKE områder med mistanke om svamp/råd før forsikringsanmeldelse.',
      checklistItemsDa: [
        'Vægtykkelse ved dørkarm og retning i forhold til loftsbjælker',
        'Tagfod og bjælkehoveder med jævn belysning (uden berøring)',
      ],
    });
  }

  return {
    recaptureRequired: prompts.length > 0,
    envelopeSeconds: { min: 15, max: 30 },
    gaps,
    prompts,
  };
}

// ============================================================================
// Full Post-LLM Safety Gate & Lineage Orchestrator
// ============================================================================

export function evaluateInspectionSafetyGates(input: {
  baseInspection: VideoInspectionResult;
  context?: InspectionContextInput;
  sanitizedOcr?: SanitizedConstructionOcrEvidence;
  priorInspections?: PriorInspectionRef[];
  mediaId?: string;
  tenantId?: string;
  contactId?: string;
  description?: string;
  privacyAudit?: MediaStreamAudit;
  routeProof?: EuZdrRouteProof;
}): EnrichedVideoInspectionResult {
  const ctx = input.context;
  const passNumber: 1 | 2 = ctx?.inspectionPass ?? (input.priorInspections?.length ? 2 : 1);

  const priorSessionId = input.priorInspections?.find(
    (p) => p.inspection.inspection_lineage?.inspectionSessionId,
  )?.inspection.inspection_lineage?.inspectionSessionId;
  const inspectionSessionId = ctx?.inspectionSessionId ?? priorSessionId ?? randomUUID();

  const parentMediaId =
    ctx?.parentMediaId ??
    (passNumber === 2 && input.priorInspections?.length ? input.priorInspections[0].mediaId : null);

  const relatedMediaIds = Array.from(
    new Set([
      ...(input.priorInspections?.map((p) => p.mediaId) ?? []),
      ...(input.mediaId ? [input.mediaId] : []),
    ]),
  );

  // Sanitize LLM text fields against anti-hallucination claims (species confirmed / asbestos-free)
  const sanitizedObservations = input.baseInspection.visible_observations.map(
    sanitizeDryRotOverclaimText,
  );
  const baseSanitized: VideoInspectionResult = {
    ...input.baseInspection,
    visible_observations: sanitizedObservations.slice(0, 12),
    danish_customer_summary: sanitizeDryRotOverclaimText(
      input.baseInspection.danish_customer_summary,
    ).slice(0, 800),
    emergency_reason: input.baseInspection.emergency_reason
      ? sanitizeDryRotOverclaimText(input.baseInspection.emergency_reason).slice(0, 400)
      : null,
  };

  const asbestosGate = evaluateAsbestosGate({
    baseInspection: baseSanitized,
    context: ctx,
    sanitizedOcr: input.sanitizedOcr,
    priorInspections: input.priorInspections,
    description: input.description,
  });

  const structuralGate = evaluateApartmentWallStructuralGate({
    baseInspection: baseSanitized,
    context: ctx,
    priorInspections: input.priorInspections,
    description: input.description,
  });

  const peGate = evaluateProtectiveEarthContinuityGate({
    baseInspection: baseSanitized,
    context: ctx,
    priorInspections: input.priorInspections,
    description: input.description,
  });

  const dryRotGate = evaluateDryRotStopWorkGate({
    baseInspection: baseSanitized,
    context: ctx,
    priorInspections: input.priorInspections,
    description: input.description,
  });

  const accessWasteGates = evaluateStairAndWasteAccessGates({
    baseInspection: baseSanitized,
    context: ctx,
    asbestosGate,
    description: input.description,
  });

  const safetyGates: SafetyGateRecord[] = [];
  let riskFlags = [...baseSanitized.occluded_risk_flags];

  if (asbestosGate.gateActive) {
    riskFlags = addRiskKeyBounded(riskFlags, 'asbestos_abatement');
    safetyGates.push({
      code: 'ASBESTOS_SUSPECT_LAB_TEST_MANDATORY',
      status: 'active_blocked',
      tier: 'TIER_2_AUTHORIZATION_GATE',
      epistemicState: 'VISUAL_SUSPECT_LAB_OR_DRAWING_REQUIRED',
      summaryDa:
        'Asbest-mistanke på bygning før 1990 eller ukendt opførelsesår — kan ikke erklæres asbestfri visuelt eller alene via OCR.',
      requiredActionDa:
        'Udtag akkrediteret asbestprøve (ca. 660–1.500 kr./prøve inkl. moms). Ved positiv eller uafklaret status er nedrivning spærret uden Erhvervsstyrelsen-autoriseret asbestfirma (BEK nr. 1002/2026).',
      preservedFromPriorPass: asbestosGate.preservedFromPriorPass,
      priorGateMediaId: asbestosGate.priorGateMediaId,
      details: {
        ocrAloneCanClear: asbestosGate.ocrAloneCanClear,
        samplingCostEstimateDkk: asbestosGate.samplingCostEstimateDkk,
        ocrCandidatesCount: asbestosGate.evidenceProvenance.ocrCandidates.length,
      },
    });
  } else if (asbestosGate.evidenceProvenance.qualifiedProfessionalAction) {
    safetyGates.push({
      code: 'ASBESTOS_SUSPECT_LAB_TEST_MANDATORY',
      status: 'cleared_by_qualified_verification',
      tier: 'TIER_3_INVESTIGATION_RESERVE',
      epistemicState: 'VISUAL_CONFIRMED',
      summaryDa: 'Asbestgate afklaret af akkrediteret laboratorieanalyse og fagligt ansvarlig.',
      requiredActionDa: 'Dokumenteret prøverapport vedhæftet sagen.',
      preservedFromPriorPass: asbestosGate.preservedFromPriorPass,
      priorGateMediaId: asbestosGate.priorGateMediaId,
      details: {
        sampleReportRef: asbestosGate.evidenceProvenance.qualifiedProfessionalAction.sampleReportRef,
        accreditedLabName:
          asbestosGate.evidenceProvenance.qualifiedProfessionalAction.accreditedLabName,
      },
    });
  }

  if (structuralGate.gateActive) {
    riskFlags = addRiskKeyBounded(riskFlags, 'load_bearing_beam');
    safetyGates.push({
      code: 'APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED',
      status: 'active_blocked',
      tier: 'TIER_2_AUTHORIZATION_GATE',
      epistemicState: 'VISUAL_SUSPECT_LAB_OR_DRAWING_REQUIRED',
      summaryDa:
        'Indvendig væg i etageejendom kan aldrig frikendes som ikke-bærende fra video alene.',
      requiredActionDa:
        'Indhent originale konstruktionstegninger via weblager.dk / public.filarkiv.dk, gennemgå med certificeret statiker (BR18 KK2/KK3), og planlæg ca. 3 måneders vejledende sagsbehandling til kommunal byggetilladelse.',
      preservedFromPriorPass: false,
      details: {
        drawingSources: structuralGate.drawingSources,
        planningLeadTimeEstimate: structuralGate.planningLeadTimeEstimate,
        workGateCleared: structuralGate.workGateCleared,
      },
    });
  } else if (structuralGate.isApartment && structuralGate.wallRemovalProposed) {
    safetyGates.push({
      code: 'APARTMENT_WALL_STRUCTURAL_REVIEW_REQUIRED',
      status: 'cleared_by_qualified_verification',
      tier: 'TIER_2_AUTHORIZATION_GATE',
      epistemicState: 'VISUAL_CONFIRMED',
      summaryDa:
        'Etageejendom-væg gennemgået af certificeret statiker mod officielle arkivtegninger med afklaret byggetilladelse.',
      requiredActionDa: 'Udfør i henhold til godkendt statisk dokumentation og tilladelse.',
      preservedFromPriorPass: false,
      details: {
        certificateId: structuralGate.structuralReviewRecord?.certificateId,
        permitRef: structuralGate.permitDeterminationRecord?.permitRef,
      },
    });
  }

  if (peGate.gateActive) {
    riskFlags = addRiskKeyBounded(riskFlags, 'legacy_wiring');
    safetyGates.push({
      code: 'VERIFY_PE_CONTINUITY_AUTHORIZED_EL',
      status: 'active_blocked',
      tier: 'TIER_2_AUTHORIZATION_GATE',
      epistemicState: 'VISUAL_SUSPECT_LAB_OR_DRAWING_REQUIRED',
      summaryDa:
        'Bygning før 1975 eller ukendt alder med jordet 3-hullers DK- eller Schuko-stikkontakt — dæksel alene dokumenterer aldrig virksom jordleder (PE).',
      requiredActionDa:
        'Kræver måling af beskyttelsesleders kontinuitet af autoriseret el-installatør (Erhvervsstyrelsen / BEK nr. 1082).',
      preservedFromPriorPass: false,
      details: {
        faceplatesProveContinuity: peGate.faceplatesProveContinuity,
      },
    });
  } else if (peGate.authorizedVerificationRecord?.continuityVerified) {
    safetyGates.push({
      code: 'VERIFY_PE_CONTINUITY_AUTHORIZED_EL',
      status: 'cleared_by_qualified_verification',
      tier: 'TIER_2_AUTHORIZATION_GATE',
      epistemicState: 'VISUAL_CONFIRMED',
      summaryDa: 'PE-jordforbindelse målt og verificeret af autoriseret el-installatør.',
      requiredActionDa: 'Autorisationsnummer registreret.',
      preservedFromPriorPass: false,
      details: {
        authorizedInstallerLicense: peGate.authorizedVerificationRecord.authorizedInstallerLicense,
      },
    });
  }

  if (dryRotGate.gateActive) {
    riskFlags = addRiskKeyBounded(riskFlags, 'hidden_moisture_rot');
    if (/(?:\bspær\b|\btag(?:et|fod|konstruktion)?\b|\bloft(?:srum)?\b)/i.test(collectCorpusText(baseSanitized, input.description))) {
      riskFlags = addRiskKeyBounded(riskFlags, 'damaged_rafters');
    }
    safetyGates.push({
      code: 'AEGTE_HUSSVAMP_TIER1_STOP_WORK_INSURANCE_GATE',
      status: 'active_blocked',
      tier: 'TIER_1_STOP_WORK',
      epistemicState: 'VISUAL_SUSPECT_LAB_OR_DRAWING_REQUIRED',
      summaryDa:
        'Mistanke om destruktiv ægte hussvamp (Tier 1 Stop-Work) — art kan ikke bekræftes fra video alene.',
      requiredActionDa: dryRotGate.renderedInstructionDa,
      preservedFromPriorPass: false,
      details: {
        speciesConfirmedFromVideo: dryRotGate.speciesConfirmedFromVideo,
        doNotDisturbOrCover: dryRotGate.doNotDisturbOrCover,
        insuranceChannels: dryRotGate.insuranceChannels,
        evidenceStrength: dryRotGate.evidenceStrength,
      },
    });
  }

  if (accessWasteGates.stairGateActive) {
    safetyGates.push({
      code: 'MANUAL_STAIR_HAUL_PROHIBITED_ASSESSMENT',
      status: accessWasteGates.manualStairHaulBlocked
        ? 'active_blocked'
        : 'cleared_by_qualified_verification',
      tier: 'TIER_2_AUTHORIZATION_GATE',
      epistemicState: 'VISUAL_CONFIRMED',
      summaryDa:
        'Smal trappe/døråbning eller manglende brugbar elevator udløser arbejdspladsvurdering af manuel håndtering og plan for udvendigt hejs/skakt.',
      requiredActionDa: accessWasteGates.hoistAndChutePlan.join(' '),
      preservedFromPriorPass: false,
      details: {
        stairWidthCm: accessWasteGates.stairWidthCm,
        doorwayWidthCm: accessWasteGates.doorwayWidthCm,
        hasUsableElevator: accessWasteGates.hasUsableElevator,
        meetsBek1989Walkway80Cm: accessWasteGates.meetsBek1989Walkway80Cm,
        meetsTrolleyClearance85Cm: accessWasteGates.meetsTrolleyClearance85Cm,
        isUniversalWidthStatute: accessWasteGates.isUniversalWidthStatute,
        manualStairHaulBlocked: accessWasteGates.manualStairHaulBlocked,
      },
    });
  }

  if (accessWasteGates.wasteGateActive) {
    safetyGates.push({
      code: 'BEK810_SOURCE_SORTING_REQUIRED',
      status: 'active_blocked',
      tier: 'TIER_2_AUTHORIZATION_GATE',
      epistemicState: 'VISUAL_CONFIRMED',
      summaryDa:
        'Estimeret affaldsmængde overstiger 1 ton (> 1.000 kg) og udløser lovpligtig kildesortering på pladsen samt kommunal affaldsanmeldelse ≥ 2 uger før start (BEK nr. 810/2026 § 66).',
      requiredActionDa:
        'Separér gips (overdækket), fibergips, mineraluld, glas, plast, fliser/sanitet og klare sække til brændbart. Miljøfarligt affald (asbest/PCB/bly) håndteres uafhængigt.',
      preservedFromPriorPass: false,
      details: {
        demolitionWeightKg: accessWasteGates.demolitionWeightKg,
        wasteThresholdKg: accessWasteGates.wasteThresholdKg,
        hazardousWasteControlsIndependent: accessWasteGates.hazardousWasteControlsIndependent,
      },
    });
  }

  const activeGateCodes = safetyGates
    .filter((g) => g.status === 'active_blocked')
    .map((g) => g.code);

  const pass2Plan = buildPass2RecapturePlan({
    baseInspection: baseSanitized,
    context: ctx,
    sanitizedOcr: input.sanitizedOcr,
    asbestosGate,
    structuralGate,
    peGate,
    dryRotGate,
    accessWasteGates,
    description: input.description,
  });

  const evidenceGaps: InspectionEvidenceGap[] = pass2Plan.gaps;

  const priorGapsAddressed =
    passNumber === 2 && input.priorInspections?.length
      ? (input.priorInspections[0].inspection.evidence_gaps ?? []).map((g) => g.code)
      : [];

  const regulatoryRiskTier: RegulatoryRiskTier =
    dryRotGate.gateActive || baseSanitized.active_emergency_detected
      ? 'TIER_1_STOP_WORK'
      : activeGateCodes.length > 0
        ? 'TIER_2_AUTHORIZATION_GATE'
        : 'TIER_3_INVESTIGATION_RESERVE';

  const epistemicVerificationState: EpistemicVerificationState =
    asbestosGate.gateActive ||
    structuralGate.gateActive ||
    peGate.gateActive ||
    dryRotGate.gateActive
      ? 'VISUAL_SUSPECT_LAB_OR_DRAWING_REQUIRED'
      : 'VISUAL_CONFIRMED';

  const activeEmergencyDetected = Boolean(
    baseSanitized.active_emergency_detected || dryRotGate.gateActive,
  );

  const emergencyReason = dryRotGate.gateActive
    ? dryRotGate.renderedInstructionDa.slice(0, 400)
    : baseSanitized.emergency_reason;

  // Ensure complexity & contingency reflect statutory unknowns safely within schema bounds
  const complexityFactor = Math.min(
    1.35,
    Math.max(
      0.85,
      Math.max(
        baseSanitized.complexity_factor,
        accessWasteGates.stairGateActive || structuralGate.gateActive ? 1.25 : 1.0,
      ),
    ),
  );
  const recommendedContingencyPct = Math.min(
    0.25,
    Math.max(
      0.1,
      Math.max(
        baseSanitized.recommended_contingency_pct,
        activeGateCodes.length > 0 ? 0.2 : 0.1,
      ),
    ),
  );

  const discrepancyEval = evaluateDiscrepanciesAndClarification({
    baseInspection: baseSanitized,
    priorClaims: ctx?.priorClaims,
  });

  const followupSuffix =
    discrepancyEval.gentle_followup_da &&
    !baseSanitized.danish_customer_summary.includes(discrepancyEval.gentle_followup_da)
      ? ` ${discrepancyEval.gentle_followup_da}`
      : '';
  const gateNoticeSuffix =
    activeGateCodes.length > 0
      ? ` Påkrævede sikkerheds- og lovkrav: ${activeGateCodes.join(', ')}.`
      : '';
  const summaryWithGates = `${baseSanitized.danish_customer_summary}${followupSuffix}${gateNoticeSuffix}`.slice(0, 800);

  const ageYear = ctx?.constructionYear ?? ctx?.priorClaims?.buildingYear ?? baseSanitized.building_age_year ?? null;
  const resolvedEra: PropertyEra =
    ageYear === null
      ? baseSanitized.building_era
      : ageYear < 1960
        ? 'pre_1960'
        : ageYear <= 1969
          ? '1960_1969'
          : ageYear <= 2000
            ? '1970_2000'
            : 'post_2000';

  const resolvedBuildingType: BuildingType = structuralGate.isApartment
    ? 'apartment'
    : ctx?.buildingTypology &&
        ['single_family_house', 'villa', 'townhouse', 'holiday_home'].includes(ctx.buildingTypology)
      ? 'villa'
      : baseSanitized.building_type;

  const passStage: InspectionPassStage =
    passNumber === 2 && activeGateCodes.length === 0 && safetyGates.some((g) => g.status === 'cleared_by_qualified_verification')
      ? 'verified_review'
      : passNumber === 2
        ? 'pass_2_recapture'
        : 'pass_1_triage';

  const suspectedHazards: SuspectedHazardObject[] = safetyGates
    .filter((g) => g.status === 'active_blocked')
    .map((g): SuspectedHazardObject => ({
      hazard: g.code.slice(0, 80),
      verification_state: g.epistemicState,
      regulatory_tier:
        g.tier === 'TIER_1_STOP_WORK'
          ? 'tier_1_stop_work'
          : g.tier === 'TIER_2_AUTHORIZATION_GATE'
            ? 'tier_2_authorization_gate'
            : 'tier_3_investigation',
      evidence_note: g.summaryDa.slice(0, 300),
    }))
    .slice(0, 16);

  const recaptureRequests: RecaptureRequestObject[] = pass2Plan.prompts
    .map((p) => ({
      target: p.domain.slice(0, 120),
      prompt_da: p.instructionDa.slice(0, 400),
      duration_seconds_min: p.durationSeconds.min,
      duration_seconds_max: p.durationSeconds.max,
      ...(p.steadyHoldSeconds !== undefined ? { ocr_hold_seconds: p.steadyHoldSeconds } : {}),
    }))
    .slice(0, 10);

  return {
    ...baseSanitized,
    complexity_factor: complexityFactor,
    recommended_contingency_pct: recommendedContingencyPct,
    occluded_risk_flags: riskFlags.slice(0, 10),
    active_emergency_detected: activeEmergencyDetected,
    emergency_reason: emergencyReason,
    danish_customer_summary: summaryWithGates,
    discrepancies: discrepancyEval.discrepancies,
    needs_clarification: discrepancyEval.needs_clarification,
    gentle_followup_da: discrepancyEval.gentle_followup_da,
    building_era: resolvedEra,
    building_age_year: ageYear,
    building_type: resolvedBuildingType,
    municipality: ctx?.municipalPolicy?.municipalityCode ?? baseSanitized.municipality ?? null,
    suspected_hazards: suspectedHazards,
    recapture_requests: recaptureRequests,
    safety_gates: activeGateCodes.slice(0, 12),
    stair_width_cm: accessWasteGates.stairWidthCm,
    has_elevator: accessWasteGates.hasUsableElevator,
    floor_number: accessWasteGates.floorNumber,
    estimated_waste_kg: accessWasteGates.demolitionWeightKg,
    pass_stage: passStage,
    proposed_wall_removal: structuralGate.wallRemovalProposed,
    pre_1990_surface_unverified: asbestosGate.gateActive,
    pre_1975_grounded_socket_unverified: peGate.gateActive,
    dry_rot_suspected: dryRotGate.gateActive,
    inspection_pass: passNumber,
    inspection_lineage: {
      inspectionSessionId,
      passNumber,
      mediaId: input.mediaId ?? null,
      parentMediaId,
      tenantId: input.tenantId ?? null,
      contactId: input.contactId ?? null,
      relatedMediaIds,
      linkedPass1GapsAddressed: priorGapsAddressed,
    },
    pass1_observations: baseSanitized.visible_observations,
    evidence_gaps: evidenceGaps,
    pass2_recapture_plan: pass2Plan,
    regulatory_risk_tier: regulatoryRiskTier,
    epistemic_verification_state: epistemicVerificationState,
    mandatory_gate_codes: activeGateCodes,
    safety_gate_records: safetyGates,
    asbestos_gate: asbestosGate,
    structural_wall_gate: structuralGate,
    protective_earth_gate: peGate,
    dry_rot_gate: dryRotGate,
    access_and_waste_gates: accessWasteGates,
    ...(input.privacyAudit ? { eu_privacy_audit: input.privacyAudit } : {}),
    ...(input.routeProof ? { eu_route_proof: input.routeProof } : {}),
  };
}

// ============================================================================
// End-to-End Customer Media Analysis & Tenant-Scoped Persistence
// ============================================================================

export async function analyzeCustomerMediaBufferWithKimi(input: {
  buffer: Buffer;
  mediaKind: 'image' | 'video';
  mimeType: string;
  description?: string;
  availableCatalogIds: readonly string[];
  context?: InspectionContextInput;
  euZdrPolicy?: EuZdrInferencePolicyConfig | null;
  euPreprocessPolicy?: EuPreprocessPolicyConfig;
  detectedSensitiveRegions?: RedactionBox[];
  rawOcrLines?: string[];
  containsUnredactedTextFrame?: boolean;
  videoProcessor?: VideoKeyframeExtractor;
  ocrExtractor?: LocalEuOcrExtractor;
  remotePreprocessorFetch?: typeof fetch;
  fetchFn?: typeof fetch;
  priorInspections?: PriorInspectionRef[];
  mediaId?: string;
  tenantId?: string;
  contactId?: string;
}): Promise<{
  inspection: EnrichedVideoInspectionResult;
  model: string;
  privacyAudit: MediaStreamAudit;
  routeProof: EuZdrRouteProof;
}> {
  // 1. Fail-closed EU-host privacy scrubbing, audio stripping, pixel redaction & bounded OCR
  const preprocessed = await preprocessMediaForEuInspection({
    buffer: input.buffer,
    mimeType: input.mimeType,
    mediaKind: input.mediaKind,
    description: input.description,
    policy: input.euPreprocessPolicy,
    detectedSensitiveRegions: input.detectedSensitiveRegions,
    rawOcrLines: input.rawOcrLines,
    containsUnredactedTextFrame: input.containsUnredactedTextFrame,
    videoProcessor: input.videoProcessor,
    ocrExtractor: input.ocrExtractor,
    remotePreprocessorFetch: input.remotePreprocessorFetch,
  });

  // 2. Build scrubbed outbound content parts (audio-free keyframes + sanitized typed OCR only)
  const system = buildKimiInspectionSystemPrompt(input.availableCatalogIds);
  const contextParts: string[] = [];
  if (input.context?.constructionYear != null) {
    contextParts.push(`opførelsesår=${input.context.constructionYear}`);
  }
  if (input.context?.buildingTypology) {
    contextParts.push(`bygningstype=${input.context.buildingTypology}`);
  }
  if (input.context?.wallRemovalProposed) {
    contextParts.push('vægfjernelse_ønsket=true');
  }
  if (input.context?.priorClaims) {
    contextParts.push(`prior_claims=${JSON.stringify(input.context.priorClaims)}`);
  }
  const contentParts = buildEuScrubbedMediaContentParts(
    preprocessed,
    contextParts.length > 0 ? contextParts.join(', ') : undefined,
  );

  // 3. Fail-closed EU + ZDR inference routing (never falls back to generic endpoints)
  // Omit `model` so the pinned EU+ZDR policy model (`route.model`) is authoritative.
  const { payload, model, routeProof } = await inferenceEuZdrMultimodalJson({
    system,
    contentParts,
    preprocessedMedia: preprocessed,
    euZdrPolicy: input.euZdrPolicy,
    fetchFn: input.fetchFn,
  });

  const parsed = VideoInspectionResultSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(`Invalid Kimi inspection JSON: ${parsed.error.issues[0]?.message ?? 'unknown'}`);
  }

  // 4. Post-LLM deterministic safety gates, two-pass recapture planning & prior-gate retention
  const enriched = evaluateInspectionSafetyGates({
    baseInspection: parsed.data,
    context: input.context,
    sanitizedOcr: preprocessed.sanitizedOcr,
    priorInspections: input.priorInspections,
    mediaId: input.mediaId,
    tenantId: input.tenantId,
    contactId: input.contactId,
    description: preprocessed.sanitizedDescription,
    privacyAudit: preprocessed.audit,
    routeProof,
  });

  return {
    inspection: enriched,
    model,
    privacyAudit: preprocessed.audit,
    routeProof,
  };
}

export async function runAndPersistCustomerMediaInspection(input: {
  mediaId: string;
  tenantId: string;
  contactId: string;
  filePath: string;
  mediaKind: 'image' | 'video';
  mimeType: string;
  description?: string;
  availableCatalogIds: readonly string[];
  context?: InspectionContextInput;
  euZdrPolicy?: EuZdrInferencePolicyConfig | null;
  euPreprocessPolicy?: EuPreprocessPolicyConfig;
  detectedSensitiveRegions?: RedactionBox[];
  rawOcrLines?: string[];
  containsUnredactedTextFrame?: boolean;
  videoProcessor?: VideoKeyframeExtractor;
  ocrExtractor?: LocalEuOcrExtractor;
  remotePreprocessorFetch?: typeof fetch;
  fetchFn?: typeof fetch;
}): Promise<{
  analyzed: boolean;
  privacyBlocked?: boolean;
  model?: string;
  inspection?: EnrichedVideoInspectionResult;
  preliminaryQuote?: UnitEconomicsQuoteResult | null;
  reason?: string;
}> {
  if (!hasEuZdrMultimodalProviderConfigured(input.euZdrPolicy)) {
    return {
      analyzed: false,
      privacyBlocked: true,
      reason:
        'EU+ZDR multimodal inspection route is not configured with pinned EU endpoint and ZDR contract attestation; generic non-EU fallback is blocked.',
    };
  }

  // Enforce strict tenant & contact lineage if linking Pass 2 to a parent Pass 1 media record
  if (input.context?.parentMediaId) {
    const parentRecord = (await getContactMediaFileRecord(
      input.context.parentMediaId,
    )) as { id: string; tenant_id: string; contact_id: string } | null;

    if (
      !parentRecord ||
      parentRecord.tenant_id !== input.tenantId ||
      parentRecord.contact_id !== input.contactId
    ) {
      throw new Error(
        'Forbidden: parentMediaId does not belong to the authenticated tenant and contact.',
      );
    }
  }

  const stat = await fs.stat(input.filePath);
  if (stat.size > 20 * 1024 * 1024) {
    return {
      analyzed: false,
      reason: 'Video stored cleanly for office review; raw size >20 MB exceeds inline API limit.',
    };
  }

  const [priorRows, conversationContext] = await Promise.all([
    listRecentContactMediaInspectionsRecord(input.tenantId, input.contactId).catch(() => []),
    getContactConversationContextRecord(input.tenantId, input.contactId).catch(() => null),
  ]);

  const extractedClaims = extractPriorClaimsFromConversation({
    sharedMemorySummary: conversationContext?.sharedMemorySummary,
    recentCustomerMessages: conversationContext?.recentCustomerMessages,
    description: input.description,
  });
  const mergedPriorClaims: PriorClaims = {
    areaM2: input.context?.priorClaims?.areaM2 ?? extractedClaims.areaM2,
    roomType: input.context?.priorClaims?.roomType ?? extractedClaims.roomType,
    buildingYear: input.context?.priorClaims?.buildingYear ?? extractedClaims.buildingYear,
    statedCondition: input.context?.priorClaims?.statedCondition ?? extractedClaims.statedCondition,
    customerUncertainty:
      input.context?.priorClaims?.customerUncertainty ?? extractedClaims.customerUncertainty,
    rawNotes: input.context?.priorClaims?.rawNotes ?? extractedClaims.rawNotes,
  };
  const effectiveContext: InspectionContextInput = {
    ...input.context,
    constructionYear: input.context?.constructionYear ?? mergedPriorClaims.buildingYear ?? undefined,
    priorClaims: mergedPriorClaims,
  };

  const priorInspections: PriorInspectionRef[] = priorRows
    .filter((row) => row.id !== input.mediaId && row.ai_inspection_json)
    .map((row) => ({
      mediaId: row.id,
      inspection: row.ai_inspection_json as unknown as Partial<EnrichedVideoInspectionResult> &
        VideoInspectionResult,
    }));

  const buffer = await fs.readFile(input.filePath);
  const { inspection, model } = await analyzeCustomerMediaBufferWithKimi({
    buffer,
    mediaKind: input.mediaKind,
    mimeType: input.mimeType,
    description: input.description,
    availableCatalogIds: input.availableCatalogIds,
    context: effectiveContext,
    euZdrPolicy: input.euZdrPolicy,
    euPreprocessPolicy: input.euPreprocessPolicy,
    detectedSensitiveRegions: input.detectedSensitiveRegions,
    rawOcrLines: input.rawOcrLines,
    containsUnredactedTextFrame: input.containsUnredactedTextFrame,
    videoProcessor: input.videoProcessor,
    ocrExtractor: input.ocrExtractor,
    remotePreprocessorFetch: input.remotePreprocessorFetch,
    fetchFn: input.fetchFn,
    priorInspections,
    mediaId: input.mediaId,
    tenantId: input.tenantId,
    contactId: input.contactId,
  });

  await saveContactMediaInspectionRecord({
    mediaId: input.mediaId,
    tenantId: input.tenantId,
    contactId: input.contactId,
    model,
    inspection,
  });

  if (inspection.active_emergency_detected) {
    const escalationContext = await getTenantAndContactForMediaEscalationRecord(
      input.tenantId,
      input.contactId,
    ).catch(() => null);
    if (escalationContext) {
      await recordEscalation({
        tenant: escalationContext.tenant,
        contact: escalationContext.contact,
        channel: 'web_chat',
        reason: 'high_value_emergency',
        urgency: 5,
        briefing: `Akut skade observeret i ${input.mediaKind === 'video' ? 'kundevideo' : 'kundebillede'} (${model}): ${inspection.emergency_reason || inspection.danish_customer_summary}`,
      }).catch(() => null);
    }
  }

  let preliminaryQuote: UnitEconomicsQuoteResult | null = null;
  const trustedVisualScope = resolveTrustedVisualScopeValue(inspection);
  const safePreliminaryScope = mergedPriorClaims.areaM2 ?? trustedVisualScope;
  if (inspection.catalog_item_id && safePreliminaryScope != null) {
    preliminaryQuote = await tryCalculateTenantUnitEconomics(input.tenantId, {
      catalogItemId: inspection.catalog_item_id,
      scopeValue: safePreliminaryScope,
      isEmergency: inspection.active_emergency_detected,
      videoInspection: inspection,
      recomputeLaborFromOk25: true,
    }).catch((err) => {
      console.error('[video-inspector] preliminary unit economics failed:', err);
      return null;
    });
  }

  return {
    analyzed: true,
    model,
    inspection,
    preliminaryQuote,
  };
}
