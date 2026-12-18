import { createHash, randomBytes } from 'node:crypto';

/**
 * Server-owned commercial offer authority for the public prospect demo funnel.
 * Neither browser inputs nor LLM outputs may override price or included scope.
 * Internal negotiation floors are intentionally excluded from public runtime code.
 */
import {
  OFFER_FULL_MONTHLY_DKK,
  OFFER_FULL_MONTHLY_EUR,
  OFFER_RECEPTIONIST_ONLY_DKK,
  OFFER_RECEPTIONIST_ONLY_EUR,
  offerDa,
} from './offer-pricing';

export {
  OFFER_FULL_MONTHLY_DKK,
  OFFER_FULL_MONTHLY_EUR,
  OFFER_RECEPTIONIST_ONLY_DKK,
  OFFER_RECEPTIONIST_ONLY_EUR,
};

// Kept for existing importers; the numbers come from offer-pricing.ts.
export const STANDARD_OFFER_DKK = OFFER_FULL_MONTHLY_DKK;
export const STANDARD_OFFER_USD = 490 as const;
export const RECEPTIONIST_ONLY_DKK = OFFER_RECEPTIONIST_ONLY_DKK;
export const RECEPTIONIST_ONLY_USD = 270 as const;

export const STANDARD_OFFER_MODULES = [
  '24/7 AI Receptionist',
  'Owner Setup & Quoting Assistant',
  'Google Business Profile & Review Flow',
] as const;

interface ObservedTestCallItem {
  key: 'job_type' | 'postcode' | 'timeline' | 'details';
  label: string;
  state: 'answered' | 'asked_unanswered' | 'missed';
  evidence?: string;
}

export interface ObservedTestCallSummary {
  roomName: string;
  completedAt: string;
  mode?: 'quick_audio_check' | 'custom_setup';
  status: 'observed' | 'incomplete' | 'unavailable';
  observedFacts: string[];
  askedItems?: string[];
  answeredItems?: string[];
  missedOrUnconfirmed: string[];
  items?: ObservedTestCallItem[];
}

export interface ProspectTurn {
  role: 'owner' | 'assistant';
  text: string;
}

export interface ProspectSessionState {
  id: string;
  tenantId: string;
  workspaceSlug: string;
  expiresAt: string;
  prospectName: string | null;
  language: 'da' | 'en';
  setupAnswers: string[];
  draftRules: string[];
  turns: ProspectTurn[];
  testCallSummary: ObservedTestCallSummary | null;
  lastAction: string | null;
  unresolvedQuestion: string | null;
  requestedAsset: string | null;
  smsPermissionStatus: 'none' | 'demo_link_only' | 'followup_granted' | 'opted_out';
}

export function generateProspectToken(): string {
  return randomBytes(24).toString('base64url');
}

export function hashProspectToken(rawToken: string): string {
  return createHash('sha256').update(rawToken.trim()).digest('hex');
}


/** Recognize plan follow-ups without treating a customer's project budget as a plan. */
export function asksAboutFullPlan(text: string): boolean {
  // Matches the full-plan price in either currency form (450 € / 3.355 kr.).
  const amount = /(?:^|[^\d])(?:450|3[., \u00a0]?355)(?!\d)/.test(text);
  const inclusion = /what (?:do (?:i|we) |would (?:i|we) |(?:i|we) )?get|what(?: exactly)?(?:'s| is) included|hvad får (?:jeg|vi|man)|hvad (?:er med|indeholder|indgår)|inkluderet/i.test(text);
  const subscription = /per month|monthly|om måneden|pr\.?\s*m[då]|abonnement|scalix|full (?:system|plan)|hele (?:systemet|pakken)/i.test(text);
  const project = /m²|\bm2\b|fliser|tiles?|murerarbejde|bathroom|badeværelse|materialer|arbejdsløn|per hour/i.test(text);
  return amount && inclusion && (subscription || !project);
}

export function fullPlanAnswer(english: boolean): string {
  const monthly = offerDa(OFFER_FULL_MONTHLY_EUR);
  return english
    ? `For €${OFFER_FULL_MONTHLY_EUR} per month (about ${OFFER_FULL_MONTHLY_DKK.toLocaleString('en-US')} kr.) you get the AI receptionist, call screening, enquiry summaries and quote drafts based on your rates and measurements. You approve each quote before sending. AI, calls and SMS are included. Setup costs 0 kr. and there’s no lock-in. Monthly service excludes Google Business Profile management. It’s included when you prepay for three months.`
    : `For ${monthly} om måneden får du en AI-receptionist, der tager telefonen, afklarer opgaven og samler henvendelserne i din app. Du får også tilbudsudkast baseret på dine priser og mål. Du godkender selv hvert tilbud. AI, opkald og sms er inkluderet. Opstart koster 0 kr., og der er ingen binding. Drift af Google-profilen er kun med, når du betaler tre måneder forud.`;
}
