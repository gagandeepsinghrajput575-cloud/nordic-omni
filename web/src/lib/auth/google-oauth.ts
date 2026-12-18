import 'server-only';
import { cookies } from 'next/headers';
import { timingSafeEqual } from 'crypto';
import { adminSql } from '@/lib/db/client';
import { env } from '@/lib/env';
import { createSession } from './session';
import { decodeState, encodeState, randomState, verifyGoogleIdToken, type GoogleJwk } from './signin-tokens';

/**
 * "Continue with Google" for existing accounts.
 *
 * This never creates users: the Google email must already belong to an active
 * agency member or tenant member. The id_token is verified locally against
 * Google's JWKS (RS256), not trusted from the token endpoint response alone.
 */

const STATE_COOKIE = 'omni_oauth_state';
const STATE_TTL_SECONDS = 10 * 60;
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function googleRedirectUri(): string {
  return `${env.NEXT_PUBLIC_APP_URL}/api/auth/google/callback`;
}

export async function beginGoogleLogin(): Promise<string> {
  const state = randomState();
  const jar = await cookies();
  jar.set(STATE_COOKIE, encodeState(state), {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/api/auth/google',
    maxAge: STATE_TTL_SECONDS,
  });
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set('client_id', process.env.GOOGLE_CLIENT_ID ?? '');
  url.searchParams.set('redirect_uri', googleRedirectUri());
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

let jwksCache: { keys: GoogleJwk[]; expiresAt: number } | null = null;

async function fetchGoogleJwks(): Promise<{ keys: GoogleJwk[] }> {
  if (jwksCache && jwksCache.expiresAt > Date.now()) return { keys: jwksCache.keys };
  const res = await fetch(GOOGLE_JWKS_URL, { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not load Google signing keys.');
  const body = (await res.json()) as { keys: GoogleJwk[] };
  const maxAge = Number(res.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] ?? 300);
  jwksCache = { keys: body.keys, expiresAt: Date.now() + maxAge * 1000 };
  return body;
}

export async function completeGoogleLogin(
  code: string,
  state: string | null,
  userAgent?: string,
): Promise<{ isAgency: boolean }> {
  const jar = await cookies();
  const expectedState = decodeState(jar.get(STATE_COOKIE)?.value);
  jar.delete(STATE_COOKIE);
  if (!expectedState || !state || state.length !== expectedState.length || !timingSafeEqual(Buffer.from(state), Buffer.from(expectedState))) {
    throw new Error('Sign-in session expired. Try again.');
  }

  const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID ?? '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
      redirect_uri: googleRedirectUri(),
      grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) throw new Error('Google did not accept the sign-in. Try again.');
  const tokenBody = (await tokenRes.json()) as { id_token?: string };
  if (!tokenBody.id_token) throw new Error('Google returned no identity token.');

  const identity = verifyGoogleIdToken(tokenBody.id_token, process.env.GOOGLE_CLIENT_ID ?? '', await fetchGoogleJwks());
  if (!identity.emailVerified) throw new Error('This Google email is not verified.');

  const rows = await adminSql`
    select u.id, u.is_active,
      exists (select 1 from agency_members am where am.user_id = u.id) as is_agency,
      exists (select 1 from tenant_members tm where tm.user_id = u.id) as is_tenant
    from users u where lower(u.email) = lower(${identity.email}) limit 1
  `;
  const user = rows[0];
  if (!user || !user.is_active || (!user.is_agency && !user.is_tenant)) {
    throw new Error('No active account for this Google email. Ask your administrator.');
  }

  await adminSql`
    insert into oauth_accounts (user_id, provider, provider_account_id, email)
    values (${user.id}, 'google', ${identity.sub}, ${identity.email})
    on conflict (provider, provider_account_id) do update
      set user_id = excluded.user_id, email = excluded.email
  `;

  await createSession(user.id as string, userAgent);
  return { isAgency: Boolean(user.is_agency) };
}
