import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  formatQuoteStateForPrompt,
  toContactQuoteState,
} from '../src/lib/copilot/context';
import { toStoredMediaPath } from '../src/lib/db/trusted-records';
import { preferCompleteAnswer } from '../src/lib/ai/customer-chat';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

const acceptedThenWithdrawn = {
  id: '11111111-1111-4111-8111-111111111111',
  version_number: 3,
  quote_kind: 'formal_offer',
  status: 'withdrawn',
  title: 'Badeværelse',
  total_inc_vat_dkk: 12_500,
  accepted_at: '2026-12-16T14:15:16Z',
  withdrawn_at: '2026-12-16T14:21:55Z',
  withdrawal_status: 'withdrawn',
  completed_at: null,
  updated_at: '2026-12-16T14:21:55Z',
};

test('an accepted quote stays accepted in context even after a withdrawal', () => {
  const quotes = toContactQuoteState([acceptedThenWithdrawn]);
  const text = formatQuoteStateForPrompt(quotes, 'en-US');

  assert.match(text, /accepted_at=2026-12-16T14:15:16Z/);
  assert.match(text, /withdrawn_at=2026-12-16T14:21:55Z/);
  assert.match(text, /withdrawal_status=withdrawn/);
  assert.doesNotMatch(text, /no contractor quotes/i);
  assert.match(text, /does not erase/i);
});

test('quote context distinguishes a failed read from a real absence', () => {
  assert.match(formatQuoteStateForPrompt(null, 'en-US'), /could NOT be read/i);
  assert.match(formatQuoteStateForPrompt([], 'en-US'), /No contractor quotes/i);
  assert.doesNotMatch(formatQuoteStateForPrompt(null, 'en-US'), /No contractor quotes/i);
});

test('the portal chat route feeds quote state into the lead answer', () => {
  const route = source('../src/app/api/portal/chat/route.ts');
  assert.match(route, /loadContactQuoteState\(session\.userId, tenantId, contactId\)/);
  assert.match(route, /quotes: quoteState/);
  assert.match(route, /QUOTE ACCEPTANCE IS AUTHORITATIVE/);
  assert.match(route, /never say there is no quote or offer/i);
});

test('media paths are stored relative to the app root, never as a developer home path', () => {
  const cwd = '/Users/developer/project/web';
  assert.equal(
    toStoredMediaPath(`${cwd}/data/media/tenant/contact/photo.jpg`, cwd),
    'data/media/tenant/contact/photo.jpg',
  );
  assert.equal(
    toStoredMediaPath('data/media/tenant/contact/photo.jpg', cwd),
    'data/media/tenant/contact/photo.jpg',
  );
  // Already stored paths from another root are left untouched rather than
  // silently rewritten into a wrong location.
  assert.equal(toStoredMediaPath('/srv/media/photo.jpg', cwd), '/srv/media/photo.jpg');

  const records = source('../src/lib/db/trusted-records.ts');
  assert.match(records, /toStoredMediaPath\(input\.filePath\)/);
});

test('an over-long reply is trimmed to a complete sentence, not cut mid-sentence', () => {
  const long = `${'First complete sentence. '.repeat(10)}Second sentence that would be cut`;
  const trimmed = preferCompleteAnswer(long, 120);
  assert.ok(trimmed.length <= 120);
  assert.match(trimmed, /[.!?]$/);
  assert.doesNotMatch(trimmed, /cut$/);
});
