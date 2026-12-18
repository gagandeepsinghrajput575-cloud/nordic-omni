import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env';

export interface FormalOfferTokenPayload {
  tenantId: string;
  contactId: string;
  quoteId: string;
  versionNumber: number;
  exp: number;
}

function computeSignature(encoded: string): string {
  return createHmac('sha256', env.SESSION_SECRET)
    .update('formal-offer:v1:')
    .update(encoded)
    .digest('hex')
    .slice(0, 32);
}

export const RECEIPT_TTL_SECONDS = 381 * 24 * 3600;
export const DEFAULT_FORMAL_OFFER_TOKEN_TTL_SECONDS = 30 * 24 * 3600;

/**
 * Aligns the link lifetime with the offer's own validity deadline instead of a
 * fixed 30 days. A missing/invalid deadline keeps the 30-day default.
 */
export function computeFormalOfferTokenTtlSeconds(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!expiresAt) return DEFAULT_FORMAL_OFFER_TOKEN_TTL_SECONDS;
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs)) return DEFAULT_FORMAL_OFFER_TOKEN_TTL_SECONDS;
  const remainingSeconds = Math.floor((expiresMs - nowMs) / 1000);
  if (remainingSeconds <= 0) return 60; // expired offer: keep link viewable briefly
  return Math.max(60, Math.min(remainingSeconds, 365 * 24 * 3600));
}

/**
 * Mint an HMAC-SHA256 signed token bound to tenant, contact, quote, and version.
 * Default expiry: 30 days (or the offer validity when supplied).
 */
export function signFormalOfferToken(
  input: {
    tenantId: string;
    contactId: string;
    quoteId: string;
    versionNumber: number;
  },
  ttlSeconds: number = DEFAULT_FORMAL_OFFER_TOKEN_TTL_SECONDS,
): string {
  const payload: FormalOfferTokenPayload = {
    tenantId: input.tenantId,
    contactId: input.contactId,
    quoteId: input.quoteId,
    versionNumber: input.versionNumber,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = computeSignature(encoded);
  return `${encoded}.${sig}`;
}

export function verifyFormalOfferToken(token: string): FormalOfferTokenPayload | null {
  if (typeof token !== 'string' || token.length > 2048) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;

  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);

  if (!/^[a-zA-Z0-9_-]+$/.test(encoded)) return null;
  if (!/^[0-9a-f]{32}$/.test(providedSig)) return null;

  const expectedSig = computeSignature(encoded);
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(providedSig, 'utf8');

  if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as FormalOfferTokenPayload;
    if (
      !parsed.tenantId ||
      !parsed.contactId ||
      !parsed.quoteId ||
      typeof parsed.versionNumber !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
