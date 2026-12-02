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
  /\b(sprængt\s+rør|vandskade|oversvømmelse|gaslæk|gaslugt|lugter\s+af\s+gas|gnister|røg\s+fra\s+eltavle|fået\s+stød|brand|burst\s+pipe|flooding|gas\s+leak|electric\s+shock|fire|akut\s+vand|strømsvigt)\b/i;

const PROJECT_SCOPE_RE =
  /\b(badeværelse|badeværelset|køkken|køkkenet|tag|tagarbejde|tilbygning|renovering|vvs|elektriker|murer|tømrer|maler|varmepumpe|gulvvarme|fliser|m2|kvadratmeter|tilbud|pris|overslag|besigtigelse|bathroom|kitchen|roof|renovation|remodel|quote|estimate|plumbing|leak|utæt)\b/i;

const INJECTION_NAME_RE =
  /(ignore|instructions|system\s*prompt|quote\s*0|api[_ ]?key|drop\s+table|<script|[{}\[\]<>])/i;

const DANISH_UNITS: Record<string, number> = {
  nul: 0, en: 1, et: 1, to: 2, tre: 3, fire: 4, fem: 5, seks: 6, syv: 7, otte: 8, ni: 9,
  ti: 10, elleve: 11, tolv: 12, tretten: 13, fjorten: 14, femten: 15, seksten: 16,
  sytten: 17, atten: 18, nitten: 19, tyve: 20, tredive: 30, fyrre: 40,
  halvtreds: 50, tres: 60, halvfjerds: 70, firs: 80, halvfems: 90,
};

function parseDanishPairToken(token: string): string | null {
  const clean = token.toLowerCase().replace(/[^a-zæøå]/g, '');
  if (!clean) return null;
  if (clean in DANISH_UNITS) {
    return String(DANISH_UNITS[clean]).padStart(2, '0');
  }
  const compound = clean.match(/^(en|et|to|tre|fire|fem|seks|syv|otte|ni)og(tyve|tredive|fyrre|halvtreds|tres|halvfjerds|firs|halvfems)$/);
  if (compound) {
    const val = DANISH_UNITS[compound[1]] + DANISH_UNITS[compound[2]];
    return String(val).padStart(2, '0');
  }
  return null;
}

export function sanitizeCallerName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[\r\n\t<>`{}[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length < 2 || INJECTION_NAME_RE.test(cleaned)) return null;
  return cleaned.slice(0, 50);
}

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
        return sanitizeCallerName(titleCase(m[1]));
      }
    }
  }
  return null;
}

export function extractPhoneFromText(text: string): string | null {
  const m = text.match(/(?:\+45[\s-]?)?(?:\d[\s-]?){8}/);
  if (m) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length === 8 && /^[2-9]\d{7}$/.test(digits)) return `+45${digits}`;
    if (digits.length === 10 && /^45[2-9]\d{7}$/.test(digits)) return `+${digits}`;
  }
  // Fallback: Danish spoken 2-digit number pairs (e.g. "tyve elleve toogtyve treogtredive")
  const tokens = text.toLowerCase().split(/[\s,.-]+/);
  const pairs: string[] = [];
  for (const tok of tokens) {
    const parsed = parseDanishPairToken(tok);
    if (parsed) {
      pairs.push(parsed);
      if (pairs.length === 4) {
        const joined = pairs.join('');
        if (/^[2-9]\d{7}$/.test(joined)) return `+45${joined}`;
        pairs.shift();
      }
    } else if (pairs.length > 0 && tok !== 'og' && tok !== 'øh') {
      pairs.length = 0;
    }
  }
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
    sanitizeCallerName(input.callerName) ||
    extractNameFromText(combinedUserText) ||
    null;

  const phoneNumber =
    (input.callerPhone?.trim() ? extractPhoneFromText(input.callerPhone) : null) ||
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
