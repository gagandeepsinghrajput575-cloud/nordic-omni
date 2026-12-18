import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChatPrompt } from '../src/lib/ai/customer-chat';
import type { ChatContactContext } from '../src/lib/db/chat';

process.env.SESSION_SECRET ||= '024e8d23c9bd203300bcb3ae2e4e075507305f2b1b63f2cc7d776650ee76a7fe';

function makeContext(ownerName = 'Morten Bondo'): ChatContactContext {
  return {
    contact: {
      id: '22222222-2222-4222-8222-222222222222',
      tenant_id: '11111111-1111-4111-8111-111111111111',
      full_name: 'Henrik Nielsen',
      phone_number: '+4520304050',
      email: 'henrik@example.dk',
      preferred_language: 'da',
      pipeline_stage: 'contacted',
      lead_score: 60,
      estimated_value_dkk: 0,
      ai_auto_reply_enabled: true,
      shared_memory_summary: '',
    },
    tenant: {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Dansk Byg & Renovering ApS',
      slug: 'dansk-byg',
      status: 'active',
      reception_mode: 'hybrid',
      default_language: 'da-DK',
      owner_name: ownerName,
      owner_phone: '+4530405060',
      owner_email: 'morten@danskbyg.dk',
      business_hours: {},
      pricing_catalog: [
        {
          id: 'proj-bath',
          service: 'Badeværelse',
          price_dkk: 100000,
          unit: 'ekskl. moms',
          estimate_model: 'fixed',
          estimate_min_dkk: 80000,
          estimate_max_dkk: 120000,
          vat_included: false,
        },
      ],
      active_broadcast_message: null,
    },
    agent: {
      customer_system_prompt: 'Du er hjælpsom receptionist.',
      escalation_policy: {},
    },
    knowledge: 'BR18 vådrumssikring.',
  };
}

function countSentences(text: string): number {
  return text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((part) => part.trim().length > 0).length;
}

test('price refusal rule is in the chat prompt and stays at two short sentences', () => {
  const { system } = buildChatPrompt(makeContext(), []);

  assert.match(system, /LENGTH WHEN DECLINING TO PRICE/);
  assert.match(system, /at most 2 short sentences/);
  assert.match(system, /what you cannot do/);
  assert.match(system, /who gives the final price/);

  const danish = system.match(/Danish: "([^"]*Jeg kan ikke give dig et endeligt[^"]*)"/);
  const english = system.match(/English: "([^"]*I can't give you a final quote[^"]*)"/);
  assert.ok(danish, 'Danish refusal example missing');
  assert.ok(english, 'English refusal example missing');
  assert.ok(countSentences(danish[1]) <= 2, danish[1]);
  assert.ok(countSentences(english[1]) <= 2, english[1]);
});

test('price refusal uses the tenant owner name, never a hardcoded one', () => {
  const { system } = buildChatPrompt(makeContext('Mette Solberg'), []);
  assert.match(system, /Den endelige pris skal Mette Solberg give dig\./);
  assert.match(system, /Mette Solberg has to give you the final price\./);

  const danish = system.match(/Danish: "([^"]*Jeg kan ikke give dig et endeligt[^"]*)"/);
  assert.ok(danish);
  assert.doesNotMatch(danish[1], /Morten/);
});

test('legal honesty stays internal and out of the spoken refusal', () => {
  const { system } = buildChatPrompt(makeContext(), []);
  assert.match(system, /never read aloud/i);
  assert.match(system, /No legal lecture/);
  assert.match(system, /25 % moms/);
  assert.match(system, /Skabelon A/);
  assert.match(system, /aftalelovens § 9/);
});
