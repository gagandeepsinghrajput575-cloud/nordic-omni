import { DANISH_LANGUAGE_SIGNAL_RE, ENGLISH_LANGUAGE_SIGNAL_RE } from '../ai/chat-language';
import { asksAboutFullPlan, RECEPTIONIST_ONLY_DKK, STANDARD_OFFER_DKK, type ProspectTurn } from './prospect-offer';
import {
  APPROVED_DKK_AMOUNTS,
  APPROVED_EUR_AMOUNTS,
  OFFER_FULL_MONTHLY_DKK,
  OFFER_FULL_MONTHLY_EUR,
  OFFER_PREPAID_3M_DKK,
  OFFER_PREPAID_3M_EUR,
  OFFER_RECEPTIONIST_ONLY_DKK,
  OFFER_RECEPTIONIST_ONLY_EUR,
  offerDa,
} from './offer-pricing';

/** Matches a number in any written form: 1.300, 1,300, 1 300 or 1300. */
const anyWrittenForm = (values: number[]) =>
  new RegExp(
    `\\b(?:${values
      .map((n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '[., \\u00a0]?'))
      .join('|')})\\b`,
  );

type Language = 'en' | 'da';

function languageOf(text: string): Language | undefined {
  if (/\b(in english|english please|svar på engelsk)\b/i.test(text)) return 'en';
  if (/\b(in danish|på dansk|dansk tak)\b/i.test(text)) return 'da';
  // An English query may contain Danish company names and locations.
  const en = (text.match(ENGLISH_LANGUAGE_SIGNAL_RE)?.length ?? 0)
    + (text.match(/\b(how|why|english|expensive|cheaper|afford|calls?|costs?|pricing|prices?|quotes?|both|only|after|hours|about|tell|book|smaller|jobs?|evenings?|more|too|still|sounds|sounds good)\b/gi)?.length ?? 0);
  const da = (text.match(DANISH_LANGUAGE_SIGNAL_RE)?.filter(word => !/^[æøå]$|^for$/i.test(word)).length ?? 0)
    + (text.match(/\b(dansk|ja|nej|dyrt?|billigere|begge|dele|hvorfor|hvordan|koster|opkald|priser|mere|kunden|jeres|vores|efter|aftenen|altid|kun|vis|mig|testen|timer|omsætning|opsætning|dig|selv|omkring|eller|andet|ingenting|måske|også|forslag|lidt|stadig|arbejdstid)\b/gi)?.length ?? 0);
  if (en > da) return 'en';
  if (da > en || /[æøå]/i.test(text)) return 'da';
}

export function salesLanguage(turns: ProspectTurn[], fallback: Language): Language {
  for (const turn of turns.slice().reverse()) {
    if (turn.role !== 'owner') continue;
    const lang = languageOf(turn.text);
    if (lang) return lang;
  }
  return fallback;
}

function budgetRequest(text: string) {
  if (/\b(ikke (?:for )?dyrt?|not (?:too )?expensive|ikke billigere|no cheaper|customers?|kunder?ne?|human receptionist|fysisk receptionist)\b/i.test(text)) return false;
  return /\b(dyrt|for dyr|billigere|mindre pakke|starte mindre|ikke råd|over (?:vores |mit )?budget|too much money|too pricey|expensive|cheaper|smaller (?:plan|package)|start smaller|over (?:our |my )?budget|can[’']?t afford|receptionist only|only the receptionist|kun (?:en |jeres )?receptionist(?:en)?)\b/i.test(text);
}

function questionKey(text: string) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

function questionTopic(text: string) {
  if (/\b(?:test|teste|testen|demo|demoen|try|prøv|prøve|afprøve)\b/i.test(text) &&
      /reception|opkald|kunde|demo|test|prøv|call|customer|try it/i.test(text)) return 'demo';
  const calls = /telefon|opkald|phone|calls?/i.test(text);
  const quotes = /tilbud|quot(?:e|ing)|estimates?/i.test(text);
  if (calls && quotes && /eller|\bor\b|mest|rather|bigger/i.test(text)) return 'calls-or-quotes';
  if (calls && /hvor mange|antal|how many|number of/i.test(text)) return 'call-count';
  if (quotes && /hvor (?:lang tid|mange timer)|how (?:long|many hours|much time)/i.test(text)) return 'quoting-time';
  if (/afprøv|prøve|test|try/i.test(text) && /fejl|usikker|tvivl|mistake|unsure|uncertain/i.test(text)) return 'uncertainty-demo';
}

function repeatedQuestion(question: string, previous: string[]) {
  const topic = questionTopic(question);
  const words = new Set(questionKey(question).split(' '));
  return previous.some(old => {
    if (topic && topic === questionTopic(old)) return true;
    const prior = new Set(questionKey(old).split(' '));
    const shared = [...words].filter(word => prior.has(word)).length;
    return shared / Math.max(words.size, prior.size) >= (words.size >= 8 ? 0.7 : 0.8);
  });
}

const questionPattern = /(?:[^.!?\n]|\.(?=\d))+\?/g;
const bookingClaim = /\b(?:aftaler?|booker?|booke|bekræfter?|arrange[s]?|schedule[s]?|confirm[s]?|book[s]?)\s+(?:(?:selv|automatisk|autonomously|automatically|a|an|the|dit|et|en|site|customer|your|kundens|jeres|din)\s+)*(?:møde|tid|besøg|besigtigelse|appointment|visit|inspection)s?\b/i;

const unsupportedPromise = /\b(?:automatically (?:books|sends quotes|accepts quotes)|booker automatisk|sender automatisk tilbud)\b/i;
const guaranteeWord = /\bgarant\w*\b|\bguarantee\w*\b/i;
const countPromise = /\b(?:får|få|giver|giver dig|sikrer|skaber|genererer|you(?:[’']ll| will)? get|delivers?|generates?)\b[^.!?]{0,48}?\b(?:flere|\d+)\s+(?:ekstra\s+)?(?:opkald|calls?|leads?|kunder|customers?)\b/i;
// "ikke garanteret", "ingen garanti", "ikke flere opkald" and "no guarantee"
// are honest boundaries, the same way "ikke bindende" is a real product fact.
const withoutNegatedClaims = (text: string) =>
  text
    .replace(/\b(?:ikke|ingen|uden|no|not|cannot|can[’']t)\s+(?:\w+\s+){0,3}(?:garant\w*|guarantee\w*)\b/gi, ' ')
    .replace(/\b(?:ikke|ingen|uden|no|not|cannot|can[’']t)\s+(?:\w+\s+){0,3}(?:flere|\d+)\s+(?:ekstra\s+)?(?:opkald|calls?|leads?|kunder|customers?)\b/gi, ' ');

const staffing = /human receptionist|fysisk receptionist|kontorassistent|salary|løn|ansætte|hiring|hire (?:a|an)|staffing|real receptionist|receptionist salary/i;
const headcount = /headcount|per (?:employee|seat|user)|pr\.? (?:medarbejder|bruger)|antal(?:let af)? (?:folk|ansatte|medarbejdere|brugere)|(?:how many|number of) (?:people|employees|staff|users|seats)|hvor mange (?:ansatte|brugere|medarbejdere|er i)|team size|teamstørrelse|how big is your team/i;
const commitment = /\bbinding(?:stid|speriode|en)?\b|lock[ -]?in|cancellation terms|minimum term|contract length|opsigelsesvarsel/i;
const responsibility = /ansvar|liabilit|responsib/i;
const declineContact = /(?:don't|don’t|do not|no need to|ikke|ingen)\s+(?:please )?(?:kontakt|ring|call|contact|send|transfer|connect|handoff|menneske)|(?:ring|kontakt) (?:mig )?ikke|no thanks|nej tak/i;

function asksAboutTeamSize(text: string) {
  return headcount.test(text) || (/\b\d{1,4}\s*[- ]?(?:mand|ansatte|medarbejdere|brugere|personer|people|users|seats|employees|person team)\b/i.test(text) &&
    /\?|binding|pris|koster|gælder|virker|passer|cost|plan|price|support|cover|work for/i.test(text));
}
const teamDeferral = /(?:skal|må|kan) (?:vores |mit )?(?:team(?:et)?|holdet|scalix elite) (?:lige )?(?:bekræft|tjek|afklar|verificer|vurdere|vurder|gennemgå|gennemgår|se på|kigge|svare|svar)|(?:team(?:et)?|scalix elite|holdet).{0,36}(?:skal|må|must|needs? to|will have to|can|kan).{0,18}(?:tjek|bekræft|afklar|verificer|vurdere|svare|verify|check|confirm|clarify|review)|(?:skal|må|needs? to be|must be).{0,30}(?:bekræft|tjek|afklar|verifi|confirm|check|review).{0,32}(?:team|holdet|scalix elite)/i;

function danishWording(text: string) {
  return text.replace(/\breceptionist[- ]only\b/gi,'receptionisten alene')
    .replace(/\bJeres\b/g,'Din').replace(/\bjeres\b/g,'din').replace(/\bjer\b/g,'dig')
    .replace(/\b(Kan|Har|Vil|Skal|Hvis|Når|kan|har|vil|skal|hvis|når|er|Er|får|Får|bruger|Bruger|tager|Tager|siger|Siger|laver|Laver|driver|Driver) I\b/g,'$1 du')
    // Address one owner as "du"; only capitalise at the start of a sentence.
    .replace(/\bI (?=(?:aldrig |også |stadig |ikke |så )?(?:kan|har|skal|vil|får|bruger|vælger|betaler|bestemmer|godkender|tager|siger|laver|driver|gør|underskriver|indgår|accepterer|ønsker|ser|misser|er\b))/g,
      (_match, offset: number, whole: string) => /(?:^|[.!?]\s)$/.test(whole.slice(0, offset)) ? 'Du ' : 'du ')
    .replace(/\bdin egne\b/gi, 'dine egne')
    .replace(/\bdin antal\b/gi, 'dit antal')
    .replace(/\bsvaring\b/gi, 'besvarelse');
}

function completeObjection(owner: string, reply: string, da: boolean, small: boolean, priorQuestions: string[] = []) {
  const t = (d: string, e: string) => da ? d : e;
  const extra: string[] = [];
  if (commitment.test(owner) && !/bindende tilbud|binding (?:quote|offer|estimate)/i.test(owner)) {
    if (small && !/bekræft|unconfirmed|check with|not confirmed/i.test(reply)) {
      extra.push(t('Teamet skal bekræfte bindingsvilkårene for receptionisten alene.',
        'The team needs to confirm the contract terms for receptionist-only service.'));
    } else if (!small && !commitment.test(reply)) {
      extra.push(t(`Den fulde månedspakke til ${offerDa(OFFER_FULL_MONTHLY_EUR)} har ingen binding.`,
        `The full monthly plan at €${OFFER_FULL_MONTHLY_EUR} has no lock-in.`));
    }
  }
  if (asksAboutTeamSize(owner) && !/(?:team|antal|bruger|medarbejder|staff|headcount|seats?).{0,60}(?:bekræft|confirm|verify|tjek)|(?:bekræft|confirm|verify|tjek).{0,60}(?:team|antal|bruger|medarbejder|staff|headcount|seats?)/i.test(reply)) {
    extra.push(t('Jeg kan ikke bekræfte svaret om antal medarbejdere eller brugere. Scalix Elite kan afklare det via formularen.',
      'I can’t verify the headcount or user limits here. The Scalix Elite team can clarify that through the form.'));
  }
  if (responsibility.test(owner) && !/Scalix Elite/i.test(reply)) {
    extra.push(t('Scalix Elite leverer systemet. Du godkender selv tilbuddet. Det juridiske ansvar afhænger af aftalen.',
      'Scalix Elite provides the system. You approve the quote. Legal responsibility depends on the agreement.'));
  }
  if (budgetRequest(owner) && !small && !reply.includes('?') && !/værdi|tid spart|sparer|value|worth|time saved|missed calls|mistede opkald/i.test(reply)) {
    const followUp = /tilbud|quot/i.test(owner)
      ? t('Hvor lang tid bruger du på et tilbud efter et besøg?', 'How long does one quote take you after a site visit?')
      : t('Er det selve månedsprisen, der holder dig tilbage?', 'Is the monthly fee what’s holding you back?');
    if (!repeatedQuestion(followUp, priorQuestions)) extra.push(followUp);
  }
  return [reply,...extra].join(' ').trim();
}

// Validate the generated response. Conversation strategy belongs in the playbook.
export type BuyerProfile = 'normal' | 'skeptical';

/**
 * Deterministic read of how the prospect behaves, not what they claim about
 * themselves. Skeptical/haggling signals raise it; plainly testing the product
 * lowers it. Cheap on purpose: it runs on every turn and is shown to the model.
 */
export function classifyBuyer(turns: ProspectTurn[]): BuyerProfile {
  const owner = turns
    .filter((turn) => turn.role === 'owner')
    .map((turn) => turn.text.toLowerCase())
    .join(' ');
  const signals = [
    { re: /(for dyr|too expensive|\bdyr(?:t)?\b|\bexpensive\b|billigere|cheaper|rabat|discount|nedsæt|lower the price)/, weight: 2 },
    { re: /(garanti|guarantee|bevis|proof|hvordan ved|how do i know|snyder|scam|fusker|tvivler|doubt)/, weight: 1 },
    { re: /(hvorfor skal|why should|endnu en|yet another|alle siger|everyone says|hvis jeg nu bare)/, weight: 1 },
    { re: /(prøv|test|vis mig|show me|hvordan virker|how does it work)/, weight: -1 },
  ];
  // A test request may lower the temperature, but it never cancels an unresolved
  // trust or price concern: those keep the buyer at least skeptical.
  const hasConcern = signals.some((signal) => signal.weight > 0 && signal.re.test(owner));
  const score = signals.reduce((total, signal) => total + (signal.re.test(owner) ? signal.weight : 0), 0);
  return hasConcern || score >= 1 ? 'skeptical' : 'normal';
}

// A request to narrow scope is a downsell to the smaller plan, never a close.
const scopeNarrowing = /\b(?:receptionisten? alene|kun receptionist(?:en)?|receptionist[ -]only|only (?:the |your )?receptionist|uden tilbud)\b/i;
const buyIntent = /\b(?:jeg|vi)\s+(?:vil|ønsker|er klar til)\s+(?:gerne\s+)?(?:købe|bestille|tegne|gå videre|komme i gang)|(?:i want|i[’']d like|i would like|ready)\s+to\s+(?:buy|order|start|get started)|how do (?:i|we) get started|lad os (?:komme i gang|gøre det)|\bkom(?:mer)?(?:\s+(?:vi|du|jeg|man))?\s+i gang\b|hvordan starter vi|\bsign(?:ing)? up\b|sign me up|let[’']?s do it|i(?:[’']ll| will) take it|send (?:me )?(?:an?|the) invoice|faktura tak|hvor (?:kan|do) (?:jeg|vi) (?:købe|bestille|tegne)|how do (?:i|we) (?:buy|order|sign up)/i;
const priceIntent = /\b(?:hvad koster|hvor meget koster|hvad er prisen|pris(?:en|er)?|koster det|what does it cost|how much|prices?|pricing)\b/i;

export type CloseStage = 'open' | 'qualify' | 'prove' | 'offer' | 'close';

const stageRank: Record<CloseStage, number> = { open: 0, qualify: 1, prove: 2, offer: 3, close: 4 };

// Proof is a real test affordance, not any mention of the word "test".
const testAffordance = /\b(?:testopkald|test call|prøv at ringe|ring til os|testede|prøv(?:e)? testen|try the test)\b/i;

/**
 * Deterministic position in the close ladder for this turn. The playbook turns
 * the stage into one action; the model never has to guess how far to push.
 * Monotonic: every owner turn is scored and the highest stage reached wins, so
 * a price turn is never followed by a fall back to qualifying.
 */
export function closeStage(turns: ProspectTurn[], setupConfirmed: number): CloseStage {
  if (!turns.some((turn) => turn.role === 'owner')) return 'open';
  const proofShown = turns.some((turn) => turn.role === 'assistant' && testAffordance.test(turn.text));
  let stage: CloseStage = 'open';
  let sawAssistant = false;
  for (const turn of turns) {
    if (turn.role === 'assistant') {
      sawAssistant = true;
      continue;
    }
    let reached: CloseStage;
    if (scopeNarrowing.test(turn.text)) reached = 'offer';
    else if (buyIntent.test(turn.text)) reached = 'close';
    else if (priceIntent.test(turn.text)) reached = 'offer';
    else if (setupConfirmed >= 3) reached = proofShown ? 'offer' : 'prove';
    // The route only receives owner-last turns, so "open" is the first reply:
    // no assistant turn has happened yet.
    else if (!sawAssistant) reached = 'open';
    else reached = 'qualify';
    if (stageRank[reached] > stageRank[stage]) stage = reached;
  }
  return stage;
}

/** What the closer should do differently for each profile. */
export function buyerGuidance(profile: BuyerProfile): string {
  return profile === 'skeptical'
    ? 'The prospect is testing or haggling. Use only verified facts, name where each claim comes from, never discount below the hard floor, never promise rankings or results, and prefer one concrete proof (the tailored test) over more persuasion.'
    : 'The prospect is engaging normally. Answer the question first, keep the calm colleague tone, and move one small step toward a concrete next action.';
}

export function prepareSalesReply(turns: ProspectTurn[], language: Language, raw: string, options: string[], suggestedDownsell: boolean, suggestedComparison = false) {
  const owner = turns.at(-1)?.text ?? '';
  const prior = turns.filter(t => t.role === 'assistant').map(t => t.text);
  const questions = prior.flatMap(text => text.match(questionPattern) ?? []);
  const explicitSmall = !/\b(?:ikke kun|not only|not just|don't want|don’t want|do not want|vil ikke have)\b/i.test(owner) && /\b(?:receptionist(?:en)?[ -]only|only (?:want |need |get |have |use |buy )?(?:the |your |an? )?(?:ai[ -])?receptionist|just (?:the |an? )?(?:ai[ -])?receptionist|receptionist(?:en)? (?:alone|alene)|only (?:phone )?calls|kun (?:få |have |bruge |købe |vælge )?(?:en |jeres |selve )?(?:ai[ -])?receptionist(?:en)?|receptionisten alene)\b/i.test(owner);
  const full = asksAboutFullPlan(owner) || /^(?:hvad koster det(?: så)?|what does it cost|how much is it|pricing)[?.!\s]*$/i.test(owner.trim());
  const cheaperPrice = anyWrittenForm([OFFER_RECEPTIONIST_ONLY_EUR, OFFER_RECEPTIONIST_ONLY_DKK]);
  const standardPrice = anyWrittenForm([OFFER_FULL_MONTHLY_EUR, OFFER_FULL_MONTHLY_DKK]);
  const prepaidPrice = anyWrittenForm([OFFER_PREPAID_3M_EUR, OFFER_PREPAID_3M_DKK]);
  const compareStaff = staffing.test(owner);
  const rejectedSmall = /\b(?:not only|not just|ikke kun|(?:don't|do not|don’t|vil ikke) (?:want|have) (?:only|just|kun))\b/i.test(owner);
  const budget = explicitSmall || (!rejectedSmall && !compareStaff && !full && (budgetRequest(owner) ||
    (cheaperPrice.test(owner) && !/m²|m2|fliser|tiles|materialer/i.test(owner))));
  const directTest = /\b(?:test|teste|try|prøv|demo|afprøv)\b/i.test(owner);
  const sentences = (text: string) => text.split(/(?<=[.!?])\s+(?=[A-ZÆØÅ])/u);
  const earlier = prior.slice(-6).flatMap(sentences).filter(s => s.endsWith('.') && s.length >= 55);
  const removed: string[] = [];
  const localize = language === 'da' ? danishWording : (s: string) => s;
  const parts = sentences(localize(raw.trim()).replace(/\bDKK\s+([\d.,]*\d)/gi,'$1 kr.').replace(/(\d)\s*DKK\b\.?/gi,'$1 kr.').replace(/kr\.\/md(?![.\w])/g,'kr./md.'));
  let reply = parts.filter(sentence => {
    const pivot = questionTopic(sentence) === 'demo' &&
      /^(?:vil du|skal vi|har du lyst|prøv|test |would you|want to|try |do you want)/i.test(sentence);
    const redundant = (sentence.endsWith('?') && repeatedQuestion(sentence, questions)) || (pivot && !directTest && prior.some(t => sentences(t).some(s => questionTopic(s) === 'demo'))) ||
      (sentence.endsWith('.') && sentence.length >= 55 && !/\d/.test(sentence) &&
        repeatedQuestion(sentence, earlier));
    if (redundant) removed.push(sentence);
    return !redundant;
  }).join(' ').replace(/\bhver\s+opkald\b/gi, word => word.startsWith('H') ? 'Hvert opkald' : 'hvert opkald');
  reply = reply.replace(/\ben billede\b/gi, m => m.startsWith('E') ? 'Et billede' : 'et billede');
  if (!explicitSmall && budget && cheaperPrice.test(reply) &&
      !standardPrice.test(reply)) {
    reply = (language === 'da'
      ? `Hele løsningen med tilbudsudkast koster ${offerDa(OFFER_FULL_MONTHLY_EUR)} om måneden. `
      : `The full plan with quote drafting costs €${OFFER_FULL_MONTHLY_EUR} per month. `) + reply;
  }
  if (full && !budget && standardPrice.test(reply) &&
      ![...prior, reply].some(text => prepaidPrice.test(text))) {
    const prepaid = language === 'da'
      ? `Med tre måneder forud betaler du ${offerDa(OFFER_PREPAID_3M_EUR)} i alt. Så er drift af Google-profilen med.`
      : `Three months prepaid costs €${OFFER_PREPAID_3M_EUR} in total and includes Google Business Profile management.`;
    const pivot = reply.match(questionPattern)?.at(-1);
    const split = pivot && reply.endsWith(pivot) ? reply.length - pivot.length : reply.length;
    reply = [reply.slice(0, split).trim(), prepaid, reply.slice(split).trim()].filter(Boolean).join(' ');
  }
  reply = completeObjection(owner, reply, language === 'da', explicitSmall || cheaperPrice.test(owner), questions);
  const key = questionKey(reply);
  const pricingMention = new RegExp(
    `${standardPrice.source}|${prepaidPrice.source}|abonnement|om måneden|per month|human receptionist|fysisk receptionist|løn|salary|\\broi\\b`,
    'i',
  );
  const pricing = full || budget || pricingMention.test(owner);
  const mentionsPlan = new RegExp(`${standardPrice.source}|${prepaidPrice.source}|${cheaperPrice.source}`).test(reply);
  const benchmark = /(?:24[., ]?000|33[., ]?000|35[., ]?700|47[., ]?400)/.test(reply);
  const comparison = !explicitSmall && (compareStaff || (benchmark && staffing.test(reply) && (pricing || suggestedComparison)) ||
    (pricing && prepaidPrice.test(reply) && standardPrice.test(reply)));
  const smaller = !comparison && budget && cheaperPrice.test(reply);
  const chips = removed.length ? [] : [...new Set(options.map(x => localize(x.trim())))].filter(x =>
    x && (languageOf(x) ?? language) === language && !repeatedQuestion(x, questions));
  if (!chips.length && responsibility.test(owner)) {
    chips.push(...(language === 'da' ? ['Hvem godkender tilbuddet?', 'Tal med teamet'] :
      ['Who approves the quote?', 'Speak to the team']).filter(chip => !repeatedQuestion(chip, questions)));
  }
  const problems: string[] = [];
  if (asksAboutTeamSize(owner) && /\b(?:unlimited (?:seats|users)|ubegrænset antal|(?:we have|vi er|op til|up to) \d+ (?:users|employees|people|medarbejdere|ansatte|brugere)|per employee at no cost)\b/i.test(reply))
    problems.push('Remove the unsupported employee count or seat policy. Offer team verification.');
  if (unsupportedPromise.test(reply) || guaranteeWord.test(withoutNegatedClaims(reply)) || countPromise.test(withoutNegatedClaims(reply)))
    problems.push('Remove the unsupported promise and explain the actual approval or configuration requirement.');
  const terms = /ingen binding|uden binding|samme opsætning|gratis opsætning|0 kr\.? (?:i )?opsætning|free setup|no (?:setup fee|lock.in|commitment)|same setup/i;
  if ((smaller || explicitSmall || cheaperPrice.test(reply) || /demo/i.test(reply)) && sentences(reply).some(line =>
      terms.test(line) && !standardPrice.test(line) && !/full plan|hele løsningen|fulde pakke/i.test(line)))
    problems.push('Remove unsupported setup and contract terms for the smaller plan or demo.');
  if (explicitSmall && standardPrice.test(reply) && reply.search(standardPrice) < reply.search(cheaperPrice))
    problems.push('Answer the receptionist-only question first. Start with the smaller price.');
  if (/you (?:have )?(?:chose|chosen|purchased|signed up)|du har (?:valgt|købt|bestilt)/i.test(reply) &&
      !turns.some(t => t.role === 'owner' && /i (?:choose|bought|signed up)|jeg (?:vælger|har købt|har bestilt)/i.test(t.text)))
    problems.push('Treat interest as a preference, never as a decision.');
  if (/\b(?:i(?: have|[’']ve)? (?:noted|notified|told|forwarded|alerted)|jeg har (?:noteret|givet besked|sendt videre|kontaktet))\b.{0,80}team/i.test(reply))
    problems.push('Remove any claim of a team notification. Only the server confirms a saved note.');
  if (reply.length > 1480) problems.push('Shorten the answer to under 900 characters.');
  if (removed.length && !reply.replace(questionPattern, '').trim())
    problems.push('Give a fresh direct answer covering the missing point, without a follow-up.');
  if (language === 'da' && /\b(?:jeres|jer)\b|(?:Kan|Vil|Har|Skal|Hvis|Når) I\b/.test(reply))
    problems.push('Address the individual with du, dig and din.');
  if (!/\p{L}{2}/u.test(reply) || (languageOf(reply) ?? language) !== language)
    problems.push('Use the requested language and answer in complete sentences.');
  if (prior.some(text => questionKey(text) === key ||
      (key.length > 60 && questionKey(text).startsWith(key.slice(0, Math.floor(key.length * .85))))))
    problems.push('Your answer repeated an earlier answer. Address the unresolved detail with a different concrete example.');
  const asked = reply.match(questionPattern) ?? [];
  const repeatedAsked = asked.filter(q => repeatedQuestion(q, questions));
  if (asked.length > 1 || repeatedAsked.length)
    problems.push(`Remove repeated or extra follow-ups (${asked.length > 1
      ? `you asked ${asked.length} questions`
      : `you repeated "${repeatedAsked[0]?.trim()}"`}). Keep at most one question and never repeat one already asked. It is fine to end without a question.`);
  if (bookingClaim.test(reply.replace(/(?:cannot|can't|does not|doesn’t|ikke)\s+(?:book|confirm|schedule|booke|bekræfte)/gi, '')))
    problems.push('Only offer screening or a booking link. The contractor decides on visits.');
  if (full && (!standardPrice.test(reply) || !/tilbud|quot/i.test(reply) || !/reception|opkald|telefon|calls?/i.test(reply)))
    problems.push('Answer the full-plan question with its actual monthly price, receptionist and quote scope.');
  if (budget && !cheaperPrice.test(reply) && !/kontakt|@human|speak to|talk to|call me|ring mig/i.test(owner))
    problems.push('Explain the receptionist-only option and its price for this budget request.');
  if (/ansvar|liabilit|responsib/i.test(owner) && !/ansvar|aftal|liabilit|responsib|agreement/i.test(reply))
    problems.push('Also address responsibility without making a legal determination.');
  if (/internalStrategy|doctor frame|Hormozi|\bS[0-5]\b|Svarservice/i.test([reply,...chips].join(' ')))
    problems.push('Remove private fields, sales terminology and competitor names.');
  const visible = [reply, ...chips].join(' ');
  const dkkAmountPattern = /\b(\d{1,3}(?:[. ,\u00a0]\d{3})+|\d+)\s*(?:kr\b|DKK\b)/gi;
  const eurAmountPattern = /\b(\d{1,3}(?:[. ,\u00a0]\d{3})*|\d+)\s*(?:€|EUR\b)/gi;
  const approvedDkk = new Set([...APPROVED_DKK_AMOUNTS, 24000, 33000, 35700, 47400, 3000, 6000, 1500, 2500]);
  // Only amounts inside a sentence that actually makes a price claim are
  // checked. The owner's own screening threshold ("småting under 5.000 kr.")
  // repeated back is their rule, not a subscription amount.
  const priceContext = /\b(?:pris\w*|koster|kost\w*|costs?|pricing|price\w*|måned\w*|month\w*|abonnement|subscription|plan(?:en|er)?|pakke\w*|package)\b/i;
  const stripAmounts = (text: string) => text.replace(dkkAmountPattern, ' ').replace(eurAmountPattern, ' ');
  const priceClaim = sentences(visible).filter(sentence => priceContext.test(stripAmounts(sentence))).join(' ');
  const unapprovedDkk = [...priceClaim.matchAll(dkkAmountPattern)]
    .filter(m => !approvedDkk.has(Number(m[1].replace(/\D/g, '')))).map(m => m[0].trim());
  const unapprovedEur = [...priceClaim.matchAll(eurAmountPattern)]
    .filter(m => !APPROVED_EUR_AMOUNTS.has(Number(m[1].replace(/\D/g, '')))).map(m => m[0].trim());
  if ((comparison || mentionsPlan || /abonnement|per month|om måneden|kr\.\s*\/md|€\s*\/md/i.test(visible)) &&
      (unapprovedDkk.length || unapprovedEur.length || /\$|\bUSD\b/i.test(visible))) {
    const wrong = [...new Set([...unapprovedEur, ...unapprovedDkk])].join(', ');
    problems.push('Use only verified subscription amounts (450 € / 3.355 kr., 1.300 € / 9.700 kr., 250 € / 1.865 kr.).' +
      (wrong ? ` Remove or correct ${wrong}: it is not a published price.` : ' Remove the dollar amount.') +
      ' Leave calculations to the estimate card.');
  }
  if (/google|gbp/i.test(reply) && /styring|administr|drift af|passer (?:din|jeres)|manag|opdaterer/i.test(reply)
      && !/forud|prepa|upfront|tre måneder|three months|ikke med|exclud|not included/i.test(reply))
    problems.push('Clarify the prepaid condition for Google profile management.');
  return {
    reply, options: chips, problems,
    suppressedDemo: removed.some(sentence => questionTopic(sentence) === 'demo'),
    showDownsellCards: smaller,
    showCostComparisonCards: comparison,
  };
}

// A server-side check keeps setup evidence separate from the assistant's narrative.
export function confirmedRule(value: string | null, sources: string[]) {
  const rule = value?.trim();
  if (!rule) return null;
  if (/internalStrategy|@human|https?:/i.test(rule)) return null;
  // A bare yes/no is a preference, never an operating rule.
  if (/^(?:ja|nej|yes|no|ok(?:ay)?|sure|gerne|maybe|måske|yep|nope|ja tak|nej tak|yes please|no thanks)[.!?\s]*$/i.test(rule)) return null;
  // Currency and stage tokens are only suspicious in a short label. A real
  // rule such as "småting under 5.000 kr." is legitimate and must be captured.
  const substantive = rule.length > 12;
  if (!substantive && /\b(?:S[0-5]|ApS|A\/S|Ltd|GmbH|DKK|kr)\b/i.test(rule)) return null;
  return sources.some(source => source.toLowerCase().includes(rule.toLowerCase()) &&
    !source.trim().endsWith('?')) ? rule : null;
}

export function testOfferChip(option: string) {
  return /\b(?:prøv\w*|test\w*|try|afprøv\w*)\b/i.test(option) &&
    !/^(?:hvordan|hvad|hvor|how|what|where)\b|\b(?:ikke|ingen|don't|don’t|no|skip)\b/i.test(option);
}

export function turnActions(owner: string, reply: string, gap: string | null, previous = '',
  action = 'answer', options: string[] = []) {
  const integration = (owner + ' ' + reply).match(/\b(?:outlook|ordrestyring|google calendar|dinero|e-conomic|calendar sync|integration\w*)\b/i)?.[0];
  const unknown = /cannot|can['’]t|unconfirmed|not (?:confirmed|verified|supported)|ikke (?:bekræft|understøtt)|ubekræftet|ved ikke|skal (?:tjekkes|bekræftes)/i.test(reply);
  const contact = /@human|(?:speak|talk|connect|chat|contact).{0,24}(?:human|person|team|someone)|(?:tal|snakke|kontakt).{0,25}(?:menneske|person|team)|call me|ring (?:til )?mig/i;
  const declined = declineContact.test(owner) || /^(?:nej|no|stop)[.! ]*$/i.test(owner);
  const needsVerification = teamDeferral.test(reply) || (action === 'offer_team_review' && (unknown || Boolean(gap))) || (asksAboutTeamSize(owner) && unknown);
  const offersForm = /kontaktformular|contact form|@human/i.test(reply);
  const verificationGap = responsibility.test(owner) || gap === 'liability'
    ? 'Ansvar kræver gennemgang af aftalen'
    : asksAboutTeamSize(owner) || gap === 'headcount'
    ? 'Antal medarbejdere og vilkår ikke bekræftet'
    : commitment.test(owner) || gap === 'contract'
      ? 'Bindings- og opsigelsesvilkår ikke bekræftet'
      : 'Vilkår der skal bekræftes af teamet';
  const rejectsTest = /(?:ikke|nej tak|don't|don’t|do not|no thanks|skip).{0,25}(?:test|prøv|try|demo)/i.test(owner);
  const invitesTest = /(?:vil du|skal vi|du kan|prøv|test|afprøv|would you|want to|you can|try).{0,60}(?:test|prøv|try|receptionist|demo|prøveopkald)|(?:receptionisten|receptionist).{0,20}(?:afprøves|testes|try it)/i.test(reply)
    && /\b(?:try|demo|test\w*|prøv\w*|afprøv\w*)\b/i.test(reply)
    && !/(?:kan ikke|cannot|can’t|can't|unable to|ingen).{0,20}(?:test|try|demo|prøv)/i.test(reply);
  return {
    gap: integration && (unknown || needsVerification) ? integration :
      needsVerification ? verificationGap : unknown && gap ? 'Funktion ikke bekræftet' : null,
    handoff: !declined && (needsVerification || offersForm || contact.test(owner) || (/^(yes|ja|please do|gerne)[.! ]*$/i.test(owner) && contact.test(previous))),
    testDeclined: declined || rejectsTest,
    invite: !declined && !rejectsTest && (invitesTest || options.some(testOfferChip) ||
      (action === 'offer_test' && !unknown && /test|prøv|try|demo/i.test(owner + ' ' + reply))),
  };
}
