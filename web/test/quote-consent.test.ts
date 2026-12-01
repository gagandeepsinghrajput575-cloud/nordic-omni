import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CURRENT_CONSENT_COPY_VERSION,
  normalizeConsentEndpoint,
  renderConsentWording,
  signConsentLinkToken,
  verifyConsentLinkToken,
} from '../src/lib/consent/quote-consent';

process.env.SESSION_SECRET ||= '024e8d23c9bd203300bcb3ae2e4e075507305f2b1b63f2cc7d776650ee76a7fe';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('VAL-CONSENT-001: normalizeConsentEndpoint matches Python & SQL E.164 rules', () => {
  assert.equal(normalizeConsentEndpoint('sms', '+45 31 22 33 44'), '+4531223344');
  assert.equal(normalizeConsentEndpoint('sms', '0045 31-22-33-44'), '+4531223344');
  assert.equal(normalizeConsentEndpoint('whatsapp', '004531223344'), '+4531223344');
  assert.equal(normalizeConsentEndpoint('sms', '12345'), null);
  assert.equal(normalizeConsentEndpoint('sms', ''), null);
  assert.equal(normalizeConsentEndpoint('sms', null), null);
});

test('VAL-CONSENT-001: server-owned Danish wording names contractor, purpose, channel, and free withdrawal', () => {
  const sms = renderConsentWording({
    contractorName: 'Aarhus Tømrer ApS',
    channel: 'sms',
  });
  assert.equal(sms.copyVersion, CURRENT_CONSENT_COPY_VERSION);
  assert.match(sms.renderedWording, /Aarhus Tømrer ApS/);
  assert.match(sms.renderedWording, /tilbudsopfølgning/i);
  assert.match(sms.renderedWording, /SMS/);
  assert.match(sms.withdrawalNotice, /gratis/i);
  assert.match(sms.withdrawalNotice, /STOP/);

  const wa = renderConsentWording({
    contractorName: 'Aarhus Tømrer ApS',
    channel: 'whatsapp',
  });
  assert.match(wa.renderedWording, /WhatsApp/);
  assert.doesNotMatch(wa.renderedWording, /\bSMS\b/);

  assert.throws(
    () => renderConsentWording({ contractorName: 'Aarhus Tømrer ApS', channel: 'sms', copyVersion: 'invented-v99' }),
    /Unsupported consent copy version/,
  );
  assert.throws(
    () => renderConsentWording({ contractorName: '   ', channel: 'sms' }),
    /Contractor name is required/,
  );
});

test('VAL-CONSENT-001: signed customer link token binds scope and rejects tampering or expiry', () => {
  const token = signConsentLinkToken({
    tenantId: '11111111-1111-1111-1111-111111111111',
    contactId: '22222222-2222-2222-2222-222222222222',
    purpose: 'quote_followup',
    normalizedEndpoint: '0045 31 22 33 44',
    copyVersion: CURRENT_CONSENT_COPY_VERSION,
  });

  const verified = verifyConsentLinkToken(token);
  assert.ok(verified);
  assert.equal(verified.tenantId, '11111111-1111-1111-1111-111111111111');
  assert.equal(verified.contactId, '22222222-2222-2222-2222-222222222222');
  assert.equal(verified.normalizedEndpoint, '+4531223344');
  assert.equal(verified.copyVersion, CURRENT_CONSENT_COPY_VERSION);

  // Tampered signature must fail.
  const [encoded, sig] = token.split('.');
  const badSig = (sig[0] === 'a' ? 'b' : 'a') + sig.slice(1);
  assert.equal(verifyConsentLinkToken(`${encoded}.${badSig}`), null);

  // Expired token must fail.
  const expired = signConsentLinkToken(
    {
      tenantId: '11111111-1111-1111-1111-111111111111',
      contactId: '22222222-2222-2222-2222-222222222222',
      purpose: 'quote_followup',
      normalizedEndpoint: '+4531223344',
      copyVersion: CURRENT_CONSENT_COPY_VERSION,
    },
    -10,
  );
  assert.equal(verifyConsentLinkToken(expired), null);
});

test('VAL-CONSENT-002..005: migration 0028 enforces immutability, single DB rule, claim-only sweep, and direct-insert defense', () => {
  const sql = read('../db/migrations/0028_quote_followup_consent.sql');

  // Immutable evidence & revocations
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.marketing_consent_grants/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.marketing_consent_revocations/i);
  assert.match(sql, /guard_marketing_consent_grants_immutable/i);
  assert.match(sql, /guard_marketing_consent_revocations_immutable/i);
  assert.match(sql, /INTERVAL '2 years'/i);

  // Single DB authorization predicate & fail-closed trigger
  assert.match(sql, /find_active_quote_consent_grant/i);
  assert.match(sql, /is_quote_consent_grant_active/i);
  assert.match(sql, /guard_followup_sequences_consent/i);
  assert.match(sql, /SECURITY INVOKER/i);
  assert.match(sql, /followup_sequences_sent_requires_receipt_and_consent/i);
  assert.match(sql, /idx_followup_sequences_unique_active_step/i);
  assert.match(sql, /schedule_quote_followups_for_user/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.schedule_quote_followups\([^)]+\) FROM PUBLIC, omni_app/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.schedule_quote_followups_for_user\([^)]+\) TO omni_app/i);
  assert.match(sql, /REVOKE ALL ON public\.followup_sequences FROM PUBLIC, omni_app/i);
  assert.match(sql, /GRANT UPDATE \(status, payload, updated_at\) ON public\.followup_sequences TO omni_app/i);

  // Claim-only sweep & distinct delivery outcomes
  assert.match(sql, /claim_due_followups/i);
  assert.match(sql, /FOR UPDATE SKIP LOCKED/i);
  assert.match(sql, /SET status = 'claimed'/i);
  assert.match(sql, /legacy_missing_consent/i);
  assert.match(sql, /record_followup_delivery_result/i);
});

test('VAL-CONSENT-003..005: all TS and Python writers delegate to role-appropriate schedulers and sweep stays claim-only', () => {
  const sequencesTs = read('src/lib/followup/sequences.ts');
  const trustedTs = read('src/lib/db/trusted-records.ts');
  const sweepRoute = read('src/app/api/followup/sweep/route.ts');
  const consentRoute = read('src/app/api/consent/quote-followup/route.ts');
  const optOutRoute = read('src/app/api/consent/opt-out/route.ts');
  const pythonDb = read('../agent-worker/services/db.py');

  // No raw INSERT INTO followup_sequences in app writers
  assert.doesNotMatch(sequencesTs, /insert into public\.followup_sequences/i);
  assert.doesNotMatch(trustedTs, /insert into public\.followup_sequences/i);
  assert.doesNotMatch(pythonDb, /INSERT INTO followup_sequences/i);

  // App-role writer delegates to role-safe schedule_quote_followups_for_user;
  // trusted server/worker writers delegate to owner-only schedule_quote_followups.
  assert.match(sequencesTs, /public\.schedule_quote_followups_for_user/);
  assert.match(trustedTs, /public\.schedule_quote_followups\(/);
  assert.match(pythonDb, /public\.schedule_quote_followups\(/);

  // Sweep uses claim_due_followups and never sets status = 'sent'
  assert.match(trustedTs, /public\.claim_due_followups/);
  assert.doesNotMatch(trustedTs, /set status = 'sent'/i);
  assert.match(sweepRoute, /mode: 'claim_only'/);

  // Strict schema rejects client-invented wording & enforces signed-link/session binding
  assert.match(consentRoute, /\.strict\(\)/);
  assert.match(consentRoute, /verifyConsentLinkToken/);
  assert.match(optOutRoute, /revokeQuoteFollowupConsent/);
});
