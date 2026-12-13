'use client';

import { useState } from 'react';
import { Check, Copy, Link2 } from 'lucide-react';
import { buttonClass } from '@/components/ui/form';

interface CopyVerifiedReconnectLinkButtonProps {
  tenantId: string;
  contactId: string;
  isDanish: boolean;
}

export function CopyVerifiedReconnectLinkButton({
  tenantId,
  contactId,
  isDanish,
}: CopyVerifiedReconnectLinkButtonProps) {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCopy() {
    if (loading) return;
    setLoading(true);
    setError(null);
    setCopied(false);

    try {
      const res = await fetch(
        `/api/tenants/${encodeURIComponent(tenantId)}/contacts/${encodeURIComponent(contactId)}/verify-link`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ttlSeconds: 24 * 3600 }),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok || typeof data.fullEmbedUrl !== 'string') {
        throw new Error(
          data?.error ||
            t('Kunne ikke oprette et bekræftet chatlink.', 'Could not create a verified chat link.'),
        );
      }

      const url = data.fullEmbedUrl as string;
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setFallbackUrl(null);
        window.setTimeout(() => setCopied(false), 3500);
      } catch {
        setFallbackUrl(url);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('Kunne ikke oprette et bekræftet chatlink.', 'Could not create a verified chat link.'),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="inline-flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={() => void handleCopy()}
        disabled={loading}
        className={buttonClass('secondary', 'sm', 'min-h-11')}
      >
        {copied ? <Check size={13} aria-hidden /> : <Link2 size={13} aria-hidden />}
        {loading
          ? t('Opretter link…', 'Creating link…')
          : copied
            ? t('Bekræftet link kopieret (24 t)', 'Verified link copied (24h)')
            : t('Kopiér bekræftet chatlink', 'Copy verified chat link')}
      </button>
      {fallbackUrl ? (
        <div className="flex w-full max-w-sm items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-raised)] px-2.5 py-1.5">
          <Copy size={12} className="shrink-0 text-[var(--muted)]" aria-hidden />
          <input
            type="text"
            readOnly
            value={fallbackUrl}
            onFocus={(e) => e.currentTarget.select()}
            aria-label={t('Bekræftet chatlink', 'Verified chat link')}
            className="w-full bg-transparent text-[11px] text-[var(--text)] focus:outline-none"
          />
        </div>
      ) : null}
      {error ? (
        <p className="text-[11px] text-[var(--danger)]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
