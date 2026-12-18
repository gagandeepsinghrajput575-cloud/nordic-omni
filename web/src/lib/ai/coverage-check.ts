/**
 * Coverage self-check for compiled knowledge.
 *
 * Generates 20-50 questions directly from crawled source facts, then checks
 * each one against the compiled payload: it must either be answerable from the
 * compiled knowledge or be explicitly listed as an uncertainty. Gaps are
 * reported, never silently dropped.
 */

export interface CoverageSourceFact {
  category: string;
  text: string;
  sourceUrl: string;
}

export interface CoverageQuestion {
  id: string;
  question: string;
  category: string;
  sourceUrl: string;
  evidence: string[];
}

export type CoverageOutcome = 'answerable' | 'uncertainty' | 'gap';

export interface CoverageAnswer extends CoverageQuestion {
  outcome: CoverageOutcome;
  matched: string[];
  missing: string[];
}

export interface CoverageReport {
  total: number;
  answerable: number;
  listedAsUncertainty: number;
  unresolved: number;
  score: number;
  questions: CoverageAnswer[];
  gaps: Array<{ question: string; sourceUrl: string; missing: string[] }>;
}

const STOPWORDS = new Set(
  `og i at til på for med vi du de den det en et er som har kan skal vil ikke deres vores jer jeres man os fra af om ud ind over under også eller men så når hvor hvad hvem hvilken hvilke hvordan hvis bare kunne kun da endnu allerede altid aldrig meget mere mest this that the and or for with you your our we is are be to of in on at it as by from can will not have has do does what when where how which who why`.split(
    /\s+/,
  ),
);

export function looksDanish(text: string): boolean {
  return /[æøå]/i.test(text) || /\b(og|ikke|med|til|jer|jeres|koster|åbent|område)\b/i.test(text);
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(Boolean);
}

function evidenceTokens(text: string): string[] {
  const numbers = [...text.matchAll(/\d[\d.,]*/g)]
    .map((match) => match[0].replace(/[.,]/g, ''))
    .filter((value) => value.length >= 2);
  const significant = words(text).filter((word) => word.length >= 3 && !STOPWORDS.has(word));
  const evidence = [...new Set([...numbers, ...significant])];
  return evidence.slice(0, 6);
}

function subjectOf(text: string): string {
  return words(text)
    .filter((word) => !STOPWORDS.has(word))
    .slice(0, 6)
    .join(' ')
    .slice(0, 60);
}

function template(category: string, text: string, danish: boolean): string {
  const subject = subjectOf(text);
  switch (category) {
    case 'identity':
      return danish ? 'Hvem er I, og hvordan kontakter jeg jer?' : 'Who are you, and how do I contact you?';
    case 'pricing':
      return danish ? `Hvad koster ${subject || 'det'}?` : `What does ${subject || 'it'} cost?`;
    case 'opening_hours':
      return danish ? 'Hvornår har I åbent?' : 'When are you open?';
    case 'service_area':
      return danish ? 'Hvilket område dækker I?' : 'Which areas do you cover?';
    case 'guarantees':
      return danish ? 'Hvilken garanti giver I?' : 'What guarantee do you offer?';
    case 'policies':
      return danish ? `Hvad er jeres politik for ${subject || 'det'}?` : `What is your policy for ${subject || 'it'}?`;
    case 'qualification':
      return danish ? 'Hvad skal jeg oplyse for at få et tilbud?' : 'What should I share to get a quote?';
    case 'escalation':
      return danish ? 'Hvad gør jeg ved akut skade?' : 'What do I do in an emergency?';
    case 'logistics':
    case 'process':
      return danish ? `Hvordan foregår ${subject || 'det'}?` : `How does ${subject || 'it'} work?`;
    case 'faqs': {
      const question = /^([^?]{4,160})\?/.exec(text)?.[1]?.trim();
      if (question) return `${question}?`;
      return danish ? `Hvad siger I om ${subject || 'det'}?` : `What do you say about ${subject || 'it'}?`;
    }
    case 'services':
    default:
      return danish ? `Tilbyder I ${subject || 'det'}?` : `Do you offer ${subject || 'it'}?`;
  }
}

export function generateCoverageQuestions(
  facts: CoverageSourceFact[],
  options?: { min?: number; max?: number },
): CoverageQuestion[] {
  const min = options?.min ?? 20;
  const max = options?.max ?? 50;
  const seen = new Set<string>();
  const questions: CoverageQuestion[] = [];
  const push = (fact: CoverageSourceFact, question: string) => {
    const key = question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!key || seen.has(key) || questions.length >= max) return;
    seen.add(key);
    questions.push({
      id: `q${questions.length + 1}`,
      question,
      category: fact.category,
      sourceUrl: fact.sourceUrl,
      evidence: evidenceTokens(fact.text),
    });
  };

  for (const fact of facts) {
    push(fact, template(fact.category, fact.text, looksDanish(fact.text)));
    if (questions.length >= max) break;
  }
  if (questions.length < min) {
    for (const fact of facts) {
      const danish = looksDanish(fact.text);
      push(fact, danish ? `Hvad ved I om ${subjectOf(fact.text) || 'det'}?` : `What do you know about ${subjectOf(fact.text) || 'it'}?`);
      if (questions.length >= min) break;
    }
  }
  return questions;
}

function collectStrings(value: unknown, output: string[] = []): string[] {
  if (typeof value === 'string') output.push(value);
  else if (typeof value === 'number') output.push(String(value));
  else if (Array.isArray(value)) for (const entry of value) collectStrings(entry, output);
  else if (value && typeof value === 'object') {
    for (const entry of Object.values(value as Record<string, unknown>)) collectStrings(entry, output);
  }
  return output;
}

export function coverageKnowledgeText(payload: unknown): string {
  return collectStrings(payload).join('\n').toLowerCase();
}

export function scoreCoverage(
  questions: CoverageQuestion[],
  payload: unknown,
  uncertainties: string[],
): CoverageReport {
  const knowledge = coverageKnowledgeText(payload);
  const uncertaintyText = uncertainties.join('\n').toLowerCase();
  const answers: CoverageAnswer[] = questions.map((question) => {
    const evidence = question.evidence.map((token) => token.toLowerCase());
    const matched = evidence.filter((token) => knowledge.includes(token));
    const missing = evidence.filter((token) => !knowledge.includes(token));
    const numbers = evidence.filter((token) => /^\d/.test(token));
    const numbersMatched = numbers.every((token) => knowledge.includes(token));
    let outcome: CoverageOutcome = 'gap';
    if (evidence.length > 0 && numbersMatched && matched.length >= Math.ceil(evidence.length / 2)) {
      outcome = 'answerable';
    } else if (
      uncertaintyText.length > 0 &&
      evidence.some((token) => token.length >= 4 && uncertaintyText.includes(token)) &&
      (numbersMatched || matched.length >= 1)
    ) {
      outcome = 'uncertainty';
    }
    return { ...question, outcome, matched, missing };
  });
  const answerable = answers.filter((entry) => entry.outcome === 'answerable').length;
  const listedAsUncertainty = answers.filter((entry) => entry.outcome === 'uncertainty').length;
  const unresolved = answers.length - answerable - listedAsUncertainty;
  return {
    total: answers.length,
    answerable,
    listedAsUncertainty,
    unresolved,
    score: answers.length ? Math.round(((answerable + listedAsUncertainty) / answers.length) * 100) / 100 : 0,
    questions: answers,
    gaps: answers
      .filter((entry) => entry.outcome === 'gap')
      .map((entry) => ({ question: entry.question, sourceUrl: entry.sourceUrl, missing: entry.missing })),
  };
}
