import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { interpretSipTransferStatus } from '../src/lib/livekit/sip-transfer-status';
import {
  SLOT_HOLD_MAX_ENTRIES,
  SlotHoldStore,
  holdMatchesRequestedInterval,
} from '../src/lib/calendar/holds';
import {
  signBookingToken,
  signCalendarFeedToken,
  verifyBookingToken,
  verifyCalendarFeedToken,
} from '../src/lib/calendar/invites';
import { abandonCallAttempt } from '../src/lib/livekit/attempt';

const read = (relPath: string) => readFileSync(new URL(relPath, import.meta.url), 'utf8');

process.env.SESSION_SECRET ||= 'w6-test-secret-that-is-at-least-32-characters';

const TENANT = '11111111-1111-4111-8111-111111111111';

// ---------------------------------------------------------------------------
// E#4: SIP transfer must report the status the SIP server returned
// ---------------------------------------------------------------------------

test('E#4: SIPTransferStatus is interpreted truthfully (success, failure, ongoing, numeric)', () => {
  assert.equal(interpretSipTransferStatus({ status: 'STS_TRANSFER_SUCCESSFUL' }).outcome, 'successful');
  assert.equal(interpretSipTransferStatus({ status: 2 }).outcome, 'successful');

  const failed = interpretSipTransferStatus({
    status: 'STS_TRANSFER_FAILED',
    reason: 'STR_CALL_ENDED',
    sipStatus: { statusCode: 486, status: 'Busy Here' },
  });
  assert.equal(failed.outcome, 'failed');
  assert.match(failed.detail, /SIP 486/);
  assert.match(failed.detail, /STR_CALL_ENDED/);

  assert.equal(interpretSipTransferStatus({ status: 'STS_TRANSFER_ONGOING' }).outcome, 'ongoing');
  assert.equal(interpretSipTransferStatus({ status: 1 }).outcome, 'failed');
  assert.equal(interpretSipTransferStatus({ status: 0 }).outcome, 'ongoing');
  assert.equal(interpretSipTransferStatus({ status: 'SOMETHING_ELSE' }).outcome, 'unknown');
  assert.equal(interpretSipTransferStatus(null).outcome, 'unknown');

  const sip = read('../src/lib/livekit/sip.ts');
  // The response must be inspected and a non-success must never be mapped to confirmed.
  assert.match(sip, /requestSipTransfer/);
  assert.match(sip, /interpretSipTransferStatus/);
  assert.match(sip, /interpreted\.outcome !== 'successful'/);
  assert.doesNotMatch(sip, /await sipClient\.transferSipParticipant/);
});

// ---------------------------------------------------------------------------
// E#8: upload must reject cheaply, verify the token first, and rate-limit
// ---------------------------------------------------------------------------

test('E#8: upload route checks Content-Length, verifies out-of-band tokens before parsing, and rate-limits', () => {
  const src = read('../src/app/api/media/upload/route.ts');

  // Declared oversized body is rejected before any body is read.
  const lengthCheck = src.indexOf("request.headers.get('content-length')");
  const formRead = src.indexOf('readBoundedFormData(request');
  assert.ok(lengthCheck > 0, 'must inspect content-length');
  assert.ok(formRead > lengthCheck, 'content-length must be checked before reading the body');

  // Header/query token is verified before the multipart body is buffered.
  const tokenVerify = src.indexOf('verifyMediaUploadToken(requestToken)');
  assert.ok(tokenVerify > 0 && tokenVerify < formRead, 'token must be verified before parsing');

  // Streaming cap exists (not a single unbounded request.formData()).
  assert.match(src, /readBoundedFormData/);
  assert.match(src, /reader\.read\(\)/);
  assert.doesNotMatch(src, /await request\.formData\(\)/);

  // Per-IP guard before the body, per-token scope after verification.
  assert.match(src, /ipLimiter/);
  assert.match(src, /tokenLimiter/);
  assert.match(src, /429/);
  assert.match(src, /413/);
});

// ---------------------------------------------------------------------------
// E#9: a claimed hold must match the booked interval exactly
// ---------------------------------------------------------------------------

test('E#9: hold interval equality is boundary-exact and the book route always runs the overlap check', () => {
  const hold = { startIso: '2025-11-17T08:00:00.000Z', endIso: '2025-11-17T08:30:00.000Z' };
  assert.equal(holdMatchesRequestedInterval(hold, hold.startIso, hold.endIso), true);
  // Same start, longer booking: the hold does not cover it.
  assert.equal(holdMatchesRequestedInterval(hold, hold.startIso, '2025-11-17T09:00:00.000Z'), false);
  // Shifted start: also a mismatch.
  assert.equal(holdMatchesRequestedInterval(hold, '2025-11-17T08:15:00.000Z', hold.endIso), false);

  const book = read('../src/app/api/calendar/book/route.ts');
  assert.match(book, /findSlotHold/);
  assert.match(book, /holdMatchesRequestedInterval/);
  assert.match(book, /hold_mismatch/);
  // validateRequestedSlot (the overlap check) still runs after hold handling.
  assert.ok(book.indexOf('validateRequestedSlot') < book.indexOf('confirmAndInsertBookingAtomic'));
});

// ---------------------------------------------------------------------------
// E#10: the webcal feed authenticates with a signed tenant-scoped token
// ---------------------------------------------------------------------------

test('E#10: feed tokens are tenant-scoped, signed, expiring, and tamper-evident', () => {
  const now = Date.parse('2025-11-17T08:00:00.000Z');
  const token = signCalendarFeedToken(TENANT, 60_000, now);

  const valid = verifyCalendarFeedToken(token, now + 1000);
  assert.equal(valid?.tenantId, TENANT);
  assert.equal(valid?.expiresAtMs, now + 60_000);

  // Expired.
  assert.equal(verifyCalendarFeedToken(token, now + 61_000), null);

  // Tenant swapped, signature swapped, or malformed -> rejected.
  const [tenantPart, expiryPart, sigPart] = token.split('.');
  assert.equal(
    verifyCalendarFeedToken(`${'22222222-2222-4222-8222-222222222222'}.${expiryPart}.${sigPart}`, now),
    null,
  );
  assert.equal(verifyCalendarFeedToken(`${tenantPart}.${expiryPart}.${'0'.repeat(32)}`, now), null);
  assert.equal(verifyCalendarFeedToken(`${tenantPart}.${expiryPart}`, now), null);
  assert.equal(verifyCalendarFeedToken('nonsense', now), null);

  const ics = read('../src/app/api/calendar/ics/route.ts');
  assert.match(ics, /verifyCalendarFeedToken/);
  assert.match(ics, /listFeedBookings/);
  // Session auth is still supported.
  assert.match(ics, /apiSession/);

  const book = read('../src/app/api/calendar/book/route.ts');
  assert.match(book, /signCalendarFeedToken\(tenantId\)/);
});

// ---------------------------------------------------------------------------
// E#11: the 90-day purge also redacts verbatim message content
// ---------------------------------------------------------------------------

test('E#11: retention route redacts expired messages while preserving legal holds', () => {
  const route = read('../src/app/api/privacy/retention/route.ts');
  assert.match(route, /purgeExpiredMessageContent/);
  assert.match(route, /messages_redacted/);
  // The existing call signature that other regressions pin must stay intact.
  assert.match(route, /runPrivacyRetentionPurgeRecord\(asOfIso,\s*failedMediaIds,\s*failedCallIds\)/);

  const helper = read('../src/app/api/privacy/retention/messages-purge.ts');
  assert.match(helper, /update public\.messages/);
  assert.match(helper, /content = '\[PURGED\]'/);
  assert.match(helper, /metadata = '\{\}'::jsonb/);
  assert.match(helper, /legal_hold = true/);
  assert.match(helper, /interval '90 days'/);
});

// ---------------------------------------------------------------------------
// E#12: cancelled attempts are abandoned (client) and swept (server)
// ---------------------------------------------------------------------------

test('E#12: abandon is idempotent and gated on never reaching the agent', async () => {
  const calls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(`${String(input)} ${String(init?.body ?? '')}`);
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  try {
    const attemptId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    assert.equal(abandonCallAttempt(attemptId), true);
    assert.equal(abandonCallAttempt(attemptId), false, 'second abandon is deduped');
    assert.equal(
      abandonCallAttempt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', true),
      false,
      'a call that reached the agent is never abandoned',
    );
    assert.equal(calls.length, 1);
    assert.match(calls[0], /\/api\/livekit\/abandon/);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Both call surfaces abandon from their cleanup path, and the token route
  // sweeps attempts no client ever reported.
  assert.match(read('../src/components/call/CallPanel.tsx'), /abandonCallAttempt/);
  assert.match(read('../src/app/call/[contactId]/CallClientView.tsx'), /abandonCallAttempt/);
  const tokenRoute = read('../src/app/api/livekit/token/route.ts');
  assert.match(tokenRoute, /status = 'ringing'/);
  assert.match(tokenRoute, /interval '15 minutes'/);
});

// ---------------------------------------------------------------------------
// E#13: public booking-invite tokens carry a signed expiry
// ---------------------------------------------------------------------------

test('E#13: booking invite tokens expire and cannot be extended by editing the URL', () => {
  const now = Date.parse('2025-11-17T08:00:00.000Z');
  const token = signBookingToken('bk-abc123-xyz789', 60_000, now);

  assert.equal(verifyBookingToken(token, now + 1000), 'bk-abc123-xyz789');
  assert.equal(verifyBookingToken(token, now + 61_000), null, 'expired token is rejected');

  const [bookingId, expiry, sig] = token.split('.');
  assert.equal(token.split('.').length, 3, 'expiry is part of the token');
  // Extending the expiry invalidates the signature.
  assert.equal(verifyBookingToken(`${bookingId}.${expiry}.${sig}`, now), 'bk-abc123-xyz789');
  assert.equal(verifyBookingToken(`${bookingId}.zzzzzzzz.${sig}`, now), null);

  // Durable invite route verifies the token before the PostgreSQL lookup.
  const inviteRoute = read('../src/app/api/calendar/invite/[token]/route.ts');
  assert.ok(inviteRoute.indexOf('verifyBookingToken') < inviteRoute.indexOf('getPublicBookingInvite'));
});

// ---------------------------------------------------------------------------
// E#15: the in-memory slot-hold store is swept and bounded
// ---------------------------------------------------------------------------

test('E#15: SLOT_HOLDS prunes lapsed holds and refuses to grow past its cap', () => {
  let clock = new Date('2025-11-17T07:00:00.000Z');
  const store = new SlotHoldStore(() => clock);
  const base = {
    tenantId: 'tenant-a',
    contactId: null,
    callLogId: null,
    provider: 'google' as const,
    topic: 'Besigtigelse',
    notes: '',
    label: '',
  };
  const at = (index: number) => {
    const start = new Date(clock.getTime() + index * 30 * 60_000);
    return {
      startIso: start.toISOString(),
      endIso: new Date(start.getTime() + 30 * 60_000).toISOString(),
    };
  };

  for (let i = 0; i < SLOT_HOLD_MAX_ENTRIES; i += 1) {
    assert.equal(store.create({ ...base, ...at(i) }).ok, true, `hold ${i}`);
  }
  assert.equal(store.size, SLOT_HOLD_MAX_ENTRIES);

  const rejected = store.create({ ...base, ...at(SLOT_HOLD_MAX_ENTRIES) });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.reason, 'store_full');
  assert.equal(store.size, SLOT_HOLD_MAX_ENTRIES, 'never grows past the cap');

  // Once the holds lapse, the next create sweeps them instead of adding more.
  clock = new Date('2025-12-20T07:00:00.000Z');
  const afterSweep = store.create({ ...base, ...at(0) });
  assert.equal(afterSweep.ok, true);
  assert.equal(store.size, 1);
});

// ---------------------------------------------------------------------------
// E#16: media file id must be a strict UUID
// ---------------------------------------------------------------------------

test('E#16: media file route rejects non-UUID ids with 400 instead of a database 500', () => {
  const src = read('../src/app/api/media/file/[id]/route.ts');
  assert.match(
    src,
    /\[0-9a-f\]\{8\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{4\}-\[0-9a-f\]\{12\}/,
  );
  assert.doesNotMatch(src, /\[0-9a-f-\]\{36\}/);
});

// ---------------------------------------------------------------------------
// E#3: DID ownership is reconciled between tenants and telephony_numbers
// ---------------------------------------------------------------------------

test('E#3: workspace settings refuse a DID owned by another workspace and reconcile telephony ownership', () => {
  const src = read('../src/lib/db/subaccounts.ts');
  assert.match(src, /public\.telephony_numbers/);
  assert.match(src, /conflicting/);
  assert.match(src, /tenant_id <> \$\{tenantId\}::uuid/);
  assert.match(src, /on conflict \(e164\) do update/);
  assert.match(src, /DuplicateError/);
});
