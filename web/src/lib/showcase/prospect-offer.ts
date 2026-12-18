import { createHash, randomBytes } from 'node:crypto';

/**
 * Server-owned commercial offer authority for the public prospect demo funnel.
 * Neither browser inputs nor LLM outputs may override price or included scope.
 * Internal negotiation floors are intentionally excluded from public runtime code.
 */
export const STANDARD_OFFER_DKK = 4200 as const;
export const STANDARD_OFFER_USD = 600 as const;
export const RECEPTIONIST_ONLY_DKK = 2400 as const;
export const RECEPTIONIST_ONLY_USD = 350 as const;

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
  const amount = /(?:^|[^\d])4[., \u00a0]?200(?!\d)/.test(text);
  const inclusion = /what (?:do (?:i|we) |would (?:i|we) |(?:i|we) )?get|what(?: exactly)?(?:'s| is) included|hvad får (?:jeg|vi|man)|hvad (?:er med|indeholder|indgår)|inkluderet/i.test(text);
  const subscription = /per month|monthly|om måneden|pr\.?\s*m[då]|abonnement|scalix|full (?:system|plan)|hele (?:systemet|pakken)/i.test(text);
  const project = /m²|\bm2\b|fliser|tiles?|murerarbejde|bathroom|badeværelse|materialer|arbejdsløn|per hour/i.test(text);
  return amount && inclusion && (subscription || !project);
}

export function fullPlanAnswer(english: boolean): string {
  const monthly = STANDARD_OFFER_DKK.toLocaleString('da-DK');
  return english
    ? `For ${monthly} kr. per month you get the AI receptionist, call screening, enquiry summaries and quote drafts based on your rates and measurements. You approve each quote before sending. AI, calls and SMS are included. Setup costs 0 kr. and there’s no lock-in. Monthly service excludes Google Business Profile management. It’s included when you prepay for three months.`
    : `For ${monthly} kr. om måneden får du en AI-receptionist, der tager telefonen, afklarer opgaven og samler henvendelserne i din app. Du får også tilbudsudkast baseret på dine priser og mål. Du godkender selv hvert tilbud. AI, opkald og sms er inkluderet. Opstart koster 0 kr., og der er ingen binding. Drift af Google-profilen er kun med, når du betaler tre måneder forud.`;
}
