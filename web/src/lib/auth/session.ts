import { cache } from 'react';
import { cookies } from 'next/headers';
import { createHmac, timingSafeEqual } from 'crypto';
import { adminSql } from '@/lib/db/client';
import { env } from '@/lib/env';
import { verifyPassword } from '@/lib/auth/password';
import { DEMO_TENANT_COOKIE, verifyDemoTenantToken } from '@/lib/auth/demo-access';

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
  /** True when synthesized by LOCAL_VIEWER_NO_AUTH in local dev. Strictly read-only. */
  isLocalViewerFallback?: boolean;
  /** True when synthesized from a signed demo-link capability. Strictly read-only. */
  isDemoViewer?: boolean;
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

/**
 * Builds a read-only viewer for a public demo link.
 *
 * The capability is verified first, then the workspace must still be an active
 * `demo` workspace. The viewer borrows a real (non-agency) member identity so
 * RLS can scope reads to that workspace, but the session is marked read-only:
 * every mutation path rejects it, exactly like the local viewer fallback.
 */
async function readDemoViewerSession(rawToken: string | undefined): Promise<SessionUser | null> {
  const tenantId = verifyDemoTenantToken(rawToken);
  if (!tenantId) return null;

  const tenantRows = await adminSql`
    select id from tenants
    where id = ${tenantId}::uuid and workspace_type = 'demo' and status = 'active'
    limit 1
  `;
  if (!tenantRows[0]) return null;

  const memberRows = await adminSql`
    select tm.user_id
    from tenant_members tm
    join users u on u.id = tm.user_id
    where tm.tenant_id = ${tenantId}::uuid
      and not exists (select 1 from agency_members am where am.user_id = u.id)
    order by case when tm.role = 'owner' then 0 else 1 end,
             (select count(*) from tenant_members other where other.user_id = u.id) asc,
             tm.created_at asc
    limit 1
  `;
  const userId = memberRows[0]?.user_id as string | undefined;
  if (!userId) return null;

  return {
    userId,
    email: '',
    fullName: null,
    isAgency: false,
    tenantIds: [tenantId],
    mustChangePassword: false,
    isDemoViewer: true,
  };
}

async function readSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  if (!raw) {
    if (
      env.NODE_ENV !== 'production' &&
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
          isLocalViewerFallback: true,
        };
      }
    }
    const demo = await readDemoViewerSession(jar.get(DEMO_TENANT_COOKIE)?.value);
    if (demo) return demo;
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

export const getSession = cache(readSession);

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

/**
 * Verifies a user's current password.
 *
 * This is only used by the forced password-change flow. The database function
 * that stores the new hash cannot revoke sessions, so a successful verification
 * also rotates the security version here: every other session for the user is
 * deleted and the calling session is moved to the new version. It runs before
 * the hash is written, so if the later write fails the caller stays signed in
 * and everyone else stays signed out - the safe direction.
 */
export async function verifyUserPassword(userId: string, candidate: string): Promise<boolean> {
  const rows = await adminSql`select password_hash from users where id = ${userId}`;
  if (!rows[0]?.password_hash) return false;
  const valid = verifyPassword(candidate, rows[0].password_hash as string);
  if (valid) await revokeOtherSessions(userId);
  return valid;
}

async function revokeOtherSessions(userId: string): Promise<void> {
  const jar = await cookies();
  const raw = jar.get(SESSION_COOKIE)?.value;
  const currentSessionId = raw ? decodeCookie(raw) : null;

  // Bump the version so every session created before this point stops matching.
  await adminSql`
    insert into user_security (user_id, session_version, updated_at)
    values (${userId}, 1, now())
    on conflict (user_id) do update
      set session_version = user_security.session_version + 1,
          updated_at = now()
  `;
  const rows = await adminSql`select session_version from user_security where user_id = ${userId}`;
  const version = (rows[0]?.session_version as number | undefined) ?? 0;

  if (currentSessionId) {
    // Keep the session that just proved the old password; revoke all the rest.
    await adminSql`update sessions set session_version = ${version} where id = ${currentSessionId}`;
    await adminSql`delete from sessions where user_id = ${userId} and id <> ${currentSessionId}`;
  } else {
    await adminSql`delete from sessions where user_id = ${userId}`;
  }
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
  const now = Date.now();
  const exp = Math.floor(now / 1000) + Math.max(60, Math.min(ttlSeconds, 60 * 60 * 24 * 7));
  // `iat` (milliseconds) binds the link to the account's security state: every
  // password change or session revocation moves `user_security.updated_at`, and
  // redemption refuses a link issued before that point.
  const payload = Buffer.from(JSON.stringify({ uid: userId, slug: tenantSlug, exp, iat: now }), 'utf8').toString('base64url');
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

  let parsed: { uid?: string; slug?: string; exp?: number; iat?: number };
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid?: string;
      slug?: string;
      exp?: number;
      iat?: number;
    };
  } catch {
    return { ok: false, error: 'Malformed sign-in link.' };
  }

  if (!parsed.uid || !parsed.slug || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
    return { ok: false, error: 'This sign-in link has expired. Ask your admin for a fresh link.' };
  }
  // Links signed before issuance timestamps existed are rejected: they were
  // replayable and could survive a password change or session revocation.
  if (typeof parsed.iat !== 'number' || !Number.isFinite(parsed.iat)) {
    return { ok: false, error: 'This sign-in link is no longer valid. Ask your admin for a fresh link.' };
  }
  const issuedAt = new Date(parsed.iat);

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

  // Consume the link atomically and bind it to the account's security state.
  // `updated_at` moves on every session_version bump (password change or
  // revocation), so a link issued earlier can never be redeemed afterwards;
  // setting it to now() here also makes the link one-time.
  const consumed = await adminSql`
    insert into user_security (user_id, updated_at)
    values (${parsed.uid}::uuid, now())
    on conflict (user_id) do update
      set updated_at = now()
      where user_security.updated_at <= ${issuedAt}
    returning user_id
  `;
  if (!consumed[0]) {
    return {
      ok: false,
      error: 'This sign-in link has already been used or was revoked. Ask your admin for a fresh link.',
    };
  }

  // Deliberately do NOT clear must_change_password: a magic link must never
  // bypass the forced-password-change gate.
  await createSession(parsed.uid, userAgent);
  return { ok: true, userId: parsed.uid, tenantSlug: parsed.slug };
}

