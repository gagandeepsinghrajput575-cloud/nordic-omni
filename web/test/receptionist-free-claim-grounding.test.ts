import test from 'node:test';
import assert from 'node:assert/strict';
import { correctFreeClaimReply, ensureChatComplianceReply } from '../src/lib/ai/customer-chat';
import { parseRateCard } from '../src/lib/pricing/rate-card';

const FREE_VISIT_REPLY =
  'En besigtigelse er gratis og uforpligtende, så selve udkørslen koster ingenting i Storkøbenhavn og Nordsjælland.';

test('a positive call-out fee replaces a free-visit claim with the real fee', () => {
  const card = parseRateCard([
    { id: 'callout', service: 'Fremkørsel', price_dkk: 495, unit: 'pr. besøg inkl. moms', vat_included: true },
  ]);
  assert.equal(card.calloutFeeDkk, 495);

  const corrected = correctFreeClaimReply(FREE_VISIT_REPLY, true, card);
  assert.doesNotMatch(corrected, /\ber gratis\b|koster ingenting/i);
  assert.match(corrected, /495 kr\. inkl\. moms/);

  // The same correction survives the full compliance guard: its catalog-backed
  // fee must not be re-stripped as unbacked prose.
  const guarded = ensureChatComplianceReply({
    reply: FREE_VISIT_REPLY,
    isDanish: true,
    hasPriorAiTurn: true,
    rateCard: card,
  });
  assert.doesNotMatch(guarded, /\ber gratis\b|koster ingenting/i);
  assert.match(guarded, /495/);
});

test('without a call-out price the free claim becomes "price not known"', () => {
  const card = parseRateCard([
    { service: 'Badeværelse', estimate_min_dkk: 95_000, estimate_max_dkk: 165_000, unit: 'typisk' },
  ]);
  assert.equal(card.calloutFeeDkk, null);

  const corrected = correctFreeClaimReply(FREE_VISIT_REPLY, true, card);
  assert.doesNotMatch(corrected, /\ber gratis\b|koster ingenting/i);
  assert.match(corrected, /kender ikke prisen|ikke kendt/i);
  assert.match(corrected, /bekræfte/i);
});

test('an explicitly free inspection (call-out 0) stays allowed', () => {
  const card = parseRateCard([
    { id: 'callout', service: 'Fremkørsel', price_dkk: 0, unit: 'pr. besøg' },
  ]);
  assert.equal(card.calloutFeeDkk, 0);

  assert.equal(correctFreeClaimReply(FREE_VISIT_REPLY, true, card), FREE_VISIT_REPLY);
});

test('a priced inspection is not called free even with a 0 call-out', () => {
  const card = parseRateCard([
    { id: 'callout', service: 'Fremkørsel', price_dkk: 0, unit: 'pr. besøg' },
    { id: 'visit', service: 'Besigtigelse', price_dkk: 350, unit: 'pr. gang inkl. moms', vat_included: true },
  ]);
  assert.equal(card.calloutFeeDkk, 0);

  const corrected = correctFreeClaimReply(FREE_VISIT_REPLY, true, card);
  assert.doesNotMatch(corrected, /\ber gratis\b|koster ingenting/i);
  assert.match(corrected, /350 kr\./);
});

test('a free claim outside the visit context is left alone', () => {
  const card = parseRateCard([
    { id: 'callout', service: 'Fremkørsel', price_dkk: 495, unit: 'pr. besøg inkl. moms' },
  ]);
  const advice = 'Gratis rådgivning over telefonen - ring endelig.';
  assert.equal(correctFreeClaimReply(advice, true, card), advice);
});
