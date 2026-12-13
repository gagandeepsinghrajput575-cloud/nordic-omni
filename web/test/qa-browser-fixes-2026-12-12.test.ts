import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  buildDeterministicEscalationTurn,
  detectActiveChatLanguage,
  detectDeterministicChatEscalation,
  ensureChatComplianceReply,
  fallbackChatResult,
} from '../src/lib/ai/customer-chat';
import {
  extractScopeAndRefusalsFromMessage,
  mergeProjectScope,
  MIN_CONFIRMED_VISUAL_MEASUREMENT_CONFIDENCE,
  resolveEffectiveSquareMeters,
  resolveTrustedVisualScopeValue,
} from '../src/lib/identity/customer-linking';
import type { ChatContactContext } from '../src/lib/db/chat';

function makeContext(defaultLanguage = 'da'): ChatContactContext {
  return {
    tenant: {
      id: 'tenant-qa-1',
      slug: 'dansk-byg',
      name: 'Dansk Byg ApS',
      default_language: defaultLanguage,
      owner_name: 'Mads',
      owner_phone: '+4520123456',
      status: 'active',
      reception_mode: 'ai_first',
      business_hours: {},
      active_broadcast_message: '',
      pricing_catalog: [],
    },
    agent: {
      customer_system_prompt: '',
      escalation_policy: {},
    },
    contact: {
      id: 'contact-qa-1',
      full_name: 'Homeowner QA',
      phone_number: null,
      email: null,
      preferred_language: defaultLanguage,
      pipeline_stage: 'new_lead',
      lead_score: 20,
      shared_memory_summary: '',
      ai_auto_reply_enabled: true,
    },
    knowledge: '',
  } as unknown as ChatContactContext;
}

test('QA Fix 1: standalone Danish "sur" does not falsely escalate English measured/sure phrases', () => {
  assert.equal(
    detectDeterministicChatEscalation('I measured it again and it is actually 6 m².', {}),
    null,
  );
  assert.equal(
    detectDeterministicChatEscalation("I'm not sure what they are, they look like grey sheets.", {}),
    null,
  );
  const complaint = detectDeterministicChatEscalation(
    'Jeg er virkelig sur over forløbet og vil indgive en klage.',
    {},
  );
  assert.equal(complaint?.reason, 'angry_customer');

  const emergencyEn = detectDeterministicChatEscalation(
    'There is a burst pipe and water damage in the basement!',
    {},
  );
  assert.equal(emergencyEn?.reason, 'high_value_emergency');

  const emergencyDa = detectDeterministicChatEscalation('Det lugter af gas i bryggerset!', {});
  assert.equal(emergencyDa?.reason, 'high_value_emergency');
});

test('QA Fix 3: English chat stays in English for disclosure, escalations, and timeout fallbacks', () => {
  assert.equal(
    detectActiveChatLanguage('Hi, I need a bathroom renovation in Glostrup 2600.', 'da'),
    'en',
  );
  assert.equal(
    detectActiveChatLanguage('Hej, jeg skal have renoveret badeværelse i Glostrup 2600.', 'en'),
    'da',
  );

  const ctx = makeContext('da');
  const enFallback = fallbackChatResult(ctx, false, 'en');
  assert.match(enFallback.reply, /automated AI assistant/i);
  assert.match(enFallback.reply, /Thanks for your message/i);
  assert.doesNotMatch(enFallback.reply, /Tak for din besked/i);

  const daFallback = fallbackChatResult(ctx, false, 'da');
  assert.match(daFallback.reply, /automatisk AI-assistent/i);
  assert.match(daFallback.reply, /Tak for din besked/i);

  const enEscalation = buildDeterministicEscalationTurn({
    reason: 'angry_customer',
    urgency: 4,
    briefing: 'Test',
    text: 'I want to complain',
    isDanish: false,
  });
  assert.match(enEscalation.reply, /logged your message for the office/i);

  const enCompliance = ensureChatComplianceReply({
    reply: 'Happy to help with your bathroom.',
    isDanish: false,
    hasPriorAiTurn: false,
    businessName: 'Dansk Byg ApS',
  });
  assert.match(enCompliance, /You are chatting with an automated AI assistant/i);
});

test('QA Fix 4A: Bathroom scope correction 8 -> 6 m², postcode 2600, budget refusal, and standard tiles', () => {
  const first = extractScopeAndRefusalsFromMessage(
    'Hi, we want to renovate our 8 m² bathroom in Glostrup 2600. Keep fittings in place.',
  );
  assert.equal(first.patch.squareMeters, 8);
  assert.equal(first.patch.postcode, '2600');

  const correction = extractScopeAndRefusalsFromMessage(
    "I measured it again, it's 6 m². Standard tiles, and I'd rather not give a budget yet.",
  );
  assert.equal(correction.patch.squareMeters, 6);
  assert.equal(correction.patch.finishTier, 'standard');
  assert.ok(correction.refusalsAdded.includes('budget'));

  const { scope: merged, refusals } = mergeProjectScope(first.patch, correction.patch, first.refusalsAdded, correction.refusalsAdded);
  assert.equal(merged.squareMeters, 6);
  assert.equal(merged.postcode, '2600');
  assert.equal(merged.finishTier, 'standard');
  assert.ok(refusals.includes('budget'));
});

test('QA Fix 4B: Kitchen sink move to island triggers scopeReviewRequired', () => {
  const baseline = extractScopeAndRefusalsFromMessage(
    'Kitchen renovation in Rødovre 2610, 12 m², keep floor and layout, mid-range appliances.',
  );
  assert.equal(baseline.patch.squareMeters, 12);
  assert.equal(baseline.patch.postcode, '2610');
  assert.notEqual(baseline.patch.scopeReviewRequired, true);

  const change = extractScopeAndRefusalsFromMessage(
    'Actually, could we move the sink to an island instead?',
  );
  assert.equal(change.patch.scopeReviewRequired, true);
});

test('Kitchen area supplied in square feet is saved in square metres', () => {
  const result = extractScopeAndRefusalsFromMessage('Our kitchen is 190 sq ft.');
  assert.equal(result.patch.squareMeters, 17.65);
});

test('QA Fix 4C: Roof sloped area 140 m² beats 121 m² house footprint in both orders and follow-ups', () => {
  const orderA = extractScopeAndRefusalsFromMessage(
    'Roof replacement in Albertslund 2620: 140 m² sloped roof on a 121 m² house footprint, concrete tile, reuse gutters.',
  );
  assert.equal(orderA.patch.squareMeters, 140);
  assert.equal(orderA.patch.houseFootprintMeters, 121);
  assert.equal(orderA.patch.postcode, '2620');

  const orderB = extractScopeAndRefusalsFromMessage(
    'House footprint is 121 m² and the sloped roof area is 140 m².',
  );
  assert.equal(orderB.patch.squareMeters, 140);
  assert.equal(orderB.patch.houseFootprintMeters, 121);

  const footprintOnlyFollowup = extractScopeAndRefusalsFromMessage(
    'Just to confirm, the house footprint is 121 m², and there are some unknown grey sheets under the eaves.',
  );
  assert.equal(footprintOnlyFollowup.patch.materialInspectionRequired, true);
  const { scope: merged } = mergeProjectScope(orderA.patch, footprintOnlyFollowup.patch);
  assert.equal(merged.squareMeters, 140);
  assert.equal(merged.houseFootprintMeters, 121);
  assert.equal(merged.materialInspectionRequired, true);
});

test('QA Fix 4D: Low-confidence or needs_clarification visual measurements are never treated as confirmed', () => {
  assert.equal(MIN_CONFIRMED_VISUAL_MEASUREMENT_CONFIDENCE, 0.75);

  assert.equal(
    resolveTrustedVisualScopeValue({
      estimated_scope_value: 9.5,
      confidence: 0.42,
      needs_clarification: false,
    }),
    null,
  );
  assert.equal(
    resolveTrustedVisualScopeValue({
      estimated_scope_value: 9.5,
      confidence: 0.88,
      needs_clarification: true,
    }),
    null,
  );
  assert.equal(
    resolveTrustedVisualScopeValue({
      estimated_scope_value: 9.5,
      confidence: 0.88,
      needs_clarification: false,
    }),
    9.5,
  );

  // Confirmed homeowner area always overrides visual estimate
  assert.equal(
    resolveEffectiveSquareMeters({
      activeProjectSquareMeters: 6,
      mediaSquareMeters: 9.5,
      mediaInspection: { estimated_scope_value: 9.5, confidence: 0.9, needs_clarification: false },
    }),
    6,
  );

  // Low-confidence photo-only never resolves to a confirmed m²
  assert.equal(
    resolveEffectiveSquareMeters({
      mediaSquareMeters: 9.5,
      mediaInspection: { estimated_scope_value: 9.5, confidence: 0.4, needs_clarification: false },
    }),
    null,
  );
});

test('QA Fix 2 & 5 source contracts: inspection upsert fallback, TesterLeadHistory resilience, and new-tab upload handoff', () => {
  const root = path.resolve(__dirname, '..');
  const trustedRecords = fs.readFileSync(path.join(root, 'src/lib/db/trusted-records.ts'), 'utf8');
  assert.match(trustedRecords, /pg_advisory_xact_lock/);
  const inspectionWriter = trustedRecords.slice(trustedRecords.indexOf('export async function requestChatInspection'));
  assert.match(inspectionWriter, /\.savepoint\(async \(sp\) =>[\s\S]*?on conflict \(tenant_id, contact_id, project_id\)/i);
  assert.match(trustedRecords, /on conflict \(tenant_id, contact_id\) where status = 'requested'/i);

  const historyUi = fs.readFileSync(path.join(root, 'src/components/showcase/TesterLeadHistory.tsx'), 'utf8');
  assert.match(historyUi, /failed && leads === null/);
  assert.match(historyUi, /failed && leads !== null/);

  const embedUi = fs.readFileSync(path.join(root, 'src/app/embed/[slug]/EmbedChatClient.tsx'), 'utf8');
  assert.match(embedUi, /estimate-context-handoff:/);

  const uploadUi = fs.readFileSync(path.join(root, 'src/app/media/upload/page.tsx'), 'utf8');
  assert.match(uploadUi, /estimate-context-handoff:/);
});
