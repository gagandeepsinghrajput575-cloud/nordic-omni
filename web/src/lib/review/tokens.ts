import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env';

export interface ReviewTokenPayload {
  tenantId: string;
  contactId: string;
  jobId?: string;
  exp: number; // unix timestamp in seconds
}

function getSecret(): string {
  return env.SESSION_SECRET;
}

function computeSignature(data: string): string {
  return createHmac('sha256', getSecret()).update('review:v1:').update(data).digest('hex').slice(0, 32);
}

/**
 * Mint a signed completion-gated review invitation token: `base64url(payload).signature`
 * Default expiry: 30 days.
 */
export function signReviewToken(
  tenantId: string,
  contactId: string,
  ttlSeconds: number = 30 * 24 * 3600,
  options?: { jobId?: string },
): string {
  const payload: ReviewTokenPayload = {
    tenantId,
    contactId,
    ...(options?.jobId ? { jobId: options.jobId } : {}),
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = computeSignature(encoded);
  return `${encoded}.${sig}`;
}

export function verifyReviewToken(token: string): ReviewTokenPayload | null {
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
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as ReviewTokenPayload;
    if (!payload.tenantId || !payload.contactId || typeof payload.exp !== 'number') {
      return null;
    }
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp <= now) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}
