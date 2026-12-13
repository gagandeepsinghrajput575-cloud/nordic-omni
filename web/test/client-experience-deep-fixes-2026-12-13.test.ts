import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  detectActiveChatLanguage,
  detectDeterministicChatEscalation,
  stripUnbackedEstimateProse,
} from '../src/lib/ai/customer-chat';
import { calculateEstimate } from '../src/lib/estimation';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

test('CE Fix 1: product phrases never trigger a life-safety emergency, real ones still do', () => {
  assert.equal(detectDeterministicChatEscalation('I want a brand-new kitchen', {}), null);
  assert.equal(detectDeterministicChatEscalation('Vi skal have et brand-nyt badeværelse', {}), null);
  assert.equal(detectDeterministicChatEscalation('We would like a fire pit in the garden', {}), null);

  assert.equal(
    detectDeterministicChatEscalation('The house is on fire', {})?.reason,
    'high_value_emergency',
  );
  assert.equal(
    detectDeterministicChatEscalation('der er brand i køkkenet', {})?.reason,
    'high_value_emergency',
  );
  assert.equal(
    detectDeterministicChatEscalation('there is a gas leak', {})?.reason,
    'high_value_emergency',
  );
});

test('CE Fix 2: short English emergency messages are classified as English', () => {
  assert.equal(detectActiveChatLanguage('Gas leak!', 'da'), 'en');
  assert.equal(detectActiveChatLanguage('Fire!', 'da'), 'en');
  assert.equal(detectActiveChatLanguage('Burst pipe!', 'da'), 'en');
  assert.equal(detectActiveChatLanguage('hej med dig', 'da'), 'da');
});

test('CE Fix 3: bare and shorthand DKK amounts count as unbacked price prose', () => {
  for (const text of [
    'Det koster cirka 5000 kr.',
    'Prisen er 800 kr.',
    'Prisen er 12.500,-',
    'Det koster 950 kroner.',
    'Det bliver 195.000-285.000 kr.',
  ]) {
    assert.notEqual(stripUnbackedEstimateProse(text, true), text, text);
  }
  for (const text of ['Ring 112 ved fare.', 'Arealet er 2 m².', 'Vi åbner kl. 12.30.']) {
    assert.equal(stripUnbackedEstimateProse(text, true), text, text);
  }
});

test('CE Fix 5: persisted scope-review and material-inspection flags are enforced on every turn', () => {
  const src = read('src/lib/ai/receptionist-text-turn.ts');
  assert.match(src, /if \(scopeReviewRequired\) \{/);
  assert.match(src, /if \(materialInspectionRequired\) \{/);
  assert.doesNotMatch(src, /scopeReviewRequired && extracted\.patch\.scopeReviewRequired/);
  assert.doesNotMatch(src, /materialInspectionRequired && extracted\.patch\.materialInspectionRequired/);
});

test('CE Fix 4: unverified visitor input cannot overwrite an established phone or email', () => {
  const src = read('src/lib/db/trusted-records.ts');
  assert.doesNotMatch(src, /phone_number = coalesce\(\$\{normalizedPhone\}, phone_number\)/);
  assert.match(src, /phone_number = coalesce\(nullif\(phone_number, ''\), \$\{normalizedPhone\}\)/);
  assert.doesNotMatch(src, /email = coalesce\(\$\{cleanEmail\}, email\)/);
});

test('CE Fix 8: the unauthenticated call-save route only writes into demo workspaces', () => {
  const src = read('src/app/api/calls/route.ts');
  assert.match(src, /workspace\.kind !== 'demo'/);
});

test('CE Fix 6: quote preferences resolve a real tenant instead of apiRequireTenant("")', () => {
  const src = read('src/app/api/portal/quote-preferences/route.ts');
  assert.doesNotMatch(src, /apiRequireTenant\(''\)/);
  assert.match(src, /async function resolveWorkspace/);
});

test('CE Fix 9: VAT inference is one rule across surfaces (unlabeled = incl. VAT)', () => {
  const base = {
    id: 'x',
    service: 'Service',
    price_dkk: 895,
    estimate_min_dkk: 800,
    estimate_max_dkk: 1000,
    estimate_model: 'fixed' as const,
  };
  const vat = (unit: string, extra: Record<string, unknown> = {}) =>
    calculateEstimate([{ ...base, unit, ...extra }], 'x', 1).vatIncluded;
  assert.equal(vat('time'), true);
  assert.equal(vat('time (ekskl. moms)'), false);
  assert.equal(vat('time (inkl. moms)'), true);
  assert.equal(vat('time', { vat_included: false }), false);
});

test('CE Fix 9b: the Python estimator infers VAT identically', () => {
  const script = [
    "import sys; sys.path.insert(0, '../agent-worker')",
    'from agents.estimation import _infer_vat_included as f',
    "print(f({'unit': 'time'}), f({'unit': 'time (ekskl. moms)'}), f({'unit': 'time (inkl. moms)'}))",
  ].join('; ');
  const run = spawnSync('python3', ['-c', script], { cwd: process.cwd(), encoding: 'utf8' });
  assert.equal(run.stdout.trim(), 'True False True', run.stderr);
});

test('CE Fix 10: the memory summary keeps the newest facts and dedupes repeats', () => {
  const src = read('src/lib/db/chat.ts');
  assert.doesNotMatch(src, /shared_memory_summary = left\(/);
  assert.match(src, /\bright\(/);
  assert.match(src, /position\(\$\{clean\}::text in coalesce\(shared_memory_summary, ''\)\) > 0/);

  const trusted = read('src/lib/db/trusted-records.ts');
  // Append paths keep the newest text. `left` remains only where it is correct:
  // the showcase full replacement (3047) and the archived stub whose
  // "[Merged into ...]" marker sits at the front (3421).
  assert.equal((trusted.match(/shared_memory_summary = right\(/g) ?? []).length, 4);
  assert.equal((trusted.match(/shared_memory_summary = left\(/g) ?? []).length, 2);
});

test('CE Fix 7: saving the price list preserves catalog metadata', () => {
  const form = read('src/app/(client)/portal/settings/PricingForm.tsx');
  assert.match(form, /name=\{`id_\$\{index\}`\}/);
  assert.match(form, /name=\{`estimate_model_\$\{index\}`\}/);
  assert.match(form, /name=\{`estimate_min_dkk_\$\{index\}`\}/);
  assert.match(form, /name=\{`estimate_max_dkk_\$\{index\}`\}/);
  assert.match(form, /name=\{`vat_included_\$\{index\}`\}/);
  const actions = read('src/app/(client)/portal/settings/actions.ts');
  assert.match(actions, /vat_included_\$\{i\}/);
});
