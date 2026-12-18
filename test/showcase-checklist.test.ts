import assert from 'node:assert/strict';
import test from 'node:test';
import {
  HARD_FLOOR_PRICE_DKK,
  STANDARD_PRICE_DKK,
  advanceOwnerAssistant,
  buildPlaygroundPresets,
  buildShowcasePromptChips,
  createInitialDossier,
  enforcePricingFloor,
  matchInterruptFaq,
} from '../web/src/lib/showcase/owner-assistant-engine';

test('buildShowcasePromptChips uses real tenant services without hardcoded roof/bathroom leaks', () => {
  const chipsEn = buildShowcasePromptChips(['Custom Kitchens', 'Timber Extensions'], 'en');
  assert.equal(chipsEn.length, 3);
  assert.equal(chipsEn[0][0], 'Custom Kitchens');
  assert.equal(chipsEn[1][0], 'Timber Extensions');
  assert.equal(chipsEn[2][0], 'Opening hours?');
  assert.ok(!JSON.stringify(chipsEn).toLowerCase().includes('roof'));

  const fallbackDa = buildShowcasePromptChips([], 'da');
  assert.equal(fallbackDa.length, 3);
  assert.ok(!JSON.stringify(fallbackDa).toLowerCase().includes('tagrensning'));
});

test('buildPlaygroundPresets uses first configured service when present', () => {
  const presets = buildPlaygroundPresets('Hi!', ['Wood Flooring'], 'en');
  assert.equal(presets[0], 'Hi!');
  assert.ok(presets[1].toLowerCase().includes('wood flooring'));
});

test('Owner Assistant 6-turn logistic ladder progresses cleanly and enforces the DKK floor', () => {
  let dossier = createInitialDossier();
  let turn: Parameters<typeof advanceOwnerAssistant>[0] = 'opener';

  const r1 = advanceOwnerAssistant(turn, 'Map my setup (5 quick Qs)', 'Aarhus Tømrer ApS', dossier);
  assert.equal(r1.nextTurn, 'daytime_toggle');
  turn = r1.nextTurn;
  dossier = r1.dossier;

  const r2 = advanceOwnerAssistant(turn, 'Just me — flip ON when busy', 'Aarhus Tømrer ApS', dossier);
  assert.equal(r2.nextTurn, 'after_hours');
  assert.equal(r2.dossier.daytimeHandling, 'Just me — flip ON when busy');
  turn = r2.nextTurn;
  dossier = r2.dossier;

  // Interrupt mid-ladder with a +45 forwarding question — must answer and stay on after_hours
  const interrupt = advanceOwnerAssistant(turn, 'Do I lose my +45 number?', 'Aarhus Tømrer ApS', dossier);
  assert.equal(interrupt.nextTurn, 'after_hours');
  assert.equal(interrupt.faqAnswered, 'plus45_call_forwarding');
  assert.ok(interrupt.dossier.objectionsRaised.includes('plus45_call_forwarding'));
  dossier = interrupt.dossier;

  const r3 = advanceOwnerAssistant(turn, 'Voicemail after 16:00', 'Aarhus Tømrer ApS', dossier);
  assert.equal(r3.nextTurn, 'visit_filter');
  const r4 = advanceOwnerAssistant(r3.nextTurn, 'Too small / low budget', 'Aarhus Tømrer ApS', r3.dossier);
  assert.equal(r4.nextTurn, 'quote_volume');
  // Normal answer containing "photo" must advance to job_value_reviews (NOT trigger FAQ hijack)
  const r5 = advanceOwnerAssistant(r4.nextTurn, '5–8 hrs/wk · photo of notes', 'Aarhus Tømrer ApS', r4.dossier);
  assert.equal(r5.nextTurn, 'job_value_reviews');
  assert.equal(r5.faqAnswered, undefined);

  const r6 = advanceOwnerAssistant(r5.nextTurn, '35k–80k DKK · rarely ask', 'Aarhus Tømrer ApS', r5.dossier);
  assert.equal(r6.nextTurn, 'pricing_offer');
  assert.equal(r6.dossier.proposedPriceDkk, STANDARD_PRICE_DKK);

  // First budget pushback should NOT drop immediately to 7500
  const push1 = advanceOwnerAssistant(r6.nextTurn, 'Budget feels a bit tight', 'Aarhus Tømrer ApS', r6.dossier);
  assert.equal(push1.nextTurn, 'pricing_offer');
  assert.equal(push1.dossier.proposedPriceDkk, STANDARD_PRICE_DKK);
  assert.equal(push1.dossier.negotiationAttempts, 1);

  // Second budget pushback offers 7500 DKK starter floor
  const push2 = advanceOwnerAssistant(push1.nextTurn, 'Monthly budget feels tight', 'Aarhus Tømrer ApS', push1.dossier);
  assert.equal(push2.nextTurn, 'pricing_offer');
  assert.equal(push2.dossier.proposedPriceDkk, HARD_FLOOR_PRICE_DKK);
  assert.equal(push2.dossier.negotiated, true);

  // Pushing below the hard floor must refuse to drop below HARD_FLOOR_PRICE_DKK
  const lowball = advanceOwnerAssistant(push2.nextTurn, 'Can you do 1000 DKK?', 'Aarhus Tømrer ApS', push2.dossier);
  assert.equal(lowball.dossier.proposedPriceDkk, HARD_FLOOR_PRICE_DKK);
  assert.throws(() => enforcePricingFloor(HARD_FLOOR_PRICE_DKK - 1));
  assert.equal(enforcePricingFloor(HARD_FLOOR_PRICE_DKK), HARD_FLOOR_PRICE_DKK);

  // Accepting the hard floor must advance cleanly to contact_capture (NOT re-trigger negotiation)
  const accept = advanceOwnerAssistant(lowball.nextTurn, `Yes — submit ${HARD_FLOOR_PRICE_DKK} DKK/mo to Gagan`, 'Aarhus Tømrer ApS', lowball.dossier);
  assert.equal(accept.nextTurn, 'contact_capture');
  assert.equal(accept.readyToSubmit, true);
});

test('Unparseable hours or job value never invents fabricated fallback numbers', () => {
  const dossier = createInitialDossier();
  const rQuote = advanceOwnerAssistant('quote_volume', 'Not sure, varies a lot', 'Test ApS', dossier);
  assert.equal(rQuote.nextTurn, 'job_value_reviews');
  assert.equal(rQuote.dossier.adminHoursPerWeek, null);

  const rJob = advanceOwnerAssistant('job_value_reviews', 'Depends on the job', 'Test ApS', rQuote.dossier);
  assert.equal(rJob.nextTurn, 'pricing_offer');
  assert.equal(rJob.dossier.typicalJobValue, null);
  assert.ok(!rJob.text.includes('4–6 hrs/wk'));
  assert.ok(!rJob.text.includes('35k–80k DKK'));
});

test('matchInterruptFaq covers GBP management, GDPR, AI toggle, and Skydo billing', () => {
  assert.equal(matchInterruptFaq('Do you manage our Google Business Profile?', 'Test ApS')?.topic, 'gbp_management');
  assert.equal(matchInterruptFaq('Is this GDPR compliant?', 'Test ApS')?.topic, 'gdpr_compliance');
  assert.equal(matchInterruptFaq('Can I toggle the AI off?', 'Test ApS')?.topic, 'ai_toggle_off');
  assert.equal(matchInterruptFaq('How does Skydo invoice payment work?', 'Test ApS')?.topic, 'billing_skydo');
});

test('pricing responses do not turn a rejection or call request into acceptance', () => {
  const dossier = createInitialDossier();
  for (const input of ['No thanks', 'Not now', 'I need a call first', 'Perhaps later']) {
    const result = advanceOwnerAssistant('pricing_offer', input, 'Test ApS', dossier);
    assert.equal(result.nextTurn, 'pricing_offer', input);
    assert.notEqual(result.readyToSubmit, true);
  }
  const call = advanceOwnerAssistant('pricing_offer', 'Request a call', 'Test ApS', dossier);
  assert.equal(call.nextTurn, 'contact_capture');
  assert.equal(call.dossier.requestCall, true);
  assert.match(call.text, /does not commit/i);
});
