import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BrainSchema, brainKnowledgeItems } from '../src/lib/ai/brain';
import { fallbackChatResult } from '../src/lib/ai/customer-chat';
import type { ChatContactContext } from '../src/lib/db/chat';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

const payload = BrainSchema.parse({
  business_summary: 'Dansk Byg renoverer badeværelser og køkkener i Storkøbenhavn.',
  services: [{ name: 'Badeværelse', description: 'Komplet renovering.', price_note: '' }],
  faqs: [{ question: 'Hvor lang tid tager det?', answer: 'Det afhænger af omfanget.' }],
  policies: ['Garanti kræver skriftlig aftale.'],
  qualification_questions: [{ key: 'Antal m2', question: 'Hvor mange m2?', why: 'Omfang' }],
  estimate_rules: ['Alle priser er vejledende.'],
  guardrails: ['Vær altid høflig.'],
  escalation_triggers: ['vandskade'],
  tone_notes: ['Kort og konkret.'],
  uncertainties: [],
  pricing_catalog_draft: [
    { service: 'Badeværelse', price_dkk: 120000, unit: 'fast', estimate_min_dkk: 90000, estimate_max_dkk: 150000 },
  ],
  proof_points: [{ project_type: 'Badeværelse', location: 'Glostrup', description: 'Fuldt renoveret.' }],
  brand_safety_prep: ['Ingen garantier uden aftale.'],
});

test('brain knowledge items default to Danish labels', () => {
  const titles = brainKnowledgeItems(payload).map((item) => item.title);
  assert.ok(titles.includes('AI-kompileret virksomhedsprofil'));
  assert.ok(titles.includes('Ydelse: Badeværelse'));
  assert.ok(titles.includes('Retningslinje 1'));
  assert.ok(titles.includes('Spørg om: Antal m2'));
  assert.ok(titles.includes('Overslagsregel 1'));
  assert.ok(titles.includes('Sikkerhedsregel 1'));
  assert.ok(titles.includes('Eskaleringsord'));
  assert.ok(titles.includes('Tone og formulering'));
  assert.ok(titles.includes('Priskatalog: Badeværelse'));
  assert.ok(titles.includes('Brand-Safety Regel 1'));
});

test('brain knowledge items render fully in English when locale is en', () => {
  const items = brainKnowledgeItems(payload, 'en');
  const titles = items.map((item) => item.title);
  assert.ok(titles.includes('AI-compiled company profile'));
  assert.ok(titles.includes('Service: Badeværelse'));
  assert.ok(titles.includes('Policy 1'));
  assert.ok(titles.includes('Ask about: Antal m2'));
  assert.ok(titles.includes('Estimate rule 1'));
  assert.ok(titles.includes('Guardrail 1'));
  assert.ok(titles.includes('Escalation triggers'));
  assert.ok(titles.includes('Tone and phrasing'));
  assert.ok(titles.includes('Price catalog: Badeværelse'));
  assert.ok(titles.includes('Brand-safety rule 1'));
  assert.ok(items.some((item) => item.content.includes('Why: Omfang')));
  for (const title of titles) {
    assert.doesNotMatch(
      title,
      /Ydelse:|Retningslinje|Spørg om:|Overslagsregel|Eskaleringsord|Tone og formulering|Priskatalog|Brand-Safety Regel/,
    );
  }
});

test('chat fallback escalation briefing follows the active language', () => {
  const context = { contact: { preferred_language: 'da' } } as unknown as ChatContactContext;
  assert.match(fallbackChatResult(context, false, 'da').escalation?.briefing ?? '', /sprogmodellen/);
  assert.match(fallbackChatResult(context, false, 'en').escalation?.briefing ?? '', /language model/);
});

test('score meter aria-label is caller-supplied instead of hardcoded English', () => {
  const src = read('src/components/ui/feedback.tsx');
  assert.match(src, /label\?: string/);
  assert.match(src, /aria-label={label}/);
  assert.doesNotMatch(src, /aria-label="Lead score"/);
});

test('cost ledger renders localized enum and rate labels instead of raw tokens', () => {
  const src = read('src/components/portal/CostLedgerPanel.tsx');
  assert.match(src, /verificationLabel\(/);
  assert.match(src, /rateCodeLabel\(/);
  assert.match(src, /Verificeret netto/);
  assert.match(src, /Needs review/);
  assert.match(src, /% udnyttelse/);
  assert.match(src, /DKK\/h cost/);
  assert.match(src, /DKK\/visit/);
  assert.doesNotMatch(src, /\{s\.rate_code\} ·/);
  assert.doesNotMatch(src, /\{verification\}\s*<\/Badge>/);
});
