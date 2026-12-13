import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '@/lib/env';

/**
 * Public, signed calendar invites.
 *
 * A confirmation SMS is read on a phone that has no session, so the invitation
 * link cannot be an authenticated route. Instead the server mints a short
 * HMAC-signed token and keeps the generated .ics in a bounded in-process cache.
 *
 * Security properties:
 *   - The signature covers the booking id, so a guessed or edited id is rejected
 *     before any lookup happens.
 *   - Comparison is constant-time (`timingSafeEqual`), so the token cannot be
 *     brute-forced by timing.
 *   - The cache is bounded and expires entries, so a leaked link stops working
 *     after the booking plus a grace window.
 *   - Nothing here is authority for data access: the cache only ever returns the
 *     ICS the server itself generated for that id.
 */

const MAX_ENTRIES = 500;
/** Links stay valid for a month after creation: long enough to add the event. */
const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const BOOKING_TOKEN_TTL_MS = TTL_MS;
const FEED_TOKEN_TTL_MS = TTL_MS;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function secret(): string {
  return process.env.SESSION_SECRET || env.SESSION_SECRET;
}

function signPayload(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('hex');
}

function expiryPart(expiresAtMs: number): string {
  return Math.floor(expiresAtMs / 1000).toString(36);
}

/**
 * `bookingId.expiry.sig` for the public invitation link.
 *
 * The expiry is inside the signed payload, so it cannot be stripped or extended
 * by editing the URL, and the durable PostgreSQL fallback in the invite route is
 * protected by the same check as the in-memory cache.
 */
export function signBookingToken(
  bookingId: string,
  ttlMs = BOOKING_TOKEN_TTL_MS,
  nowMs = Date.now(),
): string {
  const expiry = expiryPart(nowMs + ttlMs);
  const payload = `${bookingId}.${expiry}`;
  return `${payload}.${signPayload(`booking:${payload}`).slice(0, 16)}`;
}

export function verifyBookingToken(token: string, nowMs = Date.now()): string | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [bookingId, expiryRaw, provided] = parts;
  if (!/^[a-z0-9-]{1,64}$/i.test(bookingId)) return null;
  if (!/^[0-9a-z]{1,13}$/.test(expiryRaw)) return null;
  if (!/^[0-9a-f]{16}$/.test(provided)) return null;
  const expiresAtMs = Number.parseInt(expiryRaw, 36) * 1000;
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) return null;
  const expectedBuffer = Buffer.from(signPayload(`booking:${bookingId}.${expiryRaw}`).slice(0, 16), 'utf8');
  const providedBuffer = Buffer.from(provided, 'utf8');
  if (expectedBuffer.length !== providedBuffer.length) return null;
  return timingSafeEqual(expectedBuffer, providedBuffer) ? bookingId : null;
}

/**
 * Signed, tenant-scoped capability for the `webcal://` ICS feed.
 *
 * A calendar client subscribes with a plain GET and never carries the session
 * cookie, so the feed link itself must authenticate. The token binds exactly one
 * tenant and expires; it is never a general session.
 */
export function signCalendarFeedToken(
  tenantId: string,
  ttlMs = FEED_TOKEN_TTL_MS,
  nowMs = Date.now(),
): string {
  const expiry = expiryPart(nowMs + ttlMs);
  const payload = `${tenantId}.${expiry}`;
  return `${payload}.${signPayload(`feed:${payload}`).slice(0, 32)}`;
}

export function verifyCalendarFeedToken(
  token: string,
  nowMs = Date.now(),
): { tenantId: string; expiresAtMs: number } | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [tenantId, expiryRaw, provided] = parts;
  if (!UUID_RE.test(tenantId)) return null;
  if (!/^[0-9a-z]{1,13}$/.test(expiryRaw)) return null;
  if (!/^[0-9a-f]{32}$/.test(provided)) return null;
  const expiresAtMs = Number.parseInt(expiryRaw, 36) * 1000;
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) return null;
  const expectedBuffer = Buffer.from(signPayload(`feed:${tenantId}.${expiryRaw}`).slice(0, 32), 'utf8');
  const providedBuffer = Buffer.from(provided, 'utf8');
  if (expectedBuffer.length !== providedBuffer.length) return null;
  return timingSafeEqual(expectedBuffer, providedBuffer) ? { tenantId, expiresAtMs } : null;
}

export interface CachedInvite {
  ics: string;
  title: string;
  createdAt: number;
}

interface InviteRegistry {
  entries: Map<string, CachedInvite>;
}

const registry = globalThis as unknown as { __omniCalendarInvites?: InviteRegistry };
const store: InviteRegistry = registry.__omniCalendarInvites ?? { entries: new Map() };
if (process.env.NODE_ENV !== 'production') registry.__omniCalendarInvites = store;

function sweep(now: number): void {
  for (const [id, invite] of store.entries) {
    if (now - invite.createdAt > TTL_MS) store.entries.delete(id);
  }
}

export function cacheInvite(bookingId: string, invite: Omit<CachedInvite, 'createdAt'>): void {
  const now = Date.now();
  sweep(now);
  // Bounded: oldest entry is evicted rather than growing without limit.
  if (store.entries.size >= MAX_ENTRIES) {
    const oldest = Array.from(store.entries.entries()).sort(
      (left, right) => left[1].createdAt - right[1].createdAt,
    )[0];
    if (oldest) store.entries.delete(oldest[0]);
  }
  store.entries.set(bookingId, { ...invite, createdAt: now });
}

export function readInvite(bookingId: string): CachedInvite | null {
  const invite = store.entries.get(bookingId);
  if (!invite) return null;
  if (Date.now() - invite.createdAt > TTL_MS) {
    store.entries.delete(bookingId);
    return null;
  }
  return invite;
}

/** Test seam: clears the cache without touching the signing secret. */
export function clearInvites(): void {
  store.entries.clear();
}
