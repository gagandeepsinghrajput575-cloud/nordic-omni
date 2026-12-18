import type { NormalizedPage } from './site-normalize';

/**
 * Turns normalized website pages into atomic, classified, deduplicated facts.
 *
 * Every fact keeps its source URL and a verbatim quote from the page. Nothing
 * is generated here: the ledger can only contain text that exists in a source.
 */

export type KnowledgeCategory =
  | 'identity'
  | 'services'
  | 'pricing'
  | 'opening_hours'
  | 'service_area'
  | 'process'
  | 'guarantees'
  | 'policies'
  | 'faqs'
  | 'qualification'
  | 'escalation'
  | 'logistics';

export type RetentionReason =
  | 'kept'
  | 'ambiguous_kept'
  | 'stale_page'
  | 'duplicate'
  | 'boilerplate';

export interface KnowledgeFact {
  id: string;
  category: KnowledgeCategory;
  text: string;
  quote: string;
  sourceUrl: string;
  sourceTitle: string;
  confidence: number;
  retention: 'keep' | 'drop';
  retentionReason: RetentionReason;
  mergedSources: string[];
  conflict: boolean;
}

export interface KnowledgeConflict {
  topic: string;
  values: Array<{ text: string; quote: string; sourceUrl: string; sourceUrls: string[] }>;
}

export interface KnowledgeLedger {
  facts: KnowledgeFact[];
  kept: KnowledgeFact[];
  dropped: KnowledgeFact[];
  conflicts: KnowledgeConflict[];
  droppedPages: Array<{ url: string; reason: string }>;
}

export interface LedgerOptions {
  now?: Date;
  /** Pages untouched for longer than this are treated as stale. */
  staleAfterDays?: number;
  /** Pages untouched for longer than this are kept but flagged ambiguous. */
  agingAfterDays?: number;
  maxFacts?: number;
}

const STOPWORDS = new Set(
  `og i at til på for med vi du de den det en et er som har kan skal vil ikke deres vores jer jeres man os fra af om ud ind over under også eller men så når hvor hvad hvem hvilken hvilke hvordan hvis bare kunne kun da endnu allerede altid aldrig meget mere mest min din dit deres this that the and or for with you your our we is are be to of in on at it as by from can will not have has do does what when where how which who why`.split(
    /\s+/,
  ),
);

const CATEGORY_RULES: Array<{ category: KnowledgeCategory; pattern: RegExp; weight: number }> = [
  { category: 'escalation', pattern: /(akut\w*\s+(?:[a-zæøå]+\s+){0,3}(?:skade|service|problem|reparation|vand|brand|strøm|gas)|brand\b|vandskade|oversvøm\w*|låst ude|skadestue|politi|ringe (med det samme|straks)|emergency|urgent)/i, weight: 4 },
  { category: 'opening_hours', pattern: /(åbningstid|åbent|mandag|tirsdag|onsdag|torsdag|fredag|lørdag|søndag|kl\.?\s*\d{1,2}|opening hours|weekdays?)/i, weight: 3 },
  { category: 'pricing', pattern: /(\d[\d.,]*\s*(kr|dkk|kroner)|pris|koster|timepris|fastpris|tilbudspris|price|cost|from \d)/i, weight: 3 },
  { category: 'service_area', pattern: /(dækker|område|betjener|kører (vi )?i|servicerer|postnr|zip|area|cover|serving)/i, weight: 3 },
  { category: 'guarantees', pattern: /(garanti|reklamation|forsikret|autoriseret|certificeret|godkendt|warranty|guarantee)/i, weight: 3 },
  { category: 'policies', pattern: /(afbud|annuller|betaling|faktura|forudbetaling|fortrydelse|opsigelse|handelsbetingelser|persondata|privatliv|cancellation|payment|invoice|refund|policy)/i, weight: 3 },
  { category: 'process', pattern: /(proces|sådan (gør|foregår)|første skridt|derefter|til sidst|fremgangsmåde|vi starter med|process|step \d)/i, weight: 2 },
  { category: 'logistics', pattern: /(parkering|adgang|levering|transport|mødetid|forbered|tilkørsel|delivery|parking|access)/i, weight: 2 },
  { category: 'identity', pattern: /(cvr|vi er|siden \d{4}|hedder|ligger i|telefon|tlf|\+45|@[\w-]+\.|kontakt|contact|about)/i, weight: 2 },
  { category: 'services', pattern: /(ydelse|vi tilbyder|vi udfører|reparation|installation|service|opgave|behandling|offer|repair)/i, weight: 1 },
  { category: 'qualification', pattern: /(hvor (stor|mange|langt|høj)|hvilken type|hvad (skal|har) du brug|måler|adresse|postnr|what size|which type)/i, weight: 4 },
];

const HEADING_RULES: Array<{ category: KnowledgeCategory; pattern: RegExp }> = [
  { category: 'faqs', pattern: /\?$/ },
  { category: 'opening_hours', pattern: /(åbningstid|opening hours)/i },
  { category: 'pricing', pattern: /(pris|price|takst|koster)/i },
  { category: 'service_area', pattern: /(område|area|dækker|cover)/i },
  { category: 'guarantees', pattern: /(garanti|warranty)/i },
  { category: 'policies', pattern: /(politik|vilkår|betingelser|policy|terms|afbud|cancel)/i },
  { category: 'services', pattern: /(ydelse|service|behandling|produkt)/i },
  { category: 'process', pattern: /(proces|sådan|process|how it works)/i },
  { category: 'identity', pattern: /(om os|kontakt|about|contact)/i },
];

const QUESTION_HEADING = /^(hvad|hvordan|hvor|hvornår|hvorfor|hvilken|hvilke|kan|har|tilbyder|gør|do you|can i|what|how|when|where|why|which)\b/i;
const STALE_URL_DATE = /\/((?:19|20)\d{2})\//;

function normalizeHash(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokensOf(text: string): string[] {
  return normalizeHash(text)
    .split(' ')
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

export function numbersIn(text: string): string[] {
  return [...text.matchAll(/\d[\d.,]*/g)]
    .map((match) => match[0].replace(/[.,]/g, '').replace(/^0+(?=\d)/, ''))
    .filter((value) => value.length >= 2);
}

export function jaccard(a: string[], b: string[]): number {
  const left = new Set(a);
  const right = new Set(b);
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  for (const value of left) if (right.has(value)) intersection += 1;
  return intersection / (left.size + right.size - intersection);
}

function splitSentences(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) =>
      line
        .replace(/^[-•*]\s*/, '')
        .split(/(?<=[.!?])\s+(?=[A-ZÆØÅ0-9"'])/),
    )
    .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
    .filter((sentence) => sentence.length >= 20 && sentence.split(/\s+/).length >= 4);
}

function classifyHeading(heading: string): KnowledgeCategory | null {
  if (!heading) return null;
  for (const rule of HEADING_RULES) if (rule.pattern.test(heading)) return rule.category;
  return null;
}

function classifySentence(sentence: string, headingCategory: KnowledgeCategory | null): {
  category: KnowledgeCategory;
  confidence: number;
} {
  let best: { category: KnowledgeCategory; score: number } | null = null;
  for (const rule of CATEGORY_RULES) {
    if (!rule.pattern.test(sentence)) continue;
    if (!best || rule.weight > best.score) best = { category: rule.category, score: rule.weight };
  }
  if (best) {
    if (headingCategory && headingCategory === best.category) {
      return { category: best.category, confidence: 1 };
    }
    return { category: best.category, confidence: best.score >= 3 ? 0.9 : 0.7 };
  }
  if (headingCategory) return { category: headingCategory, confidence: 0.6 };
  return { category: 'services', confidence: 0.4 };
}

function isStale(lastModified: string | null, url: string, now: Date, staleAfterDays: number): boolean {
  const modified = lastModified ? Date.parse(lastModified) : NaN;
  if (Number.isFinite(modified)) {
    return now.getTime() - modified > staleAfterDays * 86_400_000;
  }
  const yearMatch = STALE_URL_DATE.exec(url);
  if (yearMatch) {
    return now.getFullYear() - Number(yearMatch[1]) > Math.ceil(staleAfterDays / 365);
  }
  return false;
}

function isAging(lastModified: string | null, now: Date, agingAfterDays: number): boolean {
  const modified = lastModified ? Date.parse(lastModified) : NaN;
  if (!Number.isFinite(modified)) return false;
  return now.getTime() - modified > agingAfterDays * 86_400_000;
}

export function extractKnowledgeFacts(pages: NormalizedPage[], options?: LedgerOptions): KnowledgeLedger {
  const now = options?.now ?? new Date();
  const staleAfterDays = options?.staleAfterDays ?? 1095;
  const agingAfterDays = options?.agingAfterDays ?? 730;
  const maxFacts = options?.maxFacts ?? 1500;

  const facts: KnowledgeFact[] = [];
  const droppedPages: Array<{ url: string; reason: string }> = [];
  let counter = 0;

  for (const page of pages) {
    if (isStale(page.lastModified, page.url, now, staleAfterDays)) {
      droppedPages.push({ url: page.url, reason: 'stale_page' });
      continue;
    }
    const aging = isAging(page.lastModified, now, agingAfterDays);
    for (const section of page.sections) {
      const headingCategory = classifyHeading(section.heading);
      const sentences = splitSentences(section.text);
      const isQuestion = section.heading.endsWith('?') || (QUESTION_HEADING.test(section.heading) && headingCategory === 'faqs');
      if (isQuestion && sentences.length > 0) {
        const answer = sentences.slice(0, 2).join(' ');
        const question = section.heading.replace(/\?+$/, '').trim();
        const questionCategory: KnowledgeCategory = /(hvor (stor|mange|langt|høj)|hvilken type|adresse|postnr|måler)/i.test(
          `${question} ${answer}`,
        )
          ? 'qualification'
          : 'faqs';
        counter += 1;
        facts.push({
          id: `f${counter}`,
          category: questionCategory,
          text: `${question}? ${answer}`.trim(),
          quote: answer,
          sourceUrl: page.url,
          sourceTitle: page.title,
          confidence: aging ? 0.6 : 0.95,
          retention: 'keep',
          retentionReason: aging ? 'ambiguous_kept' : 'kept',
          mergedSources: [],
          conflict: false,
        });
      }
      for (const sentence of sentences) {
        if (facts.length >= maxFacts) break;
        const { category, confidence } = classifySentence(sentence, headingCategory);
        const adjusted = aging ? Math.min(confidence, 0.6) : confidence;
        counter += 1;
        facts.push({
          id: `f${counter}`,
          category,
          text: sentence,
          quote: sentence,
          sourceUrl: page.url,
          sourceTitle: page.title,
          confidence: adjusted,
          retention: 'keep',
          retentionReason:
            adjusted < 0.7 || aging ? 'ambiguous_kept' : 'kept',
          mergedSources: [],
          conflict: false,
        });
      }
    }
  }

  const keptByHash = new Map<string, KnowledgeFact>();
  const duplicates: KnowledgeFact[] = [];
  for (const fact of facts) {
    const key = normalizeHash(fact.text);
    const existing = keptByHash.get(key);
    if (!existing) {
      keptByHash.set(key, fact);
      continue;
    }
    existing.mergedSources = [...new Set([...existing.mergedSources, fact.sourceUrl])];
    existing.confidence = Math.min(1, Math.max(existing.confidence, fact.confidence) + 0.05);
    duplicateMark(fact);
    duplicates.push(fact);
  }

  let kept = [...keptByHash.values()];
  const nearDuplicates: KnowledgeFact[] = [];
  for (let i = 0; i < kept.length; i += 1) {
    if (kept[i].retention === 'drop') continue;
    for (let j = i + 1; j < kept.length; j += 1) {
      if (kept[j].retention === 'drop') continue;
      if (kept[i].category !== kept[j].category) continue;
      const similarity = jaccard(tokensOf(kept[i].text), tokensOf(kept[j].text));
      if (similarity < 0.85) continue;
      const target = kept[i].text.length >= kept[j].text.length ? kept[i] : kept[j];
      const other = target === kept[i] ? kept[j] : kept[i];
      target.mergedSources = [...new Set([...target.mergedSources, other.sourceUrl, ...other.mergedSources])];
      target.confidence = Math.min(1, Math.max(target.confidence, other.confidence));
      duplicateMark(other);
      nearDuplicates.push(other);
    }
  }
  kept = kept.filter((fact) => fact.retention === 'keep');

  const conflicts: KnowledgeConflict[] = [];
  const conflictPairs = new Set<string>();
  const indexed = kept.map((fact) => ({
    fact,
    tokens: tokensOf(fact.text).filter((token) => !/^\d+$/.test(token)),
    numbers: numbersIn(fact.text).join(','),
  }));
  for (let i = 0; i < indexed.length; i += 1) {
    for (let j = i + 1; j < indexed.length; j += 1) {
      const left = indexed[i];
      const right = indexed[j];
      const a = left.fact;
      const b = right.fact;
      if (a.category !== b.category || a.sourceUrl === b.sourceUrl) continue;
      if (!left.numbers || !right.numbers) continue;
      if (left.numbers === right.numbers) continue;
      const shared = left.tokens.filter((token) => right.tokens.includes(token));
      if (shared.length === 0) continue;
      const overlap = shared.length / Math.min(left.tokens.length, right.tokens.length);
      const topicSimilarity = Math.max(jaccard(left.tokens, right.tokens), overlap);
      if (topicSimilarity < 0.5) continue;
      const pairKey = [a.id, b.id].sort().join(':');
      if (conflictPairs.has(pairKey)) continue;
      conflictPairs.add(pairKey);
      a.conflict = true;
      b.conflict = true;
      conflicts.push({
        topic: shared.slice(0, 6).join(' ') || a.category,
        values: [
          { text: a.text, quote: a.quote, sourceUrl: a.sourceUrl, sourceUrls: [...new Set([a.sourceUrl, ...a.mergedSources])] },
          { text: b.text, quote: b.quote, sourceUrl: b.sourceUrl, sourceUrls: [...new Set([b.sourceUrl, ...b.mergedSources])] },
        ],
      });
    }
  }

  const dropped = [...duplicates, ...nearDuplicates];
  return {
    facts,
    kept,
    dropped,
    conflicts,
    droppedPages,
  };
}

function duplicateMark(fact: KnowledgeFact): void {
  fact.retention = 'drop';
  fact.retentionReason = 'duplicate';
}
