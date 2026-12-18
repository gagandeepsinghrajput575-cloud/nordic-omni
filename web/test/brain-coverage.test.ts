import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateCoverageQuestions,
  scoreCoverage,
  type CoverageSourceFact,
} from '../src/lib/ai/coverage-check';
import {
  brainKnowledgeItems,
  compileBusinessBrain,
  parseBrainPayload,
  type BrainFactInput,
} from '../src/lib/ai/brain';

const FACTS: CoverageSourceFact[] = [
  { category: 'pricing', text: 'Udkørsel koster 495 kr.', sourceUrl: 'https://nordiskvvs.dk/priser' },
  { category: 'pricing', text: 'Timeprisen er 795 kr.', sourceUrl: 'https://nordiskvvs.dk/priser' },
  { category: 'pricing', text: 'Badeværelsesrenovering starter fra 45.000 kr.', sourceUrl: 'https://nordiskvvs.dk/priser' },
  { category: 'pricing', text: 'Varmepumpeinstallation koster fra 28.000 kr.', sourceUrl: 'https://nordiskvvs.dk/priser' },
  { category: 'pricing', text: 'Akut udkørsel koster 1.200 kr.', sourceUrl: 'https://nordiskvvs.dk/priser' },
  { category: 'pricing', text: 'Montage af ny vandvarmer koster 3.500 kr.', sourceUrl: 'https://nordiskvvs.dk/priser' },
  { category: 'services', text: 'Vi tilbyder varmepumpeinstallation i hele Storkøbenhavn.', sourceUrl: 'https://nordiskvvs.dk/ydelser' },
  { category: 'services', text: 'Vi udfører badeværelsesrenovering med fast pris.', sourceUrl: 'https://nordiskvvs.dk/ydelser' },
  { category: 'services', text: 'Vi reparerer utætte vandhaner og afløb.', sourceUrl: 'https://nordiskvvs.dk/ydelser' },
  { category: 'services', text: 'Vi installerer nye varmepumper og ventilation.', sourceUrl: 'https://nordiskvvs.dk/ydelser' },
  { category: 'services', text: 'Vi servicerer gasfyr og oliefyr.', sourceUrl: 'https://nordiskvvs.dk/ydelser' },
  { category: 'services', text: 'Vi hjælper med akut VVS-service om natten.', sourceUrl: 'https://nordiskvvs.dk/ydelser' },
  { category: 'opening_hours', text: 'Mandag til fredag 08:00-16:00, lukket i weekenden.', sourceUrl: 'https://nordiskvvs.dk/kontakt' },
  { category: 'service_area', text: 'Vi dækker hele Storkøbenhavn og Nordsjælland.', sourceUrl: 'https://nordiskvvs.dk/ydelser' },
  { category: 'guarantees', text: 'Vi giver 2 års garanti på udført arbejde.', sourceUrl: 'https://nordiskvvs.dk/ydelser' },
  { category: 'policies', text: 'Afbud senest 24 timer før besøget er gratis.', sourceUrl: 'https://nordiskvvs.dk/vilkar' },
  { category: 'policies', text: 'Faktura sendes efter arbejdets afslutning.', sourceUrl: 'https://nordiskvvs.dk/vilkar' },
  { category: 'policies', text: 'Vi tager imod MobilePay og bankoverførsel.', sourceUrl: 'https://nordiskvvs.dk/vilkar' },
  { category: 'process', text: 'Vi starter med et gratis besøg og måler op.', sourceUrl: 'https://nordiskvvs.dk/sadan' },
  { category: 'process', text: 'Derefter sender vi et skriftligt tilbud inden arbejdet.', sourceUrl: 'https://nordiskvvs.dk/sadan' },
  { category: 'identity', text: 'Vi er en autoriseret VVS-virksomhed i København.', sourceUrl: 'https://nordiskvvs.dk/' },
  { category: 'identity', text: 'Ring på 12 34 56 78 eller skriv til hej@nordiskvvs.dk.', sourceUrl: 'https://nordiskvvs.dk/kontakt' },
  { category: 'faqs', text: 'Kan I komme i weekenden? Weekendbesøg aftales særskilt.', sourceUrl: 'https://nordiskvvs.dk/faq' },
  { category: 'qualification', text: 'Hvad skal jeg oplyse? Fortæl om adressen og opgavens størrelse.', sourceUrl: 'https://nordiskvvs.dk/kontakt' },
  { category: 'escalation', text: 'Ved akut vandskade skal du lukke for vandet og ringe straks.', sourceUrl: 'https://nordiskvvs.dk/akut' },
  { category: 'logistics', text: 'Vi parkerer på gaden og tager opgaven med eget udstyr.', sourceUrl: 'https://nordiskvvs.dk/kontakt' },
];

test('coverage generates 20-50 unique questions from the crawled facts', () => {
  const questions = generateCoverageQuestions(FACTS);
  assert.ok(questions.length >= 20, `only ${questions.length} questions`);
  assert.ok(questions.length <= 50);
  assert.equal(new Set(questions.map((entry) => entry.question)).size, questions.length);
  assert.ok(questions.every((entry) => entry.sourceUrl.startsWith('https://')));
  assert.ok(questions.every((entry) => entry.evidence.length > 0));
  assert.ok(questions.some((entry) => /495/.test(entry.evidence.join(' '))));
  const padded = generateCoverageQuestions(FACTS.slice(0, 2), { min: 20, max: 50 });
  assert.ok(padded.length >= 2);
});

test('coverage scores answerable, explicitly uncertain and unresolved questions', () => {
  const facts: CoverageSourceFact[] = [
    { category: 'pricing', text: 'Udkørsel koster 495 kr.', sourceUrl: 'https://x.dk/pris' },
    { category: 'service_area', text: 'Vi dækker hele Storkøbenhavn.', sourceUrl: 'https://x.dk/omraade' },
    { category: 'services', text: 'Vi tilbyder tagarbejde.', sourceUrl: 'https://x.dk/ydelser' },
  ];
  const questions = generateCoverageQuestions(facts, { min: 3 });
  const payload = { business_summary: 'Udkørsel koster 495 kr.' };
  const report = scoreCoverage(questions, payload, ['Uafklaret om dækning i Storkøbenhavn']);
  assert.equal(report.total, 3);
  assert.equal(report.answerable, 1);
  assert.equal(report.listedAsUncertainty, 1);
  assert.equal(report.unresolved, 1);
  assert.equal(report.gaps.length, 1);
  assert.match(report.gaps[0].question, /tagarbejde/);
  assert.equal(report.score, Math.round((2 / 3) * 100) / 100);
});

const CORPUS = [
  'Nordisk VVS er en autoriseret VVS-virksomhed i København med CVR 12345678.',
  'Udkørsel koster 495 kr.',
  'Timeprisen er 795 kr.',
  'Vi dækker hele Storkøbenhavn og Nordsjælland.',
  'Vi giver 2 års garanti på udført arbejde.',
  'Ring på 12 34 56 78 eller skriv til hej@nordiskvvs.dk.',
  'Mandag til fredag 08:00-16:00, lukket i weekenden.',
  'Vi tilbyder varmepumpeinstallation.',
  'Vi udfører badeværelsesrenovering med fast pris.',
].join('\n');

const COMPILED = {
  business_summary: 'Nordisk VVS er en VVS-virksomhed i København. Udkørsel koster 495 kr og timeprisen er 795 kr.',
  services: [{ name: 'Varmepumpeinstallation', description: 'Vi tilbyder varmepumpeinstallation.', price_note: '' }],
  faqs: [{ question: 'Hvilken garanti giver I?', answer: 'Vi giver 2 års garanti på udført arbejde.' }],
  policies: [],
  qualification_questions: [],
  estimate_rules: [],
  guardrails: [],
  escalation_triggers: [],
  tone_notes: [],
  uncertainties: [],
  pricing_catalog_draft: [
    { service: 'Udkørsel', price_dkk: 495, unit: 'fast', estimate_min_dkk: null, estimate_max_dkk: null },
  ],
  proof_points: [],
  brand_safety_prep: [],
};

test('compileBusinessBrain runs ledger -> compile -> audit -> coverage without network', async () => {
  let prompt = '';
  const result = await compileBusinessBrain({
    tenantName: 'Nordisk VVS',
    language: 'da',
    sources: [{ kind: 'website', title: 'Nordisk VVS', location: 'https://nordiskvvs.dk/', rawText: CORPUS }],
    facts: FACTS.map(
      (fact): BrainFactInput => ({ ...fact, quote: fact.text, confidence: 0.9 }),
    ),
    conflicts: [
      { topic: 'timepris', values: [{ text: '795 kr', sourceUrl: 'https://nordiskvvs.dk/priser' }, { text: '845 kr', sourceUrl: 'https://nordiskvvs.dk/akut' }] },
    ],
    ingestion: { pages: 1, facts: FACTS.length, kept: FACTS.length, dropped: 2, conflicts: 1 },
    infer: async ({ user }) => {
      prompt = user;
      return COMPILED;
    },
  });

  assert.match(prompt, /VERIFIED FACT LEDGER/);
  assert.match(prompt, /CONFLICTING SOURCES/);
  assert.notEqual(result.model, 'fallback');
  assert.equal(result.payload.business_summary, COMPILED.business_summary);
  assert.ok(result.coverage, 'coverage report missing');
  assert.ok(result.coverage.total >= 20 && result.coverage.total <= 50);
  assert.ok(result.coverage.score >= 0 && result.coverage.score <= 1);
  assert.ok(result.coverage.gaps.every((gap) => gap.sourceUrl.startsWith('https://')));
  assert.ok(result.warnings.some((warning) => warning.includes('Coverage self-check')));
  assert.equal(result.ingestion?.conflicts, 1);
  assert.equal(result.sources?.length, 1);
  assert.ok(
    result.payload.uncertainties.some(
      (entry) => /Uafklaret modstrid/.test(entry) && entry.includes('https://nordiskvvs.dk/akut'),
    ),
  );
  assert.ok(result.payload.guardrails.some((rule) => /bindende tilbud/.test(rule)));
  assert.deepEqual(parseBrainPayload(JSON.parse(JSON.stringify(result.payload))), result.payload);

  const da = brainKnowledgeItems(result.payload, 'da');
  const en = brainKnowledgeItems(result.payload, 'en');
  assert.ok(da.some((item) => item.title.startsWith('Ydelse:')));
  assert.ok(en.some((item) => item.title.startsWith('Service:')));
  assert.equal(da[0].content, en[0].content);
});
