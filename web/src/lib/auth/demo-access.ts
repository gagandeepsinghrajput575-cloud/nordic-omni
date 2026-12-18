import { createHmac, timingSafeEqual } from 'crypto';
import { env } from '@/lib/env';

/**
 * Scoped demo access.
 *
 * The agency "Preview client app" button uses the agency's own session, which a
 * prospect must never receive. A public demo link instead carries this narrow,
 * signed capability: it names exactly ONE workspace, expires quickly, and is
 * only honoured for workspaces of type `demo` (checked against the database on
 * every request). It never grants agency access and never escapes the tenant.
 */

export const DEMO_TENANT_COOKIE = 'omni_demo_tenant';
export const DEMO_TTL_SECONDS = 60 * 60 * 4; // 4 hours

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface DemoTokenPayload {
  t: string;
  exp: number;
}

function sign(value: string): string {
  return createHmac('sha256', env.SESSION_SECRET).update(`demo:${value}`).digest('hex');
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/** Mints a tamper-evident, time-limited demo capability for one workspace. */
export function signDemoTenantToken(tenantId: string, ttlSeconds = DEMO_TTL_SECONDS): string {
  if (!UUID_RE.test(tenantId)) throw new Error('Invalid demo tenant id');
  const ttl = Math.max(60, Math.min(ttlSeconds, 24 * 60 * 60));
  const payload: DemoTokenPayload = { t: tenantId, exp: nowSeconds() + ttl };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

/**
 * Returns the workspace id when the token is authentic and unexpired, else null.
 * `now` is injectable so the expiry path is testable without waiting.
 */
export function verifyDemoTenantToken(
  raw: string | null | undefined,
  now: number = nowSeconds(),
): string | null {
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot < 1) return null;
  const encoded = raw.slice(0, dot);
  const mac = raw.slice(dot + 1);
  if (mac.length !== 64) return null;

  const expected = sign(encoded);
  try {
    const a = Buffer.from(mac, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }

  let payload: DemoTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as DemoTokenPayload;
  } catch {
    return null;
  }
  if (!payload || typeof payload.t !== 'string' || !UUID_RE.test(payload.t)) return null;
  if (typeof payload.exp !== 'number' || payload.exp <= now) return null;
  return payload.t;
}

/** Cookie attributes for the demo capability. Secure is derived from the request scheme. */
export function demoTenantCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    maxAge: DEMO_TTL_SECONDS,
  };
}
