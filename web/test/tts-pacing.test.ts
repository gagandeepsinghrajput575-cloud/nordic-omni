import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChatPrompt } from '../src/lib/ai/customer-chat';
import type { ChatContactContext } from '../src/lib/db/chat';

process.env.SESSION_SECRET ||= '024e8d23c9bd203300bcb3ae2e4e075507305f2b1b63f2cc7d776650ee76a7fe';

function makeContext(): ChatContactContext {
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
      owner_name: 'Morten Bondo',
      owner_phone: '+4530405060',
      owner_email: 'morten@danskbyg.dk',
      business_hours: {},
      pricing_catalog: [],
      active_broadcast_message: null,
    },
    agent: {
      customer_system_prompt: 'Du er hjælpsom receptionist.',
      escalation_policy: {},
    },
    knowledge: '',
  };
}

test('chat prompt asks for short, clearly punctuated sentences', () => {
  const { system } = buildChatPrompt(makeContext(), []);
  assert.match(system, /Keep sentences short and clearly punctuated/);
  assert.match(system, /Never put an explanation into one long run-on sentence/);
  assert.match(system, /2-4 sentences ending with \. \? or !/);
});
