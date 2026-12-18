'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { startAuthentication } from '@simplewebauthn/browser';
import { ArrowRight, Eye, EyeOff, Fingerprint } from 'lucide-react';
import { Field, Input, FormAlert, buttonClass } from '@/components/ui/form';
import { Spinner } from '@/components/ui/SubmitButton';
import { useLocale } from '@/lib/i18n/LocaleContext';

function friendlyError(raw?: string | null): string | null {
  if (!raw) return null;
  if (raw === 'google_not_configured') return 'Google sign-in is not configured yet.';
  if (raw === 'google_cancelled') return 'Google sign-in was cancelled.';
  if (raw === 'missing_link') return 'That sign-in link is missing. Ask your admin for a fresh one.';
  return raw;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor">
      <path d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.3z" />
      <path d="M12 21.6c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3.1v2.6A9.6 9.6 0 0 0 12 21.6z" />
      <path d="M6.4 13.6a5.8 5.8 0 0 1 0-3.5V7.6H3.1a9.6 9.6 0 0 0 0 8.5l3.3-2.5z" />
      <path d="M12 6.1c1.5 0 2.8.5 3.8 1.4l2.8-2.8A9.5 9.5 0 0 0 12 2.2a9.6 9.6 0 0 0-8.9 5.4l3.3 2.6c.8-2.4 3-4.1 5.6-4.1z" />
    </svg>
  );
}

export function LoginForm({
  redirectTo = '/',
  tenantSlug,
  initialError,
}: {
  redirectTo?: string;
  tenantSlug?: string;
  initialError?: string | null;
}) {
  const router = useRouter();
  const { dict, locale } = useLocale();
  const t = dict.login;
  const isDanish = locale === 'da';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(friendlyError(initialError));
  const [isBusy, setIsBusy] = useState(false);
  const submitRef = useRef<HTMLButtonElement>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (isBusy) return;
    setError(null);
    setIsBusy(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, ...(tenantSlug ? { tenantSlug } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error ?? 'Sign in failed. Please try again.');
        setIsBusy(false);
        return;
      }
      router.replace(data.mustChangePassword ? '/account/password' : redirectTo);
      router.refresh();
    } catch {
      setError('We couldn’t reach the server. Check your connection and try again.');
      setIsBusy(false);
    }
  }

  async function handlePasskey() {
    if (isBusy) return;
    setError(null);
    setIsBusy(true);
    try {
      const optionsResponse = await fetch('/api/auth/passkey/login/options', { method: 'POST' });
      const options = await optionsResponse.json().catch(() => ({}));
      if (!optionsResponse.ok) throw new Error(options.error ?? 'Passkey sign-in is unavailable.');

      const assertion = await startAuthentication({ optionsJSON: options });
      const verifyResponse = await fetch('/api/auth/passkey/login/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response: assertion }),
      });
      const data = await verifyResponse.json().catch(() => ({}));
      if (!verifyResponse.ok) throw new Error(data.error ?? 'Passkey sign-in failed.');

      router.replace(data.redirectTo ?? redirectTo);
      router.refresh();
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      setError(
        name === 'NotAllowedError'
          ? 'Passkey sign-in was cancelled.'
          : err instanceof Error
            ? err.message
            : 'Passkey sign-in failed.',
      );
      setIsBusy(false);
    }
  }

  return (
    <div className="space-y-7">
      <form onSubmit={handleSubmit} className="space-y-5" aria-busy={isBusy}>
        <Field htmlFor="email" label={t.emailLabel}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="name@company.com"
            disabled={isBusy}
          />
        </Field>
        <Field htmlFor="password" label={t.passwordLabel}>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={t.passwordPlaceholder}
              className="pr-12"
              disabled={isBusy}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className="absolute right-1 top-1 flex h-8 w-9 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--bg-raised)] hover:text-[var(--text)]"
            >
              <span aria-hidden>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</span>
            </button>
          </div>
        </Field>
        {error ? <FormAlert tone="error">{error}</FormAlert> : null}
        <button
          ref={submitRef}
          type="submit"
          disabled={isBusy}
          aria-busy={isBusy}
          className={buttonClass('primary', 'md', 'min-h-11 w-full justify-between px-4')}
        >
          <span>{isBusy ? t.signingIn : t.signInCta}</span>
          {isBusy ? <Spinner /> : <ArrowRight size={16} aria-hidden />}
        </button>
      </form>

      <div className="flex items-center gap-3" aria-hidden>
        <span className="h-px flex-1 bg-[var(--line)]" />
        <span className="text-[11px] uppercase tracking-[0.08em] text-[var(--muted)]">{isDanish ? 'eller' : 'or'}</span>
        <span className="h-px flex-1 bg-[var(--line)]" />
      </div>

      <div className="grid gap-2.5">
        <button
          type="button"
          onClick={handlePasskey}
          disabled={isBusy}
          className={buttonClass('secondary', 'md', 'min-h-11 w-full justify-center gap-2')}
        >
          <Fingerprint size={16} aria-hidden />
          {isDanish ? 'Log ind med Touch ID' : 'Sign in with Touch ID'}
        </button>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- OAuth must be a full navigation */}
        <a
          href="/api/auth/google/start"
          className={buttonClass('secondary', 'md', 'min-h-11 w-full justify-center gap-2')}
        >
          <GoogleMark />
          {isDanish ? 'Fortsæt med Google' : 'Continue with Google'}
        </a>
      </div>
    </div>
  );
}
