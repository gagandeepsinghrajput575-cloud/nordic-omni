import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env';

/**
 * Pure, deterministic identity-linking and per-project scope helpers.
 *
 * Core security & privacy invariants:
 * 1. Never merge two people who share a phone number based on a client boolean
 *    or self-reported email. Public linking requires server-verified ownership
 *    proof (e.g. a signed, tenant+contact-bound HMAC link token).
 * 2. When ownership IS cryptographically verified, re-parent any anonymous
 *    widget history onto the verified contact without orphaning records.
 * 3. When a homeowner corrects a fact (e.g. 8 m² -> 12 m²), keep the old
 *    message in history verbatim while replacing the current structured scope
 *    used for quoting and cross-channel handoffs.
 */

export interface CustomerLinkTokenPayload {
  tenantId: string;
  contactId: string;
  exp: number;
}

function computeCustomerLinkSignature(encoded: string): string {
  return createHmac('sha256', env.SESSION_SECRET)
    .update('customer-link:v1:')
    .update(encoded)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Mints a signed, short-lived ownership proof token bound to `(tenantId, contactId)`.
 * Issued only by authenticated server/portal actions or verified out-of-band links.
 */
export function signCustomerLinkToken(
  tenantId: string,
  contactId: string,
  ttlSeconds: number = 24 * 3600,
): string {
  const payload: CustomerLinkTokenPayload = {
    tenantId,
    contactId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = computeCustomerLinkSignature(encoded);
  return `${encoded}.${sig}`;
}

/**
 * Verifies a signed customer link token and enforces exact tenant binding and expiry.
 */
export function verifyCustomerLinkToken(
  token: string,
  expectedTenantId: string,
): CustomerLinkTokenPayload | null {
  if (typeof token !== 'string' || token.length < 16 || token.length > 512) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;

  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  if (!/^[a-zA-Z0-9_-]+$/.test(encoded) || !/^[0-9a-f]{32}$/.test(providedSig)) {
    return null;
  }

  const expectedSig = computeCustomerLinkSignature(encoded);
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as CustomerLinkTokenPayload;
    if (
      !payload.tenantId ||
      !payload.contactId ||
      typeof payload.exp !== 'number' ||
      payload.tenantId !== expectedTenantId
    ) {
      return null;
    }
    if (payload.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export interface CandidateContactSummary {
  id: string;
  phoneNumber: string | null;
  email: string | null;
  fullName: string | null;
}

export type VisitorIdentityDecision =
  | {
      action: 'use_existing';
      targetContactId: string;
      linkedExistingPhoneContact: boolean;
      ambiguousPhoneMatch: false;
      mergeSourceContactId: null;
    }
  | {
      action: 'merge_confirmed';
      targetContactId: string;
      mergeSourceContactId: string;
      linkedExistingPhoneContact: true;
      ambiguousPhoneMatch: false;
    }
  | {
      action: 'keep_separate_ambiguous';
      targetContactId: string | null;
      candidatePhoneContactId: string;
      linkedExistingPhoneContact: false;
      ambiguousPhoneMatch: true;
      mergeSourceContactId: null;
    }
  | {
      action: 'create_new';
      targetContactId: null;
      linkedExistingPhoneContact: false;
      ambiguousPhoneMatch: false;
      mergeSourceContactId: null;
    };

export function isAnonymousVisitorContact(
  contact: CandidateContactSummary | null | undefined,
): boolean {
  if (!contact) return false;
  return (
    !contact.phoneNumber?.trim() &&
    !contact.email?.trim() &&
    !contact.fullName?.trim()
  );
}

/**
 * Decides how a public website widget visitor should be linked to existing contacts.
 *
 * Fail-closed identity rules:
 * - Same contact already linked -> `use_existing`.
 * - Phone matches a different existing contact:
 *   - NEVER trust a client-supplied boolean or self-reported email.
 *   - Unless `verifiedOwnership === true` (backed by server-verified proof bound to
 *     this tenant and contact), ALWAYS return `keep_separate_ambiguous`.
 *   - Only when `verifiedOwnership === true`:
 *     - If visitor has a separate truly anonymous stub (no phone, email, or name)
 *       -> `merge_confirmed` (re-parent anonymous history onto the verified contact).
 *     - If visitor is already an established contact (has phone, email, or name)
 *       -> `use_existing` on the verified contact (switch browser context cleanly
 *       without ever merging two established customers' histories).
 */
export function evaluateVisitorMatch(input: {
  existingByPhone: CandidateContactSummary | null;
  existingByVisitor: CandidateContactSummary | null;
  verifiedOwnership?: boolean;
}): VisitorIdentityDecision {
  const { existingByPhone, existingByVisitor, verifiedOwnership } = input;

  if (existingByPhone && existingByVisitor && existingByPhone.id === existingByVisitor.id) {
    return {
      action: 'use_existing',
      targetContactId: existingByPhone.id,
      linkedExistingPhoneContact: true,
      ambiguousPhoneMatch: false,
      mergeSourceContactId: null,
    };
  }

  if (existingByPhone) {
    if (!verifiedOwnership) {
      return {
        action: 'keep_separate_ambiguous',
        targetContactId: existingByVisitor?.id ?? null,
        candidatePhoneContactId: existingByPhone.id,
        linkedExistingPhoneContact: false,
        ambiguousPhoneMatch: true,
        mergeSourceContactId: null,
      };
    }

    if (
      existingByVisitor &&
      existingByVisitor.id !== existingByPhone.id &&
      isAnonymousVisitorContact(existingByVisitor)
    ) {
      return {
        action: 'merge_confirmed',
        targetContactId: existingByPhone.id,
        mergeSourceContactId: existingByVisitor.id,
        linkedExistingPhoneContact: true,
        ambiguousPhoneMatch: false,
      };
    }

    return {
      action: 'use_existing',
      targetContactId: existingByPhone.id,
      linkedExistingPhoneContact: true,
      ambiguousPhoneMatch: false,
      mergeSourceContactId: null,
    };
  }

  if (existingByVisitor) {
    return {
      action: 'use_existing',
      targetContactId: existingByVisitor.id,
      linkedExistingPhoneContact: false,
      ambiguousPhoneMatch: false,
      mergeSourceContactId: null,
    };
  }

  return {
    action: 'create_new',
    targetContactId: null,
    linkedExistingPhoneContact: false,
    ambiguousPhoneMatch: false,
    mergeSourceContactId: null,
  };
}

export interface ProjectScopeState {
  projectType?: string | null;
  squareMeters?: number | null;
  roomAreas?: number[];
  houseFootprintMeters?: number | null;
  areaSource?: 'roof' | 'general' | null;
  address?: string | null;
  postcode?: string | null;
  finishTier?: 'budget' | 'standard' | 'premium' | null;
  scopeDetails?: string | null;
  budgetNote?: string | null;
  timelineNote?: string | null;
  scopeReviewRequired?: boolean | null;
  scopeReviewReason?: string | null;
  materialInspectionRequired?: boolean | null;
  materialInspectionReason?: string | null;
  updatedAt?: string;
}

export interface ScopeExtractionResult {
  patch: Partial<ProjectScopeState>;
  refusalsAdded: string[];
}

/**
 * Voice (agent-worker) and chat (web) historically wrote different key
 * vocabularies into the same `customer_projects.current_scope_json`:
 * voice used snake_case (`square_meters`, `job_type`) while chat uses the
 * canonical camelCase names. Normalizing at the web boundary makes both
 * channels read each other's facts instead of keeping stale duplicates.
 */
const PROJECT_SCOPE_KEY_ALIASES: Record<string, keyof ProjectScopeState> = {
  job_type: 'projectType',
  project_type: 'projectType',
  square_meters: 'squareMeters',
  house_footprint_meters: 'houseFootprintMeters',
  area_source: 'areaSource',
  finish_tier: 'finishTier',
  scope_details: 'scopeDetails',
  budget_note: 'budgetNote',
  timeline_note: 'timelineNote',
  scope_review_required: 'scopeReviewRequired',
  scope_review_reason: 'scopeReviewReason',
  material_inspection_required: 'materialInspectionRequired',
  material_inspection_reason: 'materialInspectionReason',
  updated_at: 'updatedAt',
};

/**
 * Maps a persisted/voice scope object onto the canonical camelCase shape while
 * preserving unknown channel-only keys (`source_channel`, `urgency`, ...).
 * When both spellings are present the canonical camelCase value wins, because
 * that is what explicit chat corrections write; a snake_case value only fills a
 * field the canonical key left empty. Numeric scope values arriving as strings
 * are coerced so `"12"` and `12` behave identically.
 */
export function normalizeProjectScope(input: unknown): ProjectScopeState {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const source = input as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [rawKey, rawValue] of Object.entries(source)) {
    if (rawValue === undefined) continue;
    const canonical = PROJECT_SCOPE_KEY_ALIASES[rawKey] ?? rawKey;
    const existing = out[canonical];
    const existingIsFilled = existing !== undefined && existing !== null && existing !== '';
    // A filled value always wins over an alias or an empty/null duplicate.
    if (existingIsFilled && (rawKey !== canonical || rawValue === null || rawValue === '')) {
      continue;
    }
    out[canonical] = rawValue;
  }
  for (const numericKey of ['squareMeters', 'houseFootprintMeters'] as const) {
    const value = out[numericKey];
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
      out[numericKey] = Number(value);
    }
  }
  return out as ProjectScopeState;
}

export const MIN_CONFIRMED_VISUAL_MEASUREMENT_CONFIDENCE = 0.75;

/**
 * Returns a vision-derived measurement only when confidence meets the minimum
 * confirmation threshold and the inspection did not flag clarification needed.
 * Low-confidence or uncertain photo-only measurements MUST stay unconfirmed.
 */
export function resolveTrustedVisualScopeValue(
  inspection:
    | {
        estimated_scope_value?: number | null;
        confidence?: number | null;
        needs_clarification?: boolean | null;
      }
    | null
    | undefined,
): number | null {
  if (!inspection) return null;
  if (inspection.needs_clarification === true) return null;
  const value = inspection.estimated_scope_value;
  const confidence = inspection.confidence;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  if (
    typeof confidence !== 'number' ||
    !Number.isFinite(confidence) ||
    confidence < MIN_CONFIRMED_VISUAL_MEASUREMENT_CONFIDENCE
  ) {
    return null;
  }
  return value;
}

const ROOF_AREA_CONTEXT_RE =
  /\b(?:sloped\s+roof|pitched\s+roof|roof\s+area|roof\s+surface|roof\s+size|tagflade\w*|tagareal\w*|skråt\s+tag|tag\s+på|roof)\b/i;
const FOOTPRINT_CONTEXT_RE =
  /\b(?:house\s+footprint|building\s+footprint|footprint|ground\s+area|ground\s+floor|floor\s+area|grundplan\w*|boligareal\w*|fodaftryk\w*)\b/i;

/**
 * Extracts explicit scope updates (such as square meters, postcode, finish tier,
 * roof vs footprint distinction, plumbing/layout scope changes, and uncertain
 * materials) and durable refusals from a customer message so corrections cleanly
 * replace outdated values in `customer_projects.current_scope_json` without
 * erasing earlier chat history.
 */
export function extractScopeAndRefusalsFromMessage(
  message: string,
  currentScope?: ProjectScopeState | null,
): ScopeExtractionResult {
  const text = message.trim();
  const lower = text.toLowerCase();
  const patch: Partial<ProjectScopeState> = {};
  const refusalsAdded: string[] = [];

  // Preserve the other rooms when a homeowner corrects one measurement.
  const rooms = [...text.matchAll(/(?<![\d.,-])(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m\s*)?[x×*]\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(m(?:et(?:er|re)s?)?)?(?![\p{L}\d²])/giu)];
  const roomContext = /\b(?:rooms?|rum|værelser?|badeværelser?|køkken|bathrooms?|floor|gulv|stue)\b/i.test(text);
  const priorAreas = currentScope?.roomAreas;
  const correction = /\b(?:i stedet for|instead of|rather than|rettelse|faktisk|actually|second room|andet rum|rum [12]|room [12])\b/i.test(text);
  const ambiguousUnits = /\d\s*(?:cm|mm|ft|feet|inch|m²|m2|kvm)\b|\d\s*[x×*]\s*\d+(?:[.,]\d+)?\s*(?:m\s*)?[x×*]|\b(?:window|door|vindue|dør)\b/i.test(text);
  const metric = rooms.some(r => r[3]) || roomContext || (correction && priorAreas?.length) ||
    (rooms.length > 1 && /fliser|tiles/i.test(text) && rooms.every(r => +r[1] <= 15 && +r[2] <= 15));
  if (rooms.length && metric && !ambiguousUnits) {
    const areas = rooms.map(r => Number((Number(r[1].replace(',','.')) * Number(r[2].replace(',','.'))).toFixed(4)));
    const oldArea = areas[1];
    const byIndex = /(?:rum|room)\s*2\b|second room|andet rum/i.test(text) ? 1 :
      /(?:rum|room)\s*1\b|first room|første rum/i.test(text) ? 0 : -1;
    let updated = areas;
    if (correction && priorAreas?.length) {
      const idx = byIndex >= 0 ? byIndex : priorAreas.indexOf(oldArea);
      if (idx < 0 || idx >= priorAreas.length || areas.length > 2 ||
          (oldArea != null && priorAreas[idx] !== oldArea)) updated = [];
      else {
        updated = [...priorAreas];
        updated[idx] = areas[0];
      }
    } else if (correction && (rooms.length > 1 || currentScope?.squareMeters)) updated = [];
    const total = updated.reduce((a,b) => a+b,0);
    if (updated.length && updated.every(a => a > 0) && total <= 100000 && !/\b(?:eller|or)\b/i.test(text)) {
      patch.roomAreas = updated;
      patch.squareMeters = Number(total.toFixed(4));
      patch.areaSource = 'general';
      if (currentScope?.scopeReviewReason === 'Confirm the combined area before pricing.') patch.scopeReviewRequired = false;
    } else {
      patch.scopeReviewRequired = true;
      patch.scopeReviewReason = 'Confirm the combined area before pricing.';
    }
  }

  // Match area like "12 m2", "12 m²", "12,5 kvm", "12 kvadratmeter", "140 sq m"
  const areaRegex = /\b(\d{1,4}(?:[.,]\d{1,2})?)\s*(m²|m2|kvm|kvadratmeter|sq\.?\s*m|square\s*met(?:er|re)s?|sq\.?\s*ft\.?|square\s*(?:feet|foot)|ft²|ft2)(?![\p{L}\p{N}_])/giu;
  const areaMatches = [...text.matchAll(areaRegex)];
  if (areaMatches.length > 0) {
    let roofArea: number | null = null;
    let footprintArea: number | null = null;
    let lastGeneralArea: number | null = null;

    for (let idx = 0; idx < areaMatches.length; idx += 1) {
      const match = areaMatches[idx];
      const area = Number(match[1].replace(',', '.'));
      const parsed = /ft|feet|foot/i.test(match[2]) ? Math.round(area * 0.09290304 * 100) / 100 : area;
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 5000) continue;
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const prevEnd = idx > 0 ? (areaMatches[idx - 1].index ?? 0) + areaMatches[idx - 1][0].length : 0;
      const nextStart = idx + 1 < areaMatches.length ? (areaMatches[idx + 1].index ?? text.length) : text.length;
      const beforeTight = text.slice(Math.max(prevEnd, start - 32), start);
      const afterTight = text.slice(end, Math.min(nextStart, end + 32));
      const clauseBefore = beforeTight.split(/[,;.!?]|\b(?:and|og|with|med)\b/i).pop() ?? beforeTight;
      const clauseAfter = afterTight.split(/[,;.!?]|\b(?:and|og|with|med|on|på)\b/i)[0] ?? afterTight;

      const afterFootprint = FOOTPRINT_CONTEXT_RE.test(clauseAfter);
      const afterRoof = ROOF_AREA_CONTEXT_RE.test(clauseAfter);
      const beforeFootprint = FOOTPRINT_CONTEXT_RE.test(clauseBefore);
      const beforeRoof = ROOF_AREA_CONTEXT_RE.test(clauseBefore);

      if (afterRoof && !afterFootprint) {
        roofArea = parsed;
      } else if (afterFootprint && !afterRoof) {
        footprintArea = parsed;
      } else if (beforeRoof && !beforeFootprint) {
        roofArea = parsed;
      } else if (beforeFootprint && !beforeRoof) {
        footprintArea = parsed;
      } else {
        lastGeneralArea = parsed;
      }
    }

    if (footprintArea !== null) {
      patch.houseFootprintMeters = footprintArea;
    }

    if (roofArea !== null) {
      patch.squareMeters = roofArea;
      patch.areaSource = 'roof';
    } else if (lastGeneralArea !== null) {
      patch.squareMeters = lastGeneralArea;
      patch.areaSource = currentScope?.areaSource ?? 'general';
    } else if (footprintArea !== null) {
      const hasExistingRoofArea =
        currentScope?.areaSource === 'roof' &&
        typeof currentScope.squareMeters === 'number' &&
        currentScope.squareMeters > 0;
      if (!hasExistingRoofArea && !currentScope?.squareMeters) {
        if (!/\b(roof|tag|tagsten|eternit)\b/i.test(lower)) {
          patch.squareMeters = footprintArea;
        }
      }
    }
  }

  // Postcode recognition: "2600 Glostrup", "Glostrup 2600", "We're in 2600", "postcode 2600", "postnr. 2600"
  const postcodeCityMatch = text.match(/\b([1-9]\d{3})\s+[A-ZÆØÅ][a-zæøåA-ZÆØÅ\s-]{1,30}\b/);
  const postcodePrefixedMatch = text.match(
    /(?:\b(?:in|i|postcode|postnr\.?|postnummer|zip|dk[-\s]?)\s+|(?:Glostrup|Rødovre|Albertslund|København|Aarhus|Odense|Aalborg|Frederiksberg|Hvidovre|Ballerup|Herlev|Brøndby|Taastrup|Lyngby|Gentofte|Roskilde)\s+)([1-9]\d{3})\b/i,
  );
  const postcodeCandidate = postcodeCityMatch?.[1] ?? postcodePrefixedMatch?.[1] ?? null;
  if (postcodeCandidate) {
    const num = Number(postcodeCandidate);
    // 2020-2039 are the only four-digit numbers that are almost always a year
    // in customer speech ("vi starter i 2026"). 1900-2019 overlap real Danish
    // postcodes (e.g. 2000 Frederiksberg), so they stay eligible.
    const isLikelyYear = num >= 2020 && num <= 2039;
    const followedByCurrency = new RegExp(`\\b${postcodeCandidate}\\s*(?:kr\\.?|dkk|kroner|m2|m²|kvm)\\b`, 'i').test(text);
    if (!isLikelyYear && !followedByCurrency) {
      patch.postcode = postcodeCandidate;
    }
  }

  // Detect refusals BEFORE finish tier so "rather not give a budget yet" never sets finishTier='budget'.
  const refusalPatterns: Array<[string, RegExp]> = [
    [
      'budget',
      /(?:vil ikke|ønsker ikke|ingen|deler ikke|har ikke|ved ikke|skip|decline|prefer not|rather not|won't|will not|don't want|do not want|not ready to|no)\b[^.?!]{0,45}\bbudget\b|\bbudget\b[^.?!]{0,30}(?:vil ikke|nej tak|deler ikke|holder jeg for mig selv|yet|for now|not ready|decline|rather not)/i,
    ],
    [
      'exact_address',
      /(?:vil ikke|ønsker ikke|deler ikke|ikke give|ikke oplyse|decline|prefer not|rather not|don't want)\b[^.?!]{0,35}\b(?:adresse|vejnavn|husnummer|exact address|address)\b/i,
    ],
    [
      'photos',
      /(?:ingen|ikke|vil ikke|kan ikke|nej til|no|skip|don't have|rather not)\b[^.?!]{0,30}\b(?:billeder|fotos|video|photos|pictures)\b/i,
    ],
  ];
  for (const [key, pattern] of refusalPatterns) {
    if (pattern.test(text)) {
      refusalsAdded.push(key);
    }
  }

  const budgetRefused = refusalsAdded.includes('budget');
  if (/\b(premium|luksus|høj\s*kvalitet|eksklusiv|high[- ]end)\b/i.test(lower)) {
    patch.finishTier = 'premium';
  } else if (/\b(standard|mellemklasse|mid[- ]range|mellem)\b/i.test(lower)) {
    patch.finishTier = 'standard';
  } else if (
    !budgetRefused &&
    (/\b(billig|enkel|basis|økonomi|low[- ]cost|economy)\b/i.test(lower) ||
      /\bbudget\s+(?:tiles|finish|materials|level|tier|option|fliser|niveau|materialer|løsning)\b/i.test(lower))
  ) {
    patch.finishTier = 'budget';
  }

  // Major plumbing/layout scope change (e.g. moving kitchen sink to an island) -> requires new scope review.
  if (
    /(?:move|relocate|shift|flytte|flyt)\b[^.?!]{0,40}\b(?:sink|plumbing|water|drain|vask|vand|afløb)\b[^.?!]{0,35}\b(?:island|køkkenø|ø|another\s+wall|ny\s+placering)\b/i.test(text) ||
    /\b(?:sink|vask)\b[^.?!]{0,25}\b(?:to|onto|on|in|til|på)\s+(?:an?\s+|the\s+|en\s+)?(?:kitchen\s+)?(?:island|køkkenø)\b/i.test(text)
  ) {
    patch.scopeReviewRequired = true;
    patch.scopeReviewReason = 'plumbing_layout_change';
  }

  // Uncertain or potentially hazardous roofing sheets -> prompt inspection / clarification.
  if (
    /\b(?:grey|gray|unknown|old|corrugated|grå|ukendte|gamle)\s+(?:roof\s+)?(?:sheets|plates|plader|bølgeplader)\b/i.test(text) ||
    /\b(?:asbestos|asbest|eternit)\b/i.test(text)
  ) {
    patch.materialInspectionRequired = true;
    patch.materialInspectionReason = 'uncertain_roof_material';
  }

  return { patch, refusalsAdded };
}

/**
 * Merges a new scope patch and refusal list into an existing project state.
 * New non-null values replace old ones (e.g. 8 m² -> 12 m²); refusals are deduplicated and durable.
 * A footprint-only follow-up preserves an existing sloped roof area.
 */
export function mergeProjectScope(
  current: ProjectScopeState | null | undefined,
  patch: Partial<ProjectScopeState>,
  currentRefusals: string[] | null | undefined = [],
  newRefusals: string[] = [],
  nowIso: string = new Date().toISOString(),
): { scope: ProjectScopeState; refusals: string[] } {
  const base: ProjectScopeState = normalizeProjectScope(current);
  const next: ProjectScopeState = { ...base };
  const normalizedPatch: Partial<ProjectScopeState> = normalizeProjectScope(patch);

  if (normalizedPatch.projectType !== undefined && normalizedPatch.projectType !== null && normalizedPatch.projectType.trim() !== '') {
    next.projectType = normalizedPatch.projectType.trim();
  }
  if (normalizedPatch.houseFootprintMeters !== undefined && normalizedPatch.houseFootprintMeters !== null && Number.isFinite(normalizedPatch.houseFootprintMeters) && normalizedPatch.houseFootprintMeters > 0) {
    next.houseFootprintMeters = normalizedPatch.houseFootprintMeters;
  }
  if (normalizedPatch.areaSource !== undefined && normalizedPatch.areaSource !== null) {
    next.areaSource = normalizedPatch.areaSource;
  }
  if (normalizedPatch.squareMeters !== undefined && normalizedPatch.squareMeters !== null && Number.isFinite(normalizedPatch.squareMeters) && normalizedPatch.squareMeters > 0) {
    const isFootprintOnlyOverwriteAttempt =
      base.areaSource === 'roof' &&
      normalizedPatch.areaSource !== 'roof' &&
      normalizedPatch.houseFootprintMeters === normalizedPatch.squareMeters;
    if (!isFootprintOnlyOverwriteAttempt) {
      next.squareMeters = normalizedPatch.squareMeters;
      if (normalizedPatch.roomAreas) next.roomAreas = normalizedPatch.roomAreas;
      else delete next.roomAreas;
    }
  }
  if (normalizedPatch.address !== undefined && normalizedPatch.address !== null && normalizedPatch.address.trim() !== '') {
    next.address = normalizedPatch.address.trim();
  }
  if (normalizedPatch.postcode !== undefined && normalizedPatch.postcode !== null && normalizedPatch.postcode.trim() !== '') {
    next.postcode = normalizedPatch.postcode.trim();
  }
  if (normalizedPatch.finishTier !== undefined && normalizedPatch.finishTier !== null) {
    next.finishTier = normalizedPatch.finishTier;
  }
  if (normalizedPatch.scopeDetails !== undefined && normalizedPatch.scopeDetails !== null && normalizedPatch.scopeDetails.trim() !== '') {
    next.scopeDetails = normalizedPatch.scopeDetails.trim();
  }
  if (normalizedPatch.budgetNote !== undefined && normalizedPatch.budgetNote !== null && normalizedPatch.budgetNote.trim() !== '') {
    next.budgetNote = normalizedPatch.budgetNote.trim();
  }
  if (normalizedPatch.timelineNote !== undefined && normalizedPatch.timelineNote !== null && normalizedPatch.timelineNote.trim() !== '') {
    next.timelineNote = normalizedPatch.timelineNote.trim();
  }
  if (typeof normalizedPatch.scopeReviewRequired === 'boolean') {
    next.scopeReviewRequired = normalizedPatch.scopeReviewRequired;
  }
  if (normalizedPatch.scopeReviewReason !== undefined && normalizedPatch.scopeReviewReason !== null && normalizedPatch.scopeReviewReason.trim() !== '') {
    next.scopeReviewReason = normalizedPatch.scopeReviewReason.trim();
  }
  if (typeof normalizedPatch.materialInspectionRequired === 'boolean') {
    next.materialInspectionRequired = normalizedPatch.materialInspectionRequired;
  }
  if (normalizedPatch.materialInspectionReason !== undefined && normalizedPatch.materialInspectionReason !== null && normalizedPatch.materialInspectionReason.trim() !== '') {
    next.materialInspectionReason = normalizedPatch.materialInspectionReason.trim();
  }
  next.updatedAt = nowIso;

  const refusalSet = new Set<string>();
  for (const item of [...(currentRefusals ?? []), ...newRefusals]) {
    const clean = String(item ?? '').trim().toLowerCase();
    if (clean) refusalSet.add(clean);
  }

  return {
    scope: next,
    refusals: Array.from(refusalSet),
  };
}

/**
 * Resolves the authoritative square meters to use for quote calculation so an
 * explicit homeowner correction (e.g. 8 m² -> 12 m²) always overrides stale
 * LLM echoes from earlier messages, and low-confidence photo-only estimates
 * never silently enter pricing.
 */
export function resolveEffectiveSquareMeters(input: {
  extractedSquareMeters?: number | null;
  activeProjectSquareMeters?: number | null;
  /** Raw persisted project scope; accepts voice snake_case (`square_meters`) and chat camelCase. */
  activeProjectScope?: ProjectScopeState | Record<string, unknown> | null;
  aiSquareMeters?: number | null;
  mediaSquareMeters?: number | null;
  mediaConfidence?: number | null;
  mediaNeedsClarification?: boolean | null;
  mediaInspection?: {
    estimated_scope_value?: number | null;
    confidence?: number | null;
    needs_clarification?: boolean | null;
  } | null;
}): number | null {
  const effectiveConfidence = input.mediaConfidence ?? input.mediaInspection?.confidence;
  const effectiveNeedsClarification =
    input.mediaNeedsClarification ?? input.mediaInspection?.needs_clarification ?? false;
  const trustedMediaArea = input.mediaInspection
    ? resolveTrustedVisualScopeValue({
        estimated_scope_value: input.mediaSquareMeters ?? input.mediaInspection.estimated_scope_value,
        confidence: effectiveConfidence,
        needs_clarification: effectiveNeedsClarification,
      })
    : effectiveNeedsClarification === true
      ? null
      : effectiveConfidence !== undefined &&
          (effectiveConfidence === null ||
            !Number.isFinite(effectiveConfidence) ||
            effectiveConfidence < MIN_CONFIRMED_VISUAL_MEASUREMENT_CONFIDENCE)
        ? null
        : input.mediaSquareMeters;

  const activeProjectSquareMeters =
    input.activeProjectSquareMeters ??
    normalizeProjectScope(input.activeProjectScope).squareMeters ??
    null;

  const candidates = [
    input.extractedSquareMeters,
    activeProjectSquareMeters,
    input.aiSquareMeters,
    trustedMediaArea,
  ];
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return val;
    }
  }
  return null;
}

/**
 * Formats the active project's authoritative scope and durable refusals as a
 * compact ephemeral prompt note so AI turns never re-ask refused questions or
 * quote against superseded measurements (e.g. 8 m² after correcting to 12 m²).
 */
export function buildAuthoritativeProjectMemoryNote(project: {
  title?: string | null;
  project_type?: string | null;
  current_scope_json?: ProjectScopeState | Record<string, unknown> | null;
  refusals_json?: string[] | null;
} | null | undefined): string {
  if (!project) return '';
  // Voice persists snake_case keys into the same jsonb column; normalize so its
  // measurements and job type are visible to chat instead of being ignored.
  const scope = normalizeProjectScope(project.current_scope_json);
  const parts: string[] = [];
  const label = (scope.projectType || project.project_type || project.title || '').trim();
  if (label) parts.push(`projekt=${label}`);
  if (typeof scope.squareMeters === 'number' && Number.isFinite(scope.squareMeters) && scope.squareMeters > 0) {
    parts.push(`aktuelt_areal=${scope.squareMeters} m² (brug dette opdaterede mål ved estimering)`);
  }
  if (typeof scope.houseFootprintMeters === 'number' && Number.isFinite(scope.houseFootprintMeters) && scope.houseFootprintMeters > 0) {
    parts.push(`grundplan=${scope.houseFootprintMeters} m²`);
  }
  if (scope.postcode) parts.push(`postnr=${scope.postcode}`);
  if (scope.finishTier) parts.push(`niveau=${scope.finishTier}`);
  if (scope.scopeReviewRequired) {
    parts.push('kræver_ny_omfangsvurdering=ja (genbrug IKKE tidligere like-for-like prisoverslag)');
  }
  if (scope.materialInspectionRequired) {
    parts.push('usikkert_materiale=ja (bed om besigtigelse eller afklaring af tagplader/materiale)');
  }
  const refusals = (project.refusals_json ?? []).filter(Boolean);
  if (refusals.length > 0) {
    parts.push(`fravalgte_spørgsmål=${refusals.join(', ')} (spørg IKKE igen)`);
  }
  if (parts.length === 0) return '';
  return `[AKTUELT PROJEKTOMFANG]: ${parts.join(' · ')}`;
}
