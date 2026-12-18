'use client';

import { useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import { Fingerprint, KeyRound, Plus, Trash2 } from 'lucide-react';
import { FormAlert, buttonClass } from '@/components/ui/form';
import { Spinner } from '@/components/ui/SubmitButton';

type Passkey = { id: string; label: string | null; createdAt: string; lastUsedAt: string | null };

export function PasskeyManager({
  initial,
  googleConfigured,
  email,
}: {
  initial: Passkey[];
  googleConfigured: boolean;
  email: string;
}) {
  const [passkeys, setPasskeys] = useState(initial);
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function addPasskey() {
    if (isBusy) return;
    setError(null);
    setNotice(null);
    setIsBusy(true);
    try {
      const optionsResponse = await fetch('/api/auth/passkey/register/options', { method: 'POST' });
      const options = await optionsResponse.json().catch(() => ({}));
      if (!optionsResponse.ok) throw new Error(options.error ?? 'Could not start passkey setup.');

      const registration = await startRegistration({ optionsJSON: options });
      const verifyResponse = await fetch('/api/auth/passkey/register/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: registration, label: label.trim() || undefined }),
      });
      const verifyData = await verifyResponse.json().catch(() => ({}));
      if (!verifyResponse.ok) throw new Error(verifyData.error ?? 'Passkey setup failed.');

      const listResponse = await fetch('/api/auth/passkey/credentials', { cache: 'no-store' });
      const listData = await listResponse.json().catch(() => ({}));
      if (listResponse.ok) setPasskeys(listData.passkeys ?? []);
      setLabel('');
      setNotice('Passkey added. You can now sign in with your fingerprint.');
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      setError(
        name === 'NotAllowedError'
          ? 'Passkey setup was cancelled.'
          : err instanceof Error
            ? err.message
            : 'Passkey setup failed.',
      );
    } finally {
      setIsBusy(false);
    }
  }

  async function removePasskey(id: string) {
    if (isBusy) return;
    setError(null);
    setNotice(null);
    setIsBusy(true);
    try {
      const response = await fetch('/api/auth/passkey/credentials', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error ?? 'Could not remove this passkey.');
      }
      setPasskeys((current) => current.filter((passkey) => passkey.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove this passkey.');
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="passkeys-title">
        <h2 id="passkeys-title" className="flex items-center gap-2 text-[14px] font-medium">
          <Fingerprint size={16} aria-hidden /> Fingerprint / passkey
        </h2>
        <p className="mt-1.5 text-[12.5px] leading-5 text-[var(--text-muted)]">
          Sign in to <span className="font-medium text-[var(--text-secondary)]">{email}</span> with Touch ID
          instead of a password.
        </p>

        {passkeys.length ? (
          <ul className="mt-4 divide-y divide-[var(--line)] rounded-lg border border-[var(--line)]">
            {passkeys.map((passkey) => (
              <li key={passkey.id} className="flex items-center justify-between gap-3 px-3.5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium">{passkey.label ?? 'Passkey'}</p>
                  <p className="text-[11.5px] text-[var(--muted)]">
                    Added {new Date(passkey.createdAt).toLocaleDateString()}
                    {passkey.lastUsedAt ? ` · last used ${new Date(passkey.lastUsedAt).toLocaleDateString()}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removePasskey(passkey.id)}
                  disabled={isBusy}
                  aria-label={`Remove ${passkey.label ?? 'passkey'}`}
                  className="btn btn-ghost btn-sm text-[var(--danger)]"
                >
                  <Trash2 size={15} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 rounded-lg border border-dashed border-[var(--line)] px-3.5 py-3 text-[12.5px] text-[var(--muted)]">
            No passkey yet.
          </p>
        )}

        <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <input
            className="input min-w-0 flex-1"
            placeholder="Name this device (optional)"
            value={label}
            maxLength={80}
            onChange={(event) => setLabel(event.target.value)}
            disabled={isBusy}
            aria-label="Passkey name"
          />
          <button
            type="button"
            onClick={addPasskey}
            disabled={isBusy}
            className={buttonClass('primary', 'md', 'justify-center gap-2 whitespace-nowrap')}
          >
            {isBusy ? <Spinner /> : <Plus size={15} aria-hidden />}
            Add this device
          </button>
        </div>

        {error ? <div className="mt-4"><FormAlert tone="error">{error}</FormAlert></div> : null}
        {notice ? <div className="mt-4"><FormAlert tone="success">{notice}</FormAlert></div> : null}
      </section>

      <section aria-labelledby="google-title" className="border-t border-[var(--line)] pt-5">
        <h2 id="google-title" className="flex items-center gap-2 text-[14px] font-medium">
          <KeyRound size={16} aria-hidden /> Google
        </h2>
        <p className="mt-1.5 text-[12.5px] leading-5 text-[var(--text-muted)]">
          {googleConfigured
            ? 'You can sign in with your Google account using the same email address.'
            : 'Google sign-in is not configured on this deployment yet.'}
        </p>
      </section>
    </div>
  );
}
