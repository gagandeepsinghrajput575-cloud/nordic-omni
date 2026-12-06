'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Copy, ExternalLink, Eye, Globe, Loader2, Play } from 'lucide-react';
import { buttonClass, Select, Textarea } from '@/components/ui/form';
import type { DemoMakerSiteResult } from '@/app/api/agency/demo-maker/route';

export function DemoMakerPanel() {
  const router = useRouter();
  const [urlsText, setUrlsText] = useState('');
  const [language, setLanguage] = useState<'da-DK' | 'en-US'>('da-DK');
  const [notes, setNotes] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<DemoMakerSiteResult[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [previewingId, setPreviewingId] = useState<string | null>(null);

  async function handleBuild(e: React.FormEvent) {
    e.preventDefault();
    const urls = urlsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (urls.length === 0) {
      setError('Paste at least one website URL.');
      return;
    }

    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/agency/demo-maker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urls: urls.slice(0, 10),
          language,
          notes: notes.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        results?: DemoMakerSiteResult[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || 'Could not build demos.');
        return;
      }
      setResults(data.results || []);
      setUrlsText('');
      router.refresh();
    } catch {
      setError('Network error while running demo swarm.');
    } finally {
      setRunning(false);
    }
  }

  async function copyText(key: string, text: string) {
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const value = text.startsWith('/') ? `${origin}${text}` : text;
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  async function openPreview(tenantId: string) {
    setPreviewingId(tenantId);
    try {
      const res = await fetch('/api/agency/preview-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId }),
      });
      if (res.ok) {
        window.location.href = '/portal';
      }
    } finally {
      setPreviewingId(null);
    }
  }

  return (
    <section className="card space-y-4 border border-[var(--line)] bg-[var(--panel)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Globe size={18} strokeWidth={1.5} className="text-[var(--accent-primary)]" aria-hidden />
          <div>
            <h2 className="text-[15px] font-medium text-[var(--text-primary)]">
              Demo Maker
            </h2>
            <p className="text-[12px] text-[var(--text-secondary)]">
              Paste one or more prospect websites — the swarm scrapes each site, extracts services &amp; contacts, and creates ready-to-pitch demos in parallel
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleBuild} className="space-y-3">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_220px]">
          <Textarea
            value={urlsText}
            onChange={(e) => setUrlsText(e.target.value)}
            rows={3}
            placeholder={'https://eksempel-vvs.dk\nhttps://eksempel-toemrer.dk'}
            aria-label="Prospect website URLs"
          />
          <div className="flex flex-col justify-between gap-2">
            <Select
              value={language}
              onChange={(e) => setLanguage(e.target.value === 'en-US' ? 'en-US' : 'da-DK')}
              aria-label="Default demo language"
            >
              <option value="da-DK">Dansk (da-DK)</option>
              <option value="en-US">English (en-US)</option>
            </Select>
            <button
              type="submit"
              disabled={running}
              className={buttonClass('primary', 'md', 'w-full justify-center')}
            >
              {running ? (
                <>
                  <Loader2 size={15} className="animate-spin" aria-hidden />
                  Running swarm…
                </>
              ) : (
                <>
                  <Play size={14} aria-hidden />
                  Build Demos
                </>
              )}
            </button>
          </div>
        </div>

        <details className="text-[12px] text-[var(--text-muted)]">
          <summary className="cursor-pointer select-none hover:text-[var(--text-primary)]">
            Optional extra notes for all sites
          </summary>
          <div className="mt-2">
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Service area, guarantees, opening hours, or special instructions…"
            />
          </div>
        </details>

        {error ? (
          <p className="text-[12px] font-medium text-[var(--danger)]" role="alert">
            {error}
          </p>
        ) : null}
      </form>

      {results.length > 0 ? (
        <div className="space-y-2 border-t border-[var(--line)] pt-4">
          <p className="text-[12px] font-medium text-[var(--text-secondary)]">
            Swarm results ({results.filter((r) => r.ok).length}/{results.length} ready)
          </p>
          <div className="space-y-2">
            {results.map((item) => (
              <div
                key={`${item.url}-${item.slug ?? 'err'}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3 text-[12px]"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-[var(--text-primary)]">
                    {item.name || item.url}
                  </p>
                  {item.ok ? (
                    <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                      /{item.slug} · {item.knowledgeCount ?? 0} info items · login: {item.loginEmail} / {item.loginPassword}
                      {item.warning ? ` · note: ${item.warning}` : ''}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-[var(--danger)]">
                      {item.error || 'Failed'}
                    </p>
                  )}
                </div>

                {item.ok && item.tenantId && item.showcaseUrl ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyText(`sc-${item.tenantId}`, item.showcaseUrl!)}
                      className={buttonClass('ghost', 'sm')}
                    >
                      {copiedKey === `sc-${item.tenantId}` ? <Check size={13} /> : <Copy size={13} />}
                      Copy Demo Link
                    </button>
                    <Link
                      href={item.showcaseUrl}
                      target="_blank"
                      className={buttonClass('ghost', 'sm')}
                    >
                      Showcase
                      <ExternalLink size={13} />
                    </Link>
                    <button
                      type="button"
                      onClick={() => openPreview(item.tenantId!)}
                      disabled={previewingId === item.tenantId}
                      className={buttonClass('ghost', 'sm')}
                    >
                      <Eye size={13} />
                      {previewingId === item.tenantId ? 'Opening…' : 'Preview App'}
                    </button>
                    <Link
                      href={`/agency/clients/${item.tenantId}`}
                      className={buttonClass('primary', 'sm')}
                    >
                      Open
                    </Link>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
