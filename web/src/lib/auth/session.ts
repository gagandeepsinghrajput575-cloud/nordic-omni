import { cookies } from 'next/headers';
import { createHmac, timingSafeEqual } from 'crypto';
import { adminSql } from '@/lib/db/client';
import { env } from '@/lib/env';
import { verifyPassword } from '@/lib/auth/password';

/**
 * Server-side session cookies.
 *
 * Replaces the old client-side "passkey" modal, which was pure theatre: it
 * validated in the browser, accepted the hardcoded backdoors 'MASTER-AGENCY-KEY'
 * and '8899', and the server had already shipped the whole CRM in the RSC
 * payload before the modal rendered.
 *
 * Sessions are rows in `sessions`, so they can be revoked instantly.
 * The cookie holds `<sessionId>.<hmac>` — tamper-evident, and never a secret.
 */

export const SESSION_COOKIE = 'omni_session';
const MAX_AGE_SECONDS = 60 * 60 * 24 * 14; // 14 days

export interface SessionUser {
  userId: string;
  email: string;
  fullName: string | null;
  isAgency: boolean;
  tenantIds: string[];
  mustChangePassword: boolean;
}

function sign(value: string): string {
  return createHmac('sha256', env.SESSION_SECRET).update(value).digest('hex');
}

function encodeCookie(sessionId: string): string {
  return `${sessionId}.${sign(sessionId)}`;
}

function decodeCookie(raw: string): string | null {
  const idx = raw.lastIndexOf('.');
  if (idx < 1) return null;

  const sessionId = raw.slice(0, idx);
  const mac = raw.slice(idx + 1);
  if (mac.length !== 64) return null;

  const expected = sign(sessionId);
  try {
    const a = Buffer.from(mac, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length) return null;
    if (!timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return sessionId;
}

export async function createSession(userId: string, userAgent?: string): Promise<void> {
  const expiresAt = new Date(Date.now() + MAX_AGE_SECONDS * 1000);

  const rows = await adminSql`
    insert into sessions (user_id, expires_at, user_agent, session_version)
    select ${userId}, ${expiresAt}, ${userAgent ?? null}, coalesce(us.session_version, 0)
    from users u left join user_security us on us.user_id = u.id
    where u.id = ${userId} and u.is_active
      and (exists (select 1 from agency_members where user_id = u.id)
        or coalesce(us.must_change_password, false)
        or exists (select 1 from tenant_members tm join tenants t on t.id = tm.tenant_id
                   where tm.user_id = u.id and t.status = 'active'))
    returning id
  `;
  if (!rows[0]) throw new Error('This account cannot sign in.');

  const jar = await cookies();
  jar.set(SESSION_COOKIE, encodeCookie(rows[0].id), {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function getSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) {
    if (
      process.env.LOCAL_VIEWER_NO_AUTH === '1' &&
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(process.env.NEXT_PUBLIC_APP_URL ?? '')
    ) {
      const fallback = await adminSql`
        select u.id as user_id, u.email, u.full_name
        from users u
        join agency_members am on am.user_id = u.id
        where u.is_active
        order by u.created_at asc
        limit 1
      `;
      if (fallback[0]) {
        return {
          userId: fallback[0].user_id as string,
          email: fallback[0].email as string,
          fullName: (fallback[0].full_name as string | null) ?? null,
          isAgency: true,
          tenantIds: [],
          mustChangePassword: false,
        };
      }
    }
    return null;
  }

  const sessionId = decodeCookie(raw);
  if (!sessionId) return null;

  // adminSql is required here: we must read `users` before any identity exists.
  const rows = await adminSql`
    select
      u.id            as user_id,
      u.email,
      u.full_name,
      u.is_active,
      s.expires_at,
      s.session_version,
      coalesce(us.session_version, 0) as current_version,
      coalesce(us.must_change_password, false) as must_change_password,
      exists (select 1 from agency_members am where am.user_id = u.id) as is_agency
    from sessions s
    join users u on u.id = s.user_id
    left join user_security us on us.user_id = u.id
    where s.id = ${sessionId}
    limit 1
  `;

  const row = rows[0];
  if (!row) return null;

  if (new Date(row.expires_at as string).getTime() < Date.now()) {
    await adminSql`delete from sessions where id = ${sessionId}`;
    return null;
  }
  if (!row.is_active || row.session_version !== row.current_version) return null;

  const memberships = await adminSql`
    select tm.tenant_id from tenant_members tm join tenants t on t.id = tm.tenant_id
    where tm.user_id = ${row.user_id} and t.status = 'active'
  `;

  return {
    userId: row.user_id as string,
    email: row.email as string,
    fullName: (row.full_name as string | null) ?? null,
    isAgency: Boolean(row.is_agency),
    tenantIds: row.must_change_password ? [] : memberships.map((m) => m.tenant_id as string),
    mustChangePassword: Boolean(row.must_change_password) && !row.is_agency,
  };
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;

  if (raw) {
    const sessionId = decodeCookie(raw);
    if (sessionId) {
      await adminSql`delete from sessions where id = ${sessionId}`;
    }
  }

  jar.delete(SESSION_COOKIE);
}

export async function verifyUserPassword(userId: string, candidate: string): Promise<boolean> {
  const rows = await adminSql`select password_hash from users where id = ${userId}`;
  if (!rows[0]?.password_hash) return false;
  return verifyPassword(candidate, rows[0].password_hash as string);
}

/**
 * Generates a tamper-evident, time-limited 1-tap Magic Login Link token for a
 * specific client user + tenant slug (no extra DB table required).
 */
export function signMagicLoginToken(
  userId: string,
  tenantSlug: string,
  ttlSeconds = 60 * 60 * 24,
): string {
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, Math.min(ttlSeconds, 60 * 60 * 24 * 7));
  const payload = Buffer.from(JSON.stringify({ uid: userId, slug: tenantSlug, exp }), 'utf8').toString('base64url');
  const mac = sign(`magic:${payload}`);
  return `${payload}.${mac}`;
}

/**
 * Verifies a Magic Login Link token, confirms the user is still active and
 * belongs to the active tenant matching `slug`, and creates a real DB session.
 */
export async function redeemMagicLoginToken(
  token: string,
  userAgent?: string,
): Promise<{ ok: true; userId: string; tenantSlug: string } | { ok: false; error: string }> {
  const dot = token.lastIndexOf('.');
  if (dot < 1) return { ok: false, error: 'Invalid sign-in link.' };
  const payloadB64 = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  if (mac.length !== 64) return { ok: false, error: 'Invalid sign-in link.' };

  const expected = sign(`magic:${payloadB64}`);
  try {
    const a = Buffer.from(mac, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return { ok: false, error: 'Invalid sign-in link.' };
    }
  } catch {
    return { ok: false, error: 'Invalid sign-in link.' };
  }

  let parsed: { uid?: string; slug?: string; exp?: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: string;
      slug?: string;
      exp?: number;
    };
  } catch {
    return { ok: false, error: 'Malformed sign-in link.' };
  }

  if (!parsed.uid || !parsed.slug || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
    return { ok: false, error: 'This sign-in link has expired. Ask your admin for a fresh link.' };
  }

  const rows = await adminSql`
    select u.id
      from users u
      join tenant_members tm on tm.user_id = u.id
      join tenants t on t.id = tm.tenant_id
     where u.id = ${parsed.uid}::uuid
       and u.is_active = true
       and t.slug = ${parsed.slug}
       and t.status = 'active'
     limit 1
  `;
  if (!rows[0]) {
    return { ok: false, error: 'Account is no longer active for this workspace.' };
  }

  await adminSql`
    update user_security
       set must_change_password = false, updated_at = now()
     where user_id = ${parsed.uid}::uuid
  `.catch(() => null);

  await createSession(parsed.uid, userAgent);
  return { ok: true, userId: parsed.uid, tenantSlug: parsed.slug };
}

