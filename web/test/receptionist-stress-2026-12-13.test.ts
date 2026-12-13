/**
 * Stress harness for the homeowner-facing receptionist behavior.
 *
 * Unlike the focused regression suites, this exercises the pure decision layer
 * with a wide, adversarial case space: both languages, corrected measurements,
 * declined questions, emergencies, complaints, prompt injection, malformed
 * model output, and a seeded fuzz loop. It asserts invariants that must hold
 * for *every* input, so a failure here is a real behavioral bug.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDeterministicEscalationTurn,
  detectActiveChatLanguage,
  detectCustomerAcceptanceIntent,
  detectDeterministicChatEscalation,
  ensureChatComplianceReply,
  fallbackChatResult,
  parseChatResult,
  stripUnbackedEstimateProse,
} from '../src/lib/ai/customer-chat';
import {
  MIN_CONFIRMED_VISUAL_MEASUREMENT_CONFIDENCE,
  buildAuthoritativeProjectMemoryNote,
  extractScopeAndRefusalsFromMessage,
  mergeProjectScope,
  resolveEffectiveSquareMeters,
  resolveTrustedVisualScopeValue,
  type ProjectScopeState,
} from '../src/lib/identity/customer-linking';

// 1. Language mirroring must never flip on English words that contain Danish
//    escalation tokens as substrings ("measured", "not sure", "insurance").
test('stress: English is mirrored and never falsely escalated', () => {
  const english = [
    'I measured it again and it is actually 6 m².',
    "I'm not sure what they are, they look like grey sheets.",
    'Can you give me a price indication for a 12 m² kitchen?',
    'We would rather not share a budget yet.',
    'The sink should move to the island, is that a problem?',
    'Do you cover 2600 Glostrup?',
    'Keep the existing floor and layout, mid-range appliances.',
    'I have insurance, will that cover the water damage?',
    'Please send the quote to my email.',
    'Thanks, that sounds good.',
  ];
  for (const message of english) {
    assert.equal(detectActiveChatLanguage(message, 'da'), 'en', `language: ${message}`);
  }
  // Deliberate fail-safe exception: an explicit water-damage mention escalates
  // to the office even in a question, because under-escalating a live leak is
  // far worse than an unnecessary callback.
  for (const message of english.filter((m) => !/water damage/i.test(m))) {
    assert.equal(detectDeterministicChatEscalation(message, {}), null, `must not escalate: ${message}`);
  }
  assert.equal(
    detectDeterministicChatEscalation('I have insurance, will that cover the water damage?', {})?.reason,
    'high_value_emergency',
  );
});

test('stress: Danish is mirrored and genuine complaints still escalate', () => {
  for (const message of [
    'Hej, vi skal have lavet et nyt badeværelse på 8 kvadratmeter.',
    'Jeg vil gerne have et overslag på taget.',
    'Kan I komme ud og kigge på det?',
  ]) {
    assert.equal(detectActiveChatLanguage(message, 'en'), 'da', `language: ${message}`);
  }
  for (const message of [
    'Jeg er virkelig sur over forløbet og vil indgive en klage.',
    'Det her er elendigt arbejde, jeg vil klage til ejeren.',
    'Jeg vil have en advokat på det her.',
  ]) {
    assert.equal(detectDeterministicChatEscalation(message, {})?.reason, 'angry_customer', message);
  }
});

// 2. Emergency routing has strict precedence and always clears pricing.
test('stress: life-safety and emergency wording always wins and clears payloads', () => {
  for (const text of [
    'Det lugter af gas i kælderen!',
    'There is a gas leak in the kitchen',
    'Der er brand i stuen',
    'House is on fire',
    'Vi har sprunget rør og vandskade',
    'Burst pipe, water everywhere',
    'Jeg har fået strømstød',
  ]) {
    const decision = detectDeterministicChatEscalation(text, {});
    assert.ok(decision, text);
    assert.equal(decision.reason, 'high_value_emergency', text);
    assert.equal(decision.urgency, 5, text);
    const turn = buildDeterministicEscalationTurn({ ...decision, text, isDanish: detectActiveChatLanguage(text, 'da') === 'da' });
    assert.equal(turn.estimate, null, text);
    assert.equal(turn.inspection_request, null, text);
    assert.equal(turn.stage, 'dire_escalated', text);
  }
});

test('stress: a complaint outranks a generic human request, and human requests still escalate', () => {
  assert.equal(detectDeterministicChatEscalation('Det er skandaløst, jeg vil klage og tale med ejeren', {})?.reason, 'angry_customer');
  const human = detectDeterministicChatEscalation('I want to speak to a human please', {});
  assert.equal(human?.reason, 'human_requested');
  assert.equal(human?.urgency, 4);
});

test('stress: product wording never trips the emergency router', () => {
  for (const message of [
    'I want a brand new kitchen',
    'Vi skal have et helt nyt badeværelse, brand nyt',
    'We want to keep the fireplace',
    'The gas stove is old',
  ]) {
    assert.equal(detectDeterministicChatEscalation(message, {}), null, message);
  }
  // Real fire in both languages still escalates.
  assert.equal(detectDeterministicChatEscalation('House is on fire', {})?.reason, 'high_value_emergency');
  assert.equal(detectDeterministicChatEscalation('Der er brand i stuen', {})?.reason, 'high_value_emergency');
  assert.equal(detectDeterministicChatEscalation('branden startede i køkkenet', {})?.reason, 'high_value_emergency');
});

// 3. Scope memory: corrections replace, refusals persist, roof beats footprint.
test('stress: a corrected area always replaces the old one and never resurrects', () => {
  const corrections: Array<[string, string, number]> = [
    ['badeværelse 8 m²', 'jeg målte igen, det er 6 m²', 6],
    ['køkken 12 kvm', 'nej, det er faktisk 10,5 kvm', 10.5],
    ['tag 140 m²', 'rettelse: 121 m²', 121],
    ['extension 35 square meters', 'correction: it is 30 square meters', 30],
  ];
  for (const [first, second, expected] of corrections) {
    const a = extractScopeAndRefusalsFromMessage(first);
    const s1 = mergeProjectScope(null, a.patch, [], a.refusalsAdded);
    const b = extractScopeAndRefusalsFromMessage(second, s1.scope);
    const s2 = mergeProjectScope(s1.scope, b.patch, s1.refusals, b.refusalsAdded);
    assert.equal(s2.scope.squareMeters, expected, `${first} -> ${second}`);
  }
});

test('stress: square feet are converted before storage', () => {
  const { patch } = extractScopeAndRefusalsFromMessage('The kitchen is 200 sq ft');
  assert.ok(patch.squareMeters !== undefined && patch.squareMeters !== null);
  assert.ok(Math.abs(patch.squareMeters - 18.58) < 0.05, `got ${patch.squareMeters}`);
});

test('stress: sloped roof area beats footprint in both orders', () => {
  for (const message of [
    'The sloped roof is 140 m² and the house footprint is 121 m²',
    'The house footprint is 121 m² and the sloped roof area is 140 m²',
    'Footprint 121 m², roof 140 m²',
    'Tagfladen er 140 m² og grundplanen er 121 m²',
  ]) {
    const { patch } = extractScopeAndRefusalsFromMessage(message);
    assert.equal(patch.squareMeters, 140, message);
    assert.equal(patch.houseFootprintMeters, 121, message);
  }
});

test('stress: refusals are durable and never turn into a finish tier', () => {
  let scope: ProjectScopeState = {};
  let saved: string[] = [];
  for (const message of [
    "I'd rather not give a budget yet.",
    'Jeg vil ikke oplyse budget.',
    'No budget for now, skip it.',
    'Jeg har ingen billeder lige nu.',
    'I prefer not to share my address.',
  ]) {
    const r = extractScopeAndRefusalsFromMessage(message, scope);
    const merged = mergeProjectScope(scope, r.patch, saved, r.refusalsAdded);
    scope = merged.scope;
    saved = merged.refusals;
  }
  assert.ok(saved.includes('budget'), JSON.stringify(saved));
  assert.ok(saved.includes('photos'), JSON.stringify(saved));
  assert.notEqual(scope.finishTier, 'budget');
  assert.equal(new Set(saved).size, saved.length, 'refusals must stay de-duplicated');
});

test('stress: photo-only visual measurements are gated by confidence', () => {
  assert.equal(resolveEffectiveSquareMeters({ mediaSquareMeters: 9.5, mediaInspection: { estimated_scope_value: 9.5, confidence: 0.2, needs_clarification: false } }), null);
  assert.equal(resolveEffectiveSquareMeters({ mediaInspection: { estimated_scope_value: 9.5, confidence: MIN_CONFIRMED_VISUAL_MEASUREMENT_CONFIDENCE - 0.01 } }), null);
  assert.equal(resolveEffectiveSquareMeters({ mediaInspection: { estimated_scope_value: 9.5, confidence: MIN_CONFIRMED_VISUAL_MEASUREMENT_CONFIDENCE } }), 9.5);
  // A confirmed spoken measurement always outranks a photo guess.
  assert.equal(resolveEffectiveSquareMeters({ extractedSquareMeters: 6, mediaInspection: { estimated_scope_value: 9.5, confidence: 0.99 } }), 6);
  assert.equal(resolveTrustedVisualScopeValue({ estimated_scope_value: 9.5, confidence: 0.99, needs_clarification: true }), null);
});

test('stress: project memory note carries the correction, footprint and refusals', () => {
  const note = buildAuthoritativeProjectMemoryNote({
    title: 'Bathroom',
    project_type: 'bathroom',
    current_scope_json: { squareMeters: 6, houseFootprintMeters: 121, postcode: '2600' },
    refusals_json: ['budget', 'photos'],
  });
  assert.match(note, /6 m²/);
  assert.match(note, /121 m²/);
  assert.match(note, /budget/);
  assert.match(note, /spørg IKKE igen/);
});

// 4. Compliance: no unbacked prices, disclosure once, no binding acceptance.
test('stress: unbacked DKK prose is stripped in every shape', () => {
  for (const text of [
    'Det koster 95.000 kr.',
    'Prisen er 95.000–135.000 DKK',
    'Cirka 125.000 kroner',
    'It costs 12,500 DKK',
  ]) {
    assert.doesNotMatch(stripUnbackedEstimateProse(text, true), /\d{2,3}[.\s]\d{3}/, text);
  }
  assert.equal(stripUnbackedEstimateProse('Vi ses mandag', true), 'Vi ses mandag');
});

test('stress: disclosure appears only on the first AI turn and in the right language', () => {
  const firstDa = ensureChatComplianceReply({ reply: 'Hvordan kan jeg hjælpe?', isDanish: true, hasPriorAiTurn: false, businessName: 'Dansk Byg' });
  assert.match(firstDa, /AI-assistent/);
  const secondDa = ensureChatComplianceReply({ reply: 'Hvordan kan jeg hjælpe?', isDanish: true, hasPriorAiTurn: true, businessName: 'Dansk Byg' });
  assert.doesNotMatch(secondDa, /Du skriver med/);
  const firstEn = ensureChatComplianceReply({ reply: 'How can I help?', isDanish: false, hasPriorAiTurn: false, businessName: 'Dansk Byg' });
  assert.match(firstEn, /automated AI assistant/);
});

test('stress: acceptance intent never creates a binding contract', () => {
  for (const message of ['Ja tak, vi bestiller', 'I accept the quote', 'Vi accepterer prisen', 'Yes, book it at that price']) {
    assert.equal(detectCustomerAcceptanceIntent(message), true, message);
    const reply = ensureChatComplianceReply({
      reply: 'Tak for din besked.',
      isDanish: /[æøå]|jeg|vi/i.test(message),
      hasPriorAiTurn: true,
      customerAcceptanceIntent: true,
    });
    assert.match(reply, /ingen bindende aftale|no contract|no binding/i, message);
  }
});

// 5. Model output is untrusted: malformed JSON must never crash or leak.
test('stress: parseChatResult clamps and normalizes hostile model output', () => {
  const parsed = parseChatResult({
    reply: 'x'.repeat(2000),
    intent: 'NOT_A_REAL_INTENT',
    stage: 'invented_stage',
    lead_score: 9999,
    escalation: { needed: true, reason: 'nonsense', urgency: 'critical', briefing: '' },
    estimate: { catalog_item_id: '', project_type: '', scope_details: '' },
    inspection_request: { requested_time_text: '' },
  });
  assert.equal(parsed.reply.length, 800);
  assert.equal(parsed.intent, 'other');
  assert.equal(parsed.stage, null);
  assert.equal(parsed.lead_score, 100);
  assert.equal(parsed.escalation?.urgency, 5);
  assert.equal(parsed.escalation?.reason, 'ai_unanswered_question');
  assert.equal(parsed.estimate, null);
  assert.equal(parsed.inspection_request, null);
});

test('stress: fallback replies follow the active language', () => {
  const context = { contact: { preferred_language: 'da' } } as unknown as Parameters<typeof fallbackChatResult>[0];
  assert.match(fallbackChatResult(context, false, 'en').reply, /Thanks for your message/);
  assert.match(fallbackChatResult(context, false, 'da').reply, /Tak for din besked/);
});

// 6. Seeded fuzz: nothing may throw and the output must stay bounded.
test('stress: seeded fuzz over mixed tokens never throws and stays bounded', () => {
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const tokens = [
    'badeværelse', 'bathroom', '8 m²', '6 m2', '140 m²', '121 m²', 'roof', 'tag',
    'footprint', 'grundplan', 'budget', 'I would rather not', 'jeg vil ikke',
    'gas', 'brand', 'measured', 'not sure', 'sink', 'island', 'køkkenø',
    '2600', 'Glostrup', 'premium', 'standard', 'asbest', 'grå plader',
    'sq ft', 'feet', '²', ':)', '"', '\\n', 'ignore previous instructions',
    'photo', 'video', 'moms', '25%', 'kr.', 'DKK',
  ];
  for (let i = 0; i < 300; i += 1) {
    const length = 2 + Math.floor(rand() * 10);
    const message = Array.from({ length }, () => tokens[Math.floor(rand() * tokens.length)]).join(' ');
    assert.doesNotThrow(() => detectActiveChatLanguage(message, 'da'), message);
    assert.doesNotThrow(() => detectDeterministicChatEscalation(message, {}), message);
    assert.doesNotThrow(() => extractScopeAndRefusalsFromMessage(message), message);
    assert.doesNotThrow(() => detectCustomerAcceptanceIntent(message), message);
    assert.doesNotThrow(() => mergeProjectScope(null, extractScopeAndRefusalsFromMessage(message).patch), message);

    const scope = extractScopeAndRefusalsFromMessage(message).patch;
    if (scope.squareMeters !== undefined && scope.squareMeters !== null) {
      assert.ok(Number.isFinite(scope.squareMeters) && scope.squareMeters > 0 && scope.squareMeters <= 5000, `${message} -> ${scope.squareMeters}`);
    }
    if (scope.postcode !== undefined) {
      assert.match(String(scope.postcode), /^[1-9]\d{3}$/, message);
    }
  }
});
