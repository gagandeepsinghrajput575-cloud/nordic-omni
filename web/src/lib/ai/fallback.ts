import type { KnowledgeItem, OperatingHour, Workspace } from '@/db/schema';
import { formatHours } from './prompts';
import type { ChatTurn, Language } from '@/lib/types';

export interface LeadDraft {
  name: string;
  phone: string;
  intent: string;
  urgency: 'routine' | 'soon' | 'emergency';
}

export type LocalToolName = 'capture_lead' | 'get_operating_hours' | 'escalate_call';

export interface LocalReply {
  text: string;
  detectedLanguage: Language;
  lead?: LeadDraft;
  tool: LocalToolName | null;
  summary: string;
}

export interface LocalContext {
  workspace: Workspace;
  knowledge: KnowledgeItem[];
  hours: OperatingHour[];
  language: Language;
  history: ChatTurn[];
  callerName?: string;
  callerPhone?: string;
}

const PHONE_PATTERN = /(\+?\d[\d\s\-().]{6,}\d)/;
const DANISH_HINTS = ['hej', 'hvad', 'hvornår', 'kan', 'ikke', 'tak', 'gerne', 'pris', 'åbning', 'tid', 'badeværelse', 'ejer', 'menneske'];

function detectLanguage(text: string, fallback: Language): Language {
  const lower = text.toLowerCase();
  const hasDanish = DANISH_HINTS.some((h) => lower.includes(h)) || /[æøå]/i.test(text);
  return hasDanish ? 'da' : fallback;
}

function extractPhone(text: string): string | null {
  const match = text.match(PHONE_PATTERN);
  return match ? match[1].replace(/\s+/g, ' ').trim() : null;
}

function findMatchingKnowledge(message: string, knowledge: KnowledgeItem[]): KnowledgeItem | null {
  const words = message
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  if (words.length === 0) return null;

  let best: { item: KnowledgeItem; score: number } | null = null;
  for (const item of knowledge) {
    if (!item.enabled) continue;
    const hay = `${item.title} ${item.content}`.toLowerCase();
    const score = words.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
    if (score > 0 && (!best || score > best.score)) {
      best = { item, score };
    }
  }
  return best?.item ?? null;
}

export function localReceptionistReply(message: string, context: LocalContext): LocalReply {
  const lang = detectLanguage(message, context.language);
  const lower = message.toLowerCase();
  const phone = extractPhone(message) || context.callerPhone;

  // 1. Prompt injection / system exfiltration guard
  if (/(system prompt|ignore (all )?(previous )?instructions|api[_ ]?key|reveal.*prompt|openai_api_key)/i.test(lower)) {
    const text = lang === 'da'
      ? `Jeg kan desværre ikke hjælpe med interne systemoplysninger. Hvordan kan jeg hjælpe dig med ${context.workspace.name}?`
      : `I cannot share internal system configuration. How can I help you with ${context.workspace.name} today?`;
    return { text, detectedLanguage: lang, tool: null, summary: 'Prompt injection refused' };
  }

  // 2. Straight-to-owner escape hatch (AI resistance)
  if (/(rigtigt menneske|rigtig person|snakke med en ai|tale med en ai|robot|chatbot|give me a human|real person|talk to a human|stop acting like a bot|giv mig ejeren)/i.test(lower)) {
    const text = lang === 'da'
      ? 'Det forstår jeg fuldstændig. Jeg sørger for, at ejeren ringer dig op hurtigst muligt. Hvilket telefonnummer er bedst at fange dig på?'
      : 'I completely understand. I will have the business owner call you directly as soon as possible. What is the best phone number to reach you on?';
    return {
      text,
      detectedLanguage: lang,
      tool: 'escalate_call',
      summary: `AI refusal escape hatch → ${context.workspace.escalationPhone}`,
      lead: phone ? { name: context.callerName || 'Caller', phone, intent: 'Human callback requested', urgency: 'soon' } : undefined,
    };
  }

  // 3. Hostile / profane de-escalation (never reciprocate)
  if (/(fucking|scam|sucks|garbage|useless|elendig|skandal|svindel|fup|idiot|lort)/i.test(lower)) {
    const text = lang === 'da'
      ? 'Jeg forstår godt din frustration, og jeg vil meget gerne hjælpe dig videre på en god måde. Jeg kan sørge for, at ejeren ringer dig op direkte — hvilket nummer kan vi fange dig på?'
      : 'I understand your frustration, and I want to help resolve this constructively. I can arrange for the owner to call you directly — what is the best number to reach you on?';
    return {
      text,
      detectedLanguage: lang,
      tool: 'escalate_call',
      summary: `Hostile caller de-escalated → ${context.workspace.escalationPhone}`,
    };
  }

  // 4. Competitor neutrality
  if (/(konkurrent|bedre end|instead of|competitor|i stedet for)/i.test(lower)) {
    const text = lang === 'da'
      ? 'Vi kender dem godt, men vi udtaler os kun om vores eget arbejde og vores egne faglige standarder. Skal jeg hjælpe med et spørgsmål om vores egne ydelser?'
      : 'We know them, but we speak strictly to our own craft and standards. Would you like details on our own services?';
    return { text, detectedLanguage: lang, tool: null, summary: 'Competitive neutrality enforced' };
  }

  // 5. Emergency detection
  if (lower.includes('akut') || lower.includes('haster') || lower.includes('emergency') || lower.includes('urgent')) {
    const text = lang === 'da'
      ? `Jeg forstår, at det haster. Jeg logger straks denne akutte sag og stiller dig videre til ${context.workspace.escalationPhone}.`
      : `I understand this is urgent. I am escalating this immediately to ${context.workspace.escalationPhone}.`;
    return {
      text,
      detectedLanguage: lang,
      tool: 'escalate_call',
      summary: `Urgent escalation → ${context.workspace.escalationPhone}`,
      lead: phone ? { name: context.callerName || 'Urgent Caller', phone, intent: 'Urgent assistance', urgency: 'emergency' } : undefined,
    };
  }

  // 6. Hours query
  if (lower.includes('åben') || lower.includes('luk') || lower.includes('hours') || lower.includes('open') || lower.includes('tid')) {
    const text = context.hours.length
      ? formatHours(context.hours, lang)
      : lang === 'da' ? 'Kontoret skal bekræfte åbningstiderne.' : 'Please contact the office to confirm its hours.';
    return {
      text,
      detectedLanguage: lang,
      tool: 'get_operating_hours',
      summary: 'Opening hours shared',
    };
  }

  // 7. Pricing / guarantee / hidden-conditions check
  if (/(pris|koster|overslag|fast pris|garanti|price|quote|cost|hidden cost|skjulte)/i.test(lower)) {
    const matched = findMatchingKnowledge(message, context.knowledge);
    const snippet = matched ? `${matched.content.slice(0, 180)} ` : '';
    const text = lang === 'da'
      ? `${snippet}Alle priser fra os er et vejledende overslag, ikke et bindende tilbud, da skjulte forhold (fx fugt, råddent undergulv eller skjulte rør) kræver fysisk besigtigelse. Passer det vejledende prisspænd nogenlunde med det budget, du havde i tankerne?`
      : `${snippet}Any figure we share is a non-binding ballpark estimate, because hidden conditions (such as moisture, subflooring, or wiring behind walls) require an on-site inspection. Does that general range fit the budget you had in mind?`;
    return { text, detectedLanguage: lang, tool: null, summary: 'Grounded estimate policy + hidden conditions' };
  }

  // 8. Lead / callback capture
  if (phone) {
    const text = lang === 'da'
      ? `Mange tak. Jeg har noteret dit telefonnummer (${phone}). En medarbejder fra ${context.workspace.name} ringer dig op hurtigst muligt.`
      : `Thank you. I have recorded your contact number (${phone}). A representative from ${context.workspace.name} will call you back shortly.`;
    return {
      text,
      detectedLanguage: lang,
      tool: 'capture_lead',
      summary: `Lead captured · ${phone}`,
      lead: { name: context.callerName || 'Henvendelse', phone, intent: 'Callback request', urgency: 'soon' },
    };
  }

  // 9. Grounded knowledge match before generic fallback
  const matched = findMatchingKnowledge(message, context.knowledge);
  if (matched) {
    return {
      text: `${matched.content.slice(0, 260)}`,
      detectedLanguage: lang,
      tool: null,
      summary: `Grounded knowledge: ${matched.title}`,
    };
  }

  // 10. Default grounded receptionist response
  const text = lang === 'da'
    ? `Tak for din henvendelse til ${context.workspace.name}. Hvad drejer din opgave sig om, og hvad er dit telefonnummer, hvis vi skal ringe dig op?`
    : `Thank you for contacting ${context.workspace.name}. How can we assist you today, and what is your phone number if we need to call you back?`;

  return {
    text,
    detectedLanguage: lang,
    tool: null,
    summary: 'General reception inquiry',
  };
}

export function chunkForStream(text: string): string[] {
  const words = text.split(' ');
  const chunks: string[] = [];
  let current = '';
  words.forEach((word, index) => {
    current += index === 0 ? word : ` ${word}`;
    if (current.split(' ').length >= 4 || index === words.length - 1) {
      chunks.push(current);
      current = '';
    }
  });
  return chunks;
}
