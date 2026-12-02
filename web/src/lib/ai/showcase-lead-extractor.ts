import type { ChatTurn, Language } from '@/lib/types';

export interface ExtractedShowcaseLead {
  fullName: string;
  hasExplicitName: boolean;
  phoneNumber: string | null;
  intentSummary: string;
  pipelineStage: 'new_lead' | 'contacted' | 'qualified' | 'dire_escalated';
  leadScore: number;
  isEmergency: boolean;
  memorySummary: string;
}

const NAME_PATTERNS: RegExp[] = [
  /\b(?:jeg\s+hedder|mit\s+navn\s+er|det\s+er)\s+([A-ZÆØÅ][a-zæøå]+(?:\s+[A-ZÆØÅ][a-zæøå]+)?)/i,
  /\b(?:my\s+name\s+is|this\s+is|i\s+am|i'm)\s+([A-ZÆØÅ][a-zæøå]+(?:\s+[A-ZÆØÅ][a-zæøå]+)?)/i,
];

const STOP_NAMES = new Set([
  'en', 'et', 'ikke', 'bare', 'lige', 'her', 'der', 'meget', 'lidt', 'godt',
  'akut', 'interesseret', 'looking', 'calling', 'trying', 'here', 'just', 'very',
  'badeværelse', 'køkken', 'tag', 'vandskade', 'tilbud', 'pris',
]);

const EMERGENCY_RE =
  /\b(sprængt\s+rør|vandskade|oversvømmelse|gaslæk|gaslugt|brand|burst\s+pipe|flooding|gas\s+leak|fire|akut\s+vand|strømsvigt)\b/i;

const PROJECT_SCOPE_RE =
  /\b(badeværelse|badeværelset|køkken|køkkenet|tag|tagarbejde|tilbygning|renovering|vvs|elektriker|murer|tømrer|maler|varmepumpe|gulvvarme|fliser|m2|kvadratmeter|tilbud|pris|overslag|besigtigelse|bathroom|kitchen|roof|renovation|remodel|quote|estimate|plumbing|leak|utæt)\b/i;

function titleCase(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function extractNameFromText(text: string): string | null {
  for (const rx of NAME_PATTERNS) {
    const m = text.match(rx);
    if (m && m[1]) {
      const words = m[1].trim().split(/\s+/);
      if (words.length > 0 && !STOP_NAMES.has(words[0].toLowerCase())) {
        return titleCase(m[1]);
      }
    }
  }
  return null;
}

export function extractPhoneFromText(text: string): string | null {
  const m = text.match(/(?:\+45[\s-]?)?(?:\d[\s-]?){8}/);
  if (!m) return null;
  const digits = m[0].replace(/\D/g, '');
  if (digits.length === 8) return `+45${digits}`;
  if (digits.length === 10 && digits.startsWith('45')) return `+${digits}`;
  return null;
}

/**
 * Automatically turns ANY live showcase/demo conversation into a structured CRM lead
 * starting on Turn 1 — even before the caller shares a name or phone number — and
 * progressively enriches it as they speak.
 */
export function extractShowcaseLeadFromTurns(input: {
  turns: ChatTurn[];
  callerName?: string;
  callerPhone?: string;
  language: Language;
  sessionId?: string;
}): ExtractedShowcaseLead {
  const userTurns = input.turns
    .filter((t) => t.role === 'user' && t.content.trim().length > 0)
    .map((t) => t.content.trim());
  const combinedUserText = userTurns.join(' ');

  const explicitName =
    input.callerName?.trim() ||
    extractNameFromText(combinedUserText) ||
    null;

  const phoneNumber =
    (input.callerPhone?.trim() ? extractPhoneFromText(input.callerPhone) ?? input.callerPhone.trim() : null) ||
    extractPhoneFromText(combinedUserText);

  const isEmergency = EMERGENCY_RE.test(combinedUserText);
  const hasProjectScope = PROJECT_SCOPE_RE.test(combinedUserText);

  const fallbackName =
    input.language === 'da' ? 'Live Henvendelse (Demo)' : 'Live Demo Prospect';
  const fullName = explicitName || fallbackName;

  let pipelineStage: ExtractedShowcaseLead['pipelineStage'] = 'new_lead';
  let leadScore = 62;

  if (isEmergency) {
    pipelineStage = 'dire_escalated';
    leadScore = 95;
  } else if (hasProjectScope && (phoneNumber || explicitName)) {
    pipelineStage = 'qualified';
    leadScore = phoneNumber ? 88 : 80;
  } else if (hasProjectScope) {
    pipelineStage = 'qualified';
    leadScore = 76;
  } else if (phoneNumber || explicitName) {
    pipelineStage = 'contacted';
    leadScore = 70;
  }

  const snippet = userTurns.slice(-3).join(' · ').slice(0, 500);
  const intentSummary = snippet || (input.language === 'da' ? 'Live samtale i demo-rum' : 'Live showcase conversation');
  const sessionTag = input.sessionId ? `[session:${input.sessionId.slice(0, 48)}] ` : '';
  const memorySummary = `${sessionTag}Live AI-samtale (${userTurns.length} besked${userTurns.length === 1 ? '' : 'er'}): ${intentSummary}`.slice(
    0,
    2000,
  );

  return {
    fullName,
    hasExplicitName: Boolean(explicitName),
    phoneNumber,
    intentSummary,
    pipelineStage,
    leadScore,
    isEmergency,
    memorySummary,
  };
}
