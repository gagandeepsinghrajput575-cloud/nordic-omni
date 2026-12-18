import { applyDanishVatOnce } from '../quotes/quote-compliance';
import { legacyQuantity } from '../estimation';
import {
  detectActiveChatLanguage,
  detectCustomerAcceptanceIntent,
  detectDeterministicChatEscalation,
} from '@/lib/ai/customer-chat';
import {
  extractScopeAndRefusalsFromMessage,
  mergeProjectScope,
  resolveEffectiveSquareMeters,
  type ProjectScopeState,
} from '@/lib/identity/customer-linking';
import { calculateEstimate, type CatalogItem } from '@/lib/estimation';

/**
 * Pure, read-only analysis of a simulated homeowner conversation.
 *
 * It runs the same deterministic decision layer the live receptionist uses
 * (language, scope memory, refusals, escalation, catalog math) without any
 * database write, model call, visit request or message send. The owner sees
 * what the receptionist *would* decide; the wording of a live model reply is
 * deliberately not fabricated here.
 */

export interface SimulatorAnalysis {
  index: number;
  text: string;
  language: 'da' | 'en';
  escalation: { reason: string; urgency: number; briefing: string } | null;
  scopePatch: Record<string, unknown>;
  refusals: string[];
  currentScope: ProjectScopeState;
  effectiveSquareMeters: number | null;
  estimatePreview: { service: string; minimum: number; maximum: number } | null;
  estimateSkippedReason: string | null;
  acceptanceIntent: boolean;
  visitIntent: boolean;
  savedFacts: string[];
}

const VISIT_INTENT_RE =
  /\b(visit|come out|come by|look at it|inspection|besigtig\w*|kom(?:me)? ud|kigge?\s+forbi|se\s+på\s+det)\b/i;

export function analyzeSimulation(
  messages: string[],
  options: {
    catalog: readonly CatalogItem[];
    selectedCatalogItemId?: string | null;
    defaultLanguage?: 'da' | 'en';
  },
): SimulatorAnalysis[] {
  const fallback = options.defaultLanguage ?? 'da';
  let scope: ProjectScopeState = {};
  let refusals: string[] = [];
  const analyses: SimulatorAnalysis[] = [];

  messages.forEach((raw, index) => {
    const text = raw.trim();
    if (!text) return;

    const language = detectActiveChatLanguage(text, fallback);
    const extracted = extractScopeAndRefusalsFromMessage(text, scope);
    const merged = mergeProjectScope(scope, extracted.patch, refusals, extracted.refusalsAdded);
    scope = merged.scope;
    refusals = merged.refusals;

    const escalation = detectDeterministicChatEscalation(text, {});
    const effectiveSquareMeters = resolveEffectiveSquareMeters({
      extractedSquareMeters: scope.squareMeters,
      activeProjectSquareMeters: scope.squareMeters,
    });

    let estimatePreview: SimulatorAnalysis['estimatePreview'] = null;
    let estimateSkippedReason: string | null = null;
    if (escalation) {
      estimateSkippedReason =
        language === 'da'
          ? 'Akut eller klage: der vises ingen pris, sagen sendes til kontoret.'
          : 'Emergency or complaint: no price is shown; the case goes to the office.';
    } else if (!options.selectedCatalogItemId) {
      estimateSkippedReason =
        language === 'da'
          ? 'Vælg en ydelse for at se det vejledende spænd.'
          : 'Choose a service to preview the indication.';
    } else {
      try {
        const estimate = calculateEstimate(
          options.catalog,
          options.selectedCatalogItemId,
          legacyQuantity(options.catalog.find(i => i.id === options.selectedCatalogItemId), effectiveSquareMeters, text),
        );
        estimatePreview = {
          service: estimate.service,
          minimum: applyDanishVatOnce(estimate.minimum, estimate.vatIncluded),
          maximum: applyDanishVatOnce(estimate.maximum, estimate.vatIncluded),
        };
      } catch {
        estimateSkippedReason =
          language === 'da'
            ? 'Ydelsen kræver et mål eller en gyldig prisbracket, som mangler.'
            : 'That service needs a measurement or a valid price bracket that is missing.';
      }
    }

    const savedFacts: string[] = [];
    if (typeof scope.squareMeters === 'number') savedFacts.push(`areal=${scope.squareMeters} m²`);
    if (typeof scope.houseFootprintMeters === 'number') savedFacts.push(`grundplan=${scope.houseFootprintMeters} m²`);
    if (scope.postcode) savedFacts.push(`postnr=${scope.postcode}`);
    if (scope.finishTier) savedFacts.push(`niveau=${scope.finishTier}`);
    if (scope.scopeReviewRequired) savedFacts.push('ny omfangsvurdering');
    if (scope.materialInspectionRequired) savedFacts.push('materialebesigtigelse');
    if (refusals.length) savedFacts.push(`fravalgt=${refusals.join(',')}`);

    analyses.push({
      index,
      text,
      language,
      escalation: escalation
        ? { reason: escalation.reason, urgency: escalation.urgency, briefing: escalation.briefing }
        : null,
      scopePatch: extracted.patch as Record<string, unknown>,
      refusals,
      currentScope: scope,
      effectiveSquareMeters,
      estimatePreview,
      estimateSkippedReason,
      acceptanceIntent: detectCustomerAcceptanceIntent(text),
      visitIntent: VISIT_INTENT_RE.test(text),
      savedFacts,
    });
  });

  return analyses;
}
