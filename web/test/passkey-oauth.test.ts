import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign as signRsa } from 'node:crypto';
import { env } from '@/lib/env';
import {
  decodeChallenge,
  decodeState,
  encodeChallenge,
  encodeState,
  relyingParty,
  verifyGoogleIdToken,
  type ChallengePayload,
} from '@/lib/auth/signin-tokens';

test('relying party is derived from the public app URL', () => {
  const url = new URL(env.NEXT_PUBLIC_APP_URL);
  const rp = relyingParty();
  assert.equal(rp.rpID, url.hostname);
  assert.equal(rp.origin, url.origin);
  assert.equal(rp.rpName, 'Nordic Omni');
});

test('webauthn challenge cookie round-trips and is tamper-evident', () => {
  const payload: ChallengePayload = {
    challenge: 'abc123',
    type: 'login',
    exp: Date.now() + 60_000,
  };
  const encoded = encodeChallenge(payload);
  assert.deepEqual(decodeChallenge(encoded), payload);

  const [body, mac] = encoded.split('.');
  assert.equal(decodeChallenge(`${body}.${'0'.repeat(64)}`), null, 'bad mac rejected');

  const tampered = Buffer.from(JSON.stringify({ ...payload, challenge: 'evil' }), 'utf8').toString('base64url');
  assert.equal(decodeChallenge(`${tampered}.${mac}`), null, 'tampered body rejected');
});

test('expired webauthn challenges are rejected', () => {
  const encoded = encodeChallenge({ challenge: 'abc', type: 'register', userId: 'u1', exp: 1000 });
  assert.equal(decodeChallenge(encoded, 2000), null);
  assert.ok(decodeChallenge(encoded, 999));
});

test('oauth state cookie round-trips and rejects tampering', () => {
  const state = 'f'.repeat(32);
  const encoded = encodeState(state);
  assert.equal(decodeState(encoded), state);
  assert.equal(decodeState(`${state}.${'0'.repeat(64)}`), null);
  assert.equal(decodeState(undefined), null);
});

function makeGoogleToken(overrides: Record<string, unknown> = {}, kid = 'test-kid') {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid, alg: 'RS256' };
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid }), 'utf8').toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: 'https://accounts.google.com',
      aud: 'client-123',
      exp: Math.floor(Date.now() / 1000) + 300,
      sub: 'google-sub-1',
      email: 'owner@example.dk',
      email_verified: true,
      ...overrides,
    }),
    'utf8',
  ).toString('base64url');
  const signature = signRsa('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');
  return { token: `${header}.${payload}.${signature}`, jwks: { keys: [jwk] } };
}

test('google id_token is verified against JWKS and claims', () => {
  const { token, jwks } = makeGoogleToken();
  const identity = verifyGoogleIdToken(token, 'client-123', jwks);
  assert.equal(identity.email, 'owner@example.dk');
  assert.equal(identity.sub, 'google-sub-1');
  assert.equal(identity.emailVerified, true);
});

test('google id_token rejects wrong audience, expiry and bad signature', () => {
  const { token, jwks } = makeGoogleToken();
  assert.throws(() => verifyGoogleIdToken(token, 'other-client', jwks), /another application/);

  const expired = makeGoogleToken({ exp: 1000 });
  assert.throws(() => verifyGoogleIdToken(expired.token, 'client-123', expired.jwks), /expired/);

  const [header, payload] = token.split('.');
  const forged = `${header}.${payload}.${Buffer.from('nope').toString('base64url')}`;
  assert.throws(() => verifyGoogleIdToken(forged, 'client-123', jwks), /signature/);
});
