import type { BrainPayload } from './brain';

/**
 * Post-compile guardrail audit.
 *
 * Every concrete claim the compiler produced (numbers, prices, certifications,
 * guarantees, coverage, response times) must be traceable to the supplied
 * source corpus. Anything that is not is removed and recorded as an
 * uncertainty instead of being silently trusted.
 */

export interface BrainAuditRemoval {
  field: string;
  value: string;
  reason: string;
}

export interface BrainAuditResult {
  payload: BrainPayload;
  warnings: string[];
  removed: BrainAuditRemoval[];
}

const CLAIM_TERMS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /autoriseret|certificeret|godkendt|akkrediteret|medlem af|certified|accredited/gi, label: 'certification' },
  { pattern: /garanti|warranty/gi, label: 'guarantee' },
  { pattern: /hele danmark|landsdækkende|nationwide/gi, label: 'coverage' },
  { pattern: /inden for|within/gi, label: 'response_time' },
];

function corpusNumbers(corpusText: string): Set<string> {
  const numbers = new Set<string>();
  for (const match of corpusText.matchAll(/\d[\d.,]*/g)) {
    const value = match[0].replace(/[.,]/g, '').replace(/^0+(?=\d)/, '');
    if (value.length >= 1) numbers.add(value);
  }
  return numbers;
}

function numbersOf(value: string): string[] {
  return [...value.matchAll(/\d[\d.,]*/g)]
    .map((match) => match[0].replace(/[.,]/g, '').replace(/^0+(?=\d)/, ''))
    .filter((number) => number.length >= 2);
}

function violations(value: string, corpus: string, numbers: Set<string>): string[] {
  const found: string[] = [];
  for (const number of numbersOf(value)) {
    if (!numbers.has(number)) found.push(`number:${number}`);
  }
  const lower = corpus.toLowerCase();
  for (const claim of CLAIM_TERMS) {
    for (const match of value.matchAll(claim.pattern)) {
      const term = match[0].toLowerCase();
      if (!lower.includes(term)) found.push(`claim:${claim.label}:${term}`);
    }
  }
  return found;
}

function uncertaintyFor(value: string, language: 'da' | 'en'): string {
  const short = value.replace(/\s+/g, ' ').trim().slice(0, 180);
  return language === 'da'
    ? `Ikke bekræftet i kilden og derfor ikke brugt: "${short}"`
    : `Not confirmed in the source, so not used: "${short}"`;
}

function warningFor(removed: number, language: 'da' | 'en'): string {
  return language === 'da'
    ? `${removed} udsagn kunne ikke spores til kilden og er flyttet til usikkerheder.`
    : `${removed} claim(s) could not be traced to the source and were moved to uncertainties.`;
}

function requiredGuardrails(language: 'da' | 'en'): string[] {
  return language === 'da'
    ? [
        'Vær altid høflig, rolig og imødekommende, også hvis kunden er frustreret.',
        'Giv aldrig et bindende tilbud; sig altid at prisen er et vejledende overslag.',
      ]
    : [
        'Stay polite, calm and welcoming, even when the customer is frustrated.',
        'Never give a binding quote; always say the price is an indicative estimate.',
      ];
}

export function auditBrainPayload(
  payload: BrainPayload,
  corpusText: string,
  language: 'da' | 'en' = 'da',
): BrainAuditResult {
  const numbers = corpusNumbers(corpusText);
  const removed: BrainAuditRemoval[] = [];
  const uncertainties = [...payload.uncertainties];

  const check = (field: string, value: string): boolean => {
    const found = violations(value, corpusText, numbers);
    if (found.length === 0) return true;
    removed.push({ field, value, reason: found.join(', ') });
    uncertainties.push(uncertaintyFor(value, language));
    return false;
  };

  const summaryOk = check('business_summary', payload.business_summary);

  const services = payload.services.filter((service) =>
    check(`services:${service.name}`, `${service.name} ${service.description} ${service.price_note}`),
  );
  const faqs = payload.faqs.filter((faq) => check(`faqs:${faq.question}`, `${faq.question} ${faq.answer}`));
  const policies = payload.policies.filter((policy, index) => check(`policies:${index}`, policy));
  const qualification = payload.qualification_questions.filter((question) =>
    check(`qualification:${question.key}`, `${question.question} ${question.why}`),
  );
  const estimateRules = payload.estimate_rules.filter((rule, index) => check(`estimate_rules:${index}`, rule));
  const escalation = payload.escalation_triggers.filter((trigger, index) => check(`escalation:${index}`, trigger));
  const tone = payload.tone_notes.filter((note, index) => check(`tone:${index}`, note));
  const brandSafety = payload.brand_safety_prep.filter((note, index) => check(`brand_safety:${index}`, note));
  const proofPoints = payload.proof_points.filter((proof) =>
    check(`proof_points:${proof.project_type}`, `${proof.project_type} ${proof.location} ${proof.description}`),
  );
  const pricing = payload.pricing_catalog_draft.filter((draft) => {
    const priceOk = numbers.has(String(draft.price_dkk));
    const topicTokens = draft.service
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((token) => token.length >= 4);
    const topicOk =
      topicTokens.length === 0 ||
      topicTokens.some((token) => corpusText.toLowerCase().includes(token));
    if (priceOk && topicOk) return true;
    const value = `${draft.service}: ${draft.price_dkk} kr. (${draft.unit})`;
    removed.push({
      field: `pricing_catalog_draft:${draft.service}`,
      value,
      reason: !priceOk ? `number:${draft.price_dkk}` : 'service_not_in_source',
    });
    uncertainties.push(uncertaintyFor(value, language));
    return false;
  });

  const guardrails = [...payload.guardrails];
  for (const required of requiredGuardrails(language)) {
    if (!guardrails.includes(required)) guardrails.push(required);
  }

  const warnings: string[] = [];
  if (!summaryOk) {
    warnings.push(
      language === 'da'
        ? 'Resuméet indeholdt udsagn, der ikke kunne spores til kilden. Gennemgå det før godkendelse.'
        : 'The summary contained claims that could not be traced to the source. Review it before approving.',
    );
  }
  if (removed.length > 0) warnings.push(warningFor(removed.length, language));

  return {
    payload: {
      ...payload,
      services,
      faqs,
      policies,
      qualification_questions: qualification,
      estimate_rules: estimateRules,
      escalation_triggers: escalation,
      tone_notes: tone,
      brand_safety_prep: brandSafety,
      proof_points: proofPoints,
      pricing_catalog_draft: pricing,
      guardrails,
      uncertainties: [...new Set(uncertainties)].slice(0, 30),
    },
    warnings,
    removed,
  };
}
