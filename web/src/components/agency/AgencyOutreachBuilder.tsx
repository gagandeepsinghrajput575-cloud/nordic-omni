'use client';

import { useMemo, useState } from 'react';
import { Check, Copy, Link2, Send, Video } from 'lucide-react';
import { buttonClass, Textarea } from '@/components/ui/form';
import { appOrigin } from '@/lib/app-url';

interface DemoOption {
  id: string;
  name: string;
  slug: string;
}

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'oe')
    .replace(/å/g, 'aa')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * Agency quick outreach generator: turns company name + website + GBP + phone
 * into a ready-to-copy `/showcase/<slug>` link, video filename/URL, and Danish SMS.
 */
export function AgencyOutreachBuilder({ demos }: { demos: DemoOption[] }) {
  const [selectedTenantId, setSelectedTenantId] = useState<string>(demos[0]?.id ?? '');
  const [companyName, setCompanyName] = useState(demos[0]?.name ?? '');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [gbpUrl, setGbpUrl] = useState('');
  const [phone, setPhone] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  // One origin for every link: the same value the rest of the app uses.
  const origin = appOrigin();
  const [copiedField, setCopiedField] = useState<'link' | 'sms' | 'brief' | null>(null);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<string | null>(null);

  const selectedDemo = demos.find((d) => d.id === selectedTenantId) ?? null;
  const slug = selectedDemo && companyName.trim() === selectedDemo.name
    ? selectedDemo.slug
    : toSlug(companyName) || selectedDemo?.slug || 'demo-company';

  const showcaseLink = `${origin.replace(/\/$/, '')}/showcase/${slug}`;
  const expectedVideoFile = `${slug}.mp4`;

  const smsText = useMemo(() => {
    const label = companyName.trim() || 'jer';
    return `Hej ${label}, tak for snakken. Her er videoen og jeres AI-demo fra Scalix Elite: ${showcaseLink}`;
  }, [companyName, showcaseLink]);

  async function copy(text: string, field: 'link' | 'sms' | 'brief') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard blocked
    }
  }

  const canSend = Boolean(selectedDemo && selectedDemo.name === companyName.trim()
    && /^(?:[+]45)?[0-9]{8}$/.test(phone.replace(/[ -]/g, '')) && smsText.length <= 306 && !sending);

  async function sendSms() {
    if (!canSend) return;
    setSending(true);
    setSendResult(null);
    try {
      const res = await fetch('/api/telephony/sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId: selectedTenantId,
          recipient: phone.trim(),
          messageType: 'custom',
          body: smsText,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        simulated?: boolean;
        error?: string;
        record?: { carrier?: string };
      };
      if (!res.ok || !json.ok) {
        setSendResult(json.error || 'Could not dispatch SMS');
      } else {
        setSendResult(
          json.simulated
            ? 'Logged in preview mode (add TELNYX_API_KEY + TELNYX_CALLER_ID for live SMS)'
            : `Submitted via ${json.record?.carrier || 'Telnyx'}`,
        );
      }
    } catch {
      setSendResult('Network error sending SMS');
    } finally {
      setSending(false);
    }
  }

  const gptBrief = [
    `Company: ${companyName || '—'}`,
    `Slug: ${slug}`,
    `Showcase Link: ${showcaseLink}`,
    `Website: ${websiteUrl || '—'}`,
    `Google Business Profile: ${gbpUrl || '—'}`,
    `Video File / URL: ${videoUrl || expectedVideoFile}`,
    `Phone: ${phone || '—'}`,
  ].join('\n');

  return (
    <section className="card space-y-4 border border-[var(--line)] bg-[var(--panel)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-medium text-[var(--text-primary)]">
            Outreach Link, Video &amp; SMS Builder
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
            Paste prospect details to generate their `/showcase/&lt;slug&gt;` link, video filename, and Danish outreach SMS.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void copy(gptBrief, 'brief')}
          className={buttonClass('ghost', 'sm')}
        >
          {copiedField === 'brief' ? <Check size={13} /> : <Copy size={13} />}
          {copiedField === 'brief' ? 'Copied brief' : 'Copy GPT brief'}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {demos.length > 0 ? (
          <label className="space-y-1 text-[12px] text-[var(--text-secondary)]">
            <span>Demo workspace</span>
            <select
              className="input !min-h-[38px] text-[13px]"
              value={selectedTenantId}
              onChange={(e) => {
                const next = demos.find((d) => d.id === e.target.value);
                setSelectedTenantId(e.target.value);
                setPhone('');
                setWebsiteUrl('');
                setGbpUrl('');
                setVideoUrl('');
                setSendResult(null);
                if (next) setCompanyName(next.name);
              }}
            >
              {demos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} (/{d.slug})
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="space-y-1 text-[12px] text-[var(--text-secondary)]">
          <span>Company name</span>
          <input
            type="text"
            className="input !min-h-[38px] text-[13px]"
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="Heide Tag & Facade ApS"
          />
        </label>
        <label className="space-y-1 text-[12px] text-[var(--text-secondary)]">
          <span>Prospect phone (+45)</span>
          <input
            type="tel"
            className="input !min-h-[38px] text-[13px]"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+45 20 11 22 33"
          />
        </label>
        <label className="space-y-1 text-[12px] text-[var(--text-secondary)]">
          <span>Website URL</span>
          <input
            type="url"
            className="input !min-h-[38px] text-[13px]"
            value={websiteUrl}
            onChange={(e) => setWebsiteUrl(e.target.value)}
            placeholder="https://heidetag.dk"
          />
        </label>
        <label className="space-y-1 text-[12px] text-[var(--text-secondary)]">
          <span>Google Business Profile link</span>
          <input
            type="url"
            className="input !min-h-[38px] text-[13px]"
            value={gbpUrl}
            onChange={(e) => setGbpUrl(e.target.value)}
            placeholder="https://maps.app.goo.gl/..."
          />
        </label>
        <label className="space-y-1 text-[12px] text-[var(--text-secondary)]">
          <span>Video URL or file ({expectedVideoFile})</span>
          <input
            type="text"
            className="input !min-h-[38px] text-[13px]"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder={`https://cdn.../videos/${expectedVideoFile}`}
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3.5 py-2.5 text-[12.5px]">
        <div className="flex min-w-0 items-center gap-2">
          <Link2 size={14} className="shrink-0 text-[var(--accent-primary)]" />
          <span className="truncate font-mono text-[var(--text-primary)]">{showcaseLink}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[var(--text-muted)]">
            <Video size={12} /> {expectedVideoFile}
          </span>
          <button
            type="button"
            onClick={() => void copy(showcaseLink, 'link')}
            className={buttonClass('secondary', 'sm')}
          >
            {copiedField === 'link' ? <Check size={13} /> : <Copy size={13} />}
            {copiedField === 'link' ? 'Copied' : 'Copy link'}
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)]">
          <span>Personalized Danish SMS ({smsText.length} chars)</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void copy(smsText, 'sms')}
              className={buttonClass('ghost', 'sm')}
            >
              {copiedField === 'sms' ? <Check size={13} /> : <Copy size={13} />}
              {copiedField === 'sms' ? 'Copied SMS' : 'Copy SMS'}
            </button>
            <button
              type="button"
              disabled={!canSend}
              onClick={() => void sendSms()}
              className={buttonClass('primary', 'sm')}
            >
              <Send size={13} />
              {sending ? 'Sending…' : 'Send SMS'}
            </button>
          </div>
        </div>
        <Textarea readOnly rows={2} value={smsText} className="text-[12.5px]" />
        {sendResult ? (
          <p className="text-[12px] text-[var(--text-secondary)]" role="status">
            {sendResult}
          </p>
        ) : null}
      </div>
    </section>
  );
}
