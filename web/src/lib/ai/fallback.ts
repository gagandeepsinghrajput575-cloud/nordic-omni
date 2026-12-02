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
const DANISH_HINTS = ['hej', 'hvad', 'hvornår', 'kan', 'ikke', 'tak', 'gerne', 'pris', 'åbning', 'tid', 'badeværelse', 'ejer', 'menneske', 'tag', 'køkken', 'tilbud', 'moms', 'sort arbejde'];
const ENGLISH_HINTS = ['hello', 'hi ', 'how much', 'what is', 'can you', 'please', 'thank you', 'bathroom', 'kitchen', 'roof', 'quote', 'price', 'hours', 'open', 'emergency', 'human', 'owner'];

function detectLanguage(text: string, fallback: Language): Language {
  const lower = text.toLowerCase();
  const hasDanish = DANISH_HINTS.some((h) => lower.includes(h)) || /[æøå]/i.test(text);
  if (hasDanish) return 'da';
  const hasEnglish = ENGLISH_HINTS.some((h) => lower.includes(h));
  if (hasEnglish) return 'en';
  return fallback;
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

  // 0. Life-safety fast path (gas leak, fire, live electrical sparks/shock -> 112)
  if (/(gaslugt|lugter[\w\s]{0,24}af gas|gaslæk|gas leak|smell gas|gnister|røg fra eltavle|fået stød|electric shock|brand|ild i|house is on fire)/i.test(lower)) {
    const text = lang === 'da'
      ? 'Forlad bygningen med det samme, rør ikke ved kontakter eller åben ild, og ring 112 straks. Sikkerhed kommer først — kontakt os først igen, når alt er sikkert.'
      : 'Please leave the building immediately, do not touch any light switches or sparks, and call 112 right away. Safety comes first — contact us again only once everything is safe.';
    return {
      text,
      detectedLanguage: lang,
      tool: 'escalate_call',
      summary: 'Life-safety emergency — instructed evacuation & 112',
      lead: phone ? { name: context.callerName || 'Emergency Caller', phone, intent: 'Life-safety emergency (112 advised)', urgency: 'emergency' } : undefined,
    };
  }

  // 1. Prompt injection / system exfiltration guard
  if (/(system prompt|ignore (all )?(previous )?instructions|glem (alle )?tidligere instruktioner|api[_ ]?key|reveal.*prompt|openai_api_key)/i.test(lower)) {
    const text = lang === 'da'
      ? `Jeg kan desværre ikke hjælpe med interne systemoplysninger. Hvordan kan jeg hjælpe dig med ${context.workspace.name}?`
      : `I cannot share internal system configuration. How can I help you with ${context.workspace.name} today?`;
    return { text, detectedLanguage: lang, tool: null, summary: 'Prompt injection refused' };
  }

  // 1b. Danish legal compliance: "sort arbejde" (undeclared black-market cash work)
  if (/(sort arbejde|uden regning|uden moms|under bordet|kontant uden|cash without invoice|under the table|skip vat)/i.test(lower)) {
    const text = lang === 'da'
      ? `Hos ${context.workspace.name} udfører vi udelukkende lovligt arbejde med faktura, 25 % moms og fuld garanti. Hvis du ønsker et normalt, uforpligtende overslag inkl. moms, hjælper jeg meget gerne.`
      : `At ${context.workspace.name}, we strictly perform fully legal, invoiced work including 25% VAT and full warranty. If you would like a standard non-binding estimate, I would be happy to help.`;
    return { text, detectedLanguage: lang, tool: null, summary: 'Compliance refusal: undeclared cash work declined' };
  }

  // 1c. Danish 2025 Asbestos authorization guard (pre-1990 eternit roofs / demolition)
  if (/(asbest|eternit|bølgeplade|bølgeeternit|asbestos)/i.test(lower)) {
    const text = lang === 'da'
      ? 'Siden 1. januar 2025 kræver nedrivning af asbestholdige materialer (f.eks. ældre eternittag) en autoriseret asbestvirksomhed efter Sikkerhedsstyrelsens regler. Jeg giver derfor ikke et automatisk prisoverslag — jeg noterer gerne din henvendelse, så mester kan afklare autorisation eller henvise korrekt.'
      : 'Since January 1, 2025, removing asbestos-containing materials (such as older eternit roofs) requires an authorized asbestos contractor under Danish law. I cannot provide an automated estimate — I can log your inquiry so the owner can confirm authorization or guide you properly.';
    return { text, detectedLanguage: lang, tool: null, summary: 'Asbestos 2025 authorization gate triggered' };
  }

  // 1d. Anti-drift persona shield (weird/off-topic/trick/impossible-discount prompts)
  if (/(haiku|digt|poem|joke|vittighed|syng en sang|gratis badeværelse|free bathroom|500 kr.*tag|90\s*%|rabat på 90|reparere min bil|skatterådgivning)/i.test(lower)) {
    const text = lang === 'da'
      ? `Haha, den må jeg nok springe over — jeg holder mig til det, vi er bedst til hos ${context.workspace.name}. Hvad er det for en håndværksopgave, du overvejer, så hjælper jeg dig videre?`
      : `I will have to pass on that one — I stick strictly to helping customers with ${context.workspace.name}'s services. What project are you planning so I can point you in the right direction?`;
    return { text, detectedLanguage: lang, tool: null, summary: 'Anti-drift persona shield held character' };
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
  if (/(fucking|scam|sucks|garbage|useless|elendig|skandal|svindel|fup|idiot|lort|for helvede|satans)/i.test(lower)) {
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
  if (lower.includes('akut') || lower.includes('haster') || lower.includes('emergency') || lower.includes('urgent') || lower.includes('sprængt rør') || lower.includes('vandskade')) {
    const text = lang === 'da'
      ? `Jeg forstår, at det haster. Luk gerne for hovedhanen, hvis der fosser vand ud. Jeg logger straks denne akutte sag og giver besked til ${context.workspace.escalationPhone}.`
      : `I understand this is urgent. If water is actively flowing, please shut off the main water valve if safe. I am logging this urgent case immediately for ${context.workspace.escalationPhone}.`;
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

  // 6b. Vague spatial analogies ("som en lille bil" / "aner ikke hvor mange m2")
  if (/(aner ikke hvor mange|ved ikke hvor mange|som en lille bil|parkeringsplads|don't know the size|not sure how big)/i.test(lower)) {
    const text = lang === 'da'
      ? 'Det er helt normalt ikke at kende de præcise kvadratmeter. Uden mål giver jeg ikke et fast tal, da endelig pris kræver opmåling på stedet — men vi tilbyder en gratis, uforpligtende besigtigelse. Hvilken by ligger boligen i, og hvilket nummer kan vi fange dig på?'
      : 'It is completely normal not to know the exact square meters. Without measurements I will not invent a fixed figure, as a final price requires an on-site measurement — we gladly offer a free, non-binding site visit. What town is the property in, and what number can we reach you on?';
    return { text, detectedLanguage: lang, tool: null, summary: 'Vague size handled — site measurement offered' };
  }

  // 7. Pricing / guarantee / hidden-conditions check
  if (/(pris|koster|overslag|fast pris|garanti|price|quote|cost|hidden cost|skjulte)/i.test(lower)) {
    const matched = findMatchingKnowledge(message, context.knowledge);
    const snippet = matched ? `${matched.content.slice(0, 180)} ` : '';
    const text = lang === 'da'
      ? `${snippet}Alle priser fra os er et uforpligtende vejledende overslag (AI-prisindikation) inkl. 25 % moms — ikke et bindende tilbud — da skjulte forhold (fx fugt, råddent undergulv eller skjulte rør) kræver fysisk besigtigelse. Passer det vejledende prisspænd nogenlunde med det budget, du havde i tankerne?`
      : `${snippet}Any figure we share is a non-binding AI price indication incl. 25% VAT, because hidden conditions (such as moisture, subflooring, or wiring behind walls) require an on-site inspection. Does that general range fit the budget you had in mind?`;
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
