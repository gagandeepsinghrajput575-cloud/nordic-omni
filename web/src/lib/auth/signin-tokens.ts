import { createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as verifySignature } from 'crypto';
import { env } from '@/lib/env';

/**
 * Pure token helpers for passwordless sign-in.
 *
 * Deliberately free of `server-only` and database imports so they can be
 * unit-tested directly: the WebAuthn challenge cookie, the OAuth state cookie,
 * and Google id_token verification all live here.
 */

// --- WebAuthn challenge cookie -------------------------------------------------

export const CHALLENGE_TTL_SECONDS = 5 * 60;

export type ChallengePayload = {
  challenge: string;
  type: 'register' | 'login';
  userId?: string;
  exp: number;
};

export function relyingParty(): { rpID: string; origin: string; rpName: string } {
  const url = new URL(env.NEXT_PUBLIC_APP_URL);
  return { rpID: url.hostname, origin: url.origin, rpName: 'Nordic Omni' };
}

function signChallenge(value: string): string {
  return createHmac('sha256', env.SESSION_SECRET).update(`webauthn:${value}`).digest('hex');
}

export function encodeChallenge(payload: ChallengePayload): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${signChallenge(body)}`;
}

export function decodeChallenge(raw: string, now = Date.now()): ChallengePayload | null {
  const dot = raw.lastIndexOf('.');
  if (dot < 1) return null;
  const body = raw.slice(0, dot);
  const mac = raw.slice(dot + 1);
  if (mac.length !== 64) return null;
  try {
    const a = Buffer.from(mac, 'hex');
    const b = Buffer.from(signChallenge(body), 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as ChallengePayload;
    if (parsed.exp < now) return null;
    return parsed;
  } catch {
    return null;
  }
}

// --- OAuth state cookie ---------------------------------------------------------

function signState(value: string): string {
  return createHmac('sha256', env.SESSION_SECRET).update(`oauth:${value}`).digest('hex');
}

export function randomState(): string {
  return randomBytes(16).toString('hex');
}

export function encodeState(state: string): string {
  return `${state}.${signState(state)}`;
}

export function decodeState(raw: string | undefined): string | null {
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot < 1) return null;
  const state = raw.slice(0, dot);
  const mac = raw.slice(dot + 1);
  if (mac.length !== 64) return null;
  try {
    const a = Buffer.from(mac, 'hex');
    const b = Buffer.from(signState(state), 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    return state;
  } catch {
    return null;
  }
}

// --- Google id_token verification ----------------------------------------------

export type GoogleJwk = { kid?: string; kty?: string; alg?: string; n?: string; e?: string };
export type GoogleIdentity = { sub: string; email: string; emailVerified: boolean; name?: string };

/**
 * Verifies a Google id_token: RS256 signature against the supplied JWKS,
 * then issuer, audience and expiry.
 */
export function verifyGoogleIdToken(
  idToken: string,
  clientId: string,
  jwks: { keys: GoogleJwk[] },
  nowSeconds = Math.floor(Date.now() / 1000),
): GoogleIdentity {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed Google token.');
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256') throw new Error('Unsupported Google token algorithm.');

  const jwk = jwks.keys.find((key) => key.kid === header.kid && key.kty === 'RSA');
  if (!jwk) throw new Error('Unknown Google signing key.');

  const publicKey = createPublicKey({ key: jwk as never, format: 'jwk' });
  const valid = verifySignature(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    publicKey,
    Buffer.from(signatureB64, 'base64url'),
  );
  if (!valid) throw new Error('Google token signature is invalid.');

  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
    iss?: string;
    aud?: string | string[];
    exp?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean | string;
    name?: string;
  };
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') {
    throw new Error('Google token has the wrong issuer.');
  }
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(clientId)) throw new Error('Google token is for another application.');
  if (!payload.exp || payload.exp < nowSeconds) throw new Error('Google token has expired.');
  if (!payload.sub || !payload.email) throw new Error('Google token is missing identity claims.');

  return {
    sub: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
    name: payload.name,
  };
}
