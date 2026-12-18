import 'server-only';
import { cookies } from 'next/headers';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { adminSql } from '@/lib/db/client';
import { env } from '@/lib/env';
import { createSession } from './session';
import { CHALLENGE_TTL_SECONDS, decodeChallenge, encodeChallenge, relyingParty, type ChallengePayload } from './signin-tokens';

/**
 * WebAuthn passkeys (Touch ID / fingerprint / security keys).
 *
 * The challenge is carried in a signed HttpOnly cookie instead of process
 * memory, so any web replica can verify the response and nothing is lost on a
 * restart. Cookies are bound to a single ceremony type and, for registration,
 * to the signed-in user.
 */

const CHALLENGE_COOKIE = 'omni_webauthn';

async function setChallengeCookie(payload: Omit<ChallengePayload, 'exp'>): Promise<void> {
  const jar = await cookies();
  jar.set(
    CHALLENGE_COOKIE,
    encodeChallenge({ ...payload, exp: Date.now() + CHALLENGE_TTL_SECONDS * 1000 }),
    {
      httpOnly: true,
      sameSite: 'lax',
      secure: env.NODE_ENV === 'production',
      path: '/api/auth/passkey',
      maxAge: CHALLENGE_TTL_SECONDS,
    },
  );
}

async function takeChallengeCookie(): Promise<ChallengePayload | null> {
  const jar = await cookies();
  const raw = jar.get(CHALLENGE_COOKIE)?.value;
  jar.delete(CHALLENGE_COOKIE);
  return raw ? decodeChallenge(raw) : null;
}

export async function beginPasskeyRegistration(user: {
  id: string;
  email: string;
  fullName: string | null;
}): Promise<Awaited<ReturnType<typeof generateRegistrationOptions>>> {
  const { rpID, rpName } = relyingParty();
  const existing = await adminSql`
    select credential_id, transports from passkey_credentials where user_id = ${user.id}
  `;
  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userID: Buffer.from(user.id, 'utf8'),
    userName: user.email,
    userDisplayName: user.fullName ?? user.email,
    attestationType: 'none',
    excludeCredentials: existing.map((row) => ({
      id: row.credential_id as string,
      transports: (row.transports as string[] | null) ?? undefined,
    })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
  });
  await setChallengeCookie({ challenge: options.challenge, type: 'register', userId: user.id });
  return options;
}

export async function finishPasskeyRegistration(
  userId: string,
  response: RegistrationResponseJSON,
  deviceLabel?: string,
): Promise<void> {
  const expected = await takeChallengeCookie();
  if (!expected || expected.type !== 'register' || expected.userId !== userId) {
    throw new Error('Registration challenge expired. Try again.');
  }
  const { rpID, origin } = relyingParty();
  const verification = await verifyRegistrationResponse({
    response,
    expectedChallenge: expected.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
  });
  if (!verification.verified || !verification.registrationInfo) {
    throw new Error('Could not verify this passkey.');
  }
  const { credential } = verification.registrationInfo;

  // A credential id belongs to exactly one account: never let an upsert
  // overwrite another user's stored key.
  const owner = await adminSql`
    select user_id from passkey_credentials where credential_id = ${credential.id} limit 1
  `;
  if (owner[0] && owner[0].user_id !== userId) {
    throw new Error('This passkey is already registered to another account.');
  }

  await adminSql`
    insert into passkey_credentials (user_id, credential_id, public_key, counter, transports, device_label)
    values (
      ${userId}, ${credential.id}, ${Buffer.from(credential.publicKey)},
      ${credential.counter}, ${credential.transports ?? []}, ${deviceLabel ?? null}
    )
    on conflict (credential_id) do update
      set public_key = excluded.public_key,
          counter = excluded.counter,
          transports = excluded.transports,
          device_label = coalesce(excluded.device_label, passkey_credentials.device_label)
  `;
}

export async function listPasskeys(
  userId: string,
): Promise<Array<{ id: string; label: string | null; createdAt: string; lastUsedAt: string | null }>> {
  const rows = await adminSql`
    select id, device_label, created_at, last_used_at
    from passkey_credentials where user_id = ${userId} order by created_at desc
  `;
  return rows.map((row) => ({
    id: row.id as string,
    label: (row.device_label as string | null) ?? null,
    createdAt: new Date(row.created_at as string).toISOString(),
    lastUsedAt: row.last_used_at ? new Date(row.last_used_at as string).toISOString() : null,
  }));
}

export async function deletePasskey(userId: string, id: string): Promise<boolean> {
  const rows = await adminSql`
    delete from passkey_credentials where id = ${id} and user_id = ${userId} returning id
  `;
  return Boolean(rows[0]);
}

export async function beginPasskeyLogin(): Promise<
  Awaited<ReturnType<typeof generateAuthenticationOptions>>
> {
  const { rpID } = relyingParty();
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'preferred',
  });
  await setChallengeCookie({ challenge: options.challenge, type: 'login' });
  return options;
}

export async function finishPasskeyLogin(
  response: AuthenticationResponseJSON,
  userAgent?: string,
): Promise<{ isAgency: boolean }> {
  const expected = await takeChallengeCookie();
  if (!expected || expected.type !== 'login') {
    throw new Error('Sign-in challenge expired. Try again.');
  }
  const rows = await adminSql`
    select pc.id, pc.user_id, pc.credential_id, pc.public_key, pc.counter, pc.transports, u.is_active,
      exists (select 1 from agency_members am where am.user_id = u.id) as is_agency
    from passkey_credentials pc join users u on u.id = pc.user_id
    where pc.credential_id = ${response.id} limit 1
  `;
  const row = rows[0];
  if (!row || !row.is_active) throw new Error('This passkey is not recognised.');

  const { rpID, origin } = relyingParty();
  const verification = await verifyAuthenticationResponse({
    response,
    expectedChallenge: expected.challenge,
    expectedOrigin: origin,
    expectedRPID: rpID,
    credential: {
      id: row.credential_id as string,
      publicKey: new Uint8Array(row.public_key as Buffer),
      counter: Number(row.counter),
      transports: (row.transports as string[] | null) ?? undefined,
    },
  });
  if (!verification.verified) throw new Error('Could not verify this passkey.');

  await adminSql`
    update passkey_credentials
    set counter = ${verification.authenticationInfo.newCounter}, last_used_at = now()
    where id = ${row.id}
  `;
  await createSession(row.user_id as string, userAgent);
  return { isAgency: Boolean(row.is_agency) };
}
