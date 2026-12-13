import { createHash, randomBytes } from 'node:crypto';

/**
 * Server-owned commercial offer authority for the public prospect demo funnel.
 * Neither browser inputs nor LLM outputs may override price or included scope.
 * Internal negotiation floors are intentionally excluded from public runtime code.
 */
export const STANDARD_OFFER_DKK = 8500 as const;

export const STANDARD_OFFER_MODULES = [
  '24/7 AI Receptionist',
  'Owner Setup & Quoting Assistant',
  'Google Business Profile & Review Flow',
] as const;

export type ProspectRequestType = 'standard_offer' | 'callback';

export interface ObservedTestCallItem {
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
