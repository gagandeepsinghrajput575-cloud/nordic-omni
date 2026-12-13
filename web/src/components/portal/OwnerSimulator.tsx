'use client';

import { useMemo, useState } from 'react';
import { RotateCcw, Send } from 'lucide-react';
import { buttonClass } from '@/components/ui/form';
import { formatDkk } from '@/lib/i18n/format';

interface SimulationAnalysis {
  index: number;
  text: string;
  language: 'da' | 'en';
  escalation: { reason: string; urgency: number; briefing: string } | null;
  scopePatch: Record<string, unknown>;
  refusals: string[];
  currentScope: Record<string, unknown>;
  effectiveSquareMeters: number | null;
  estimatePreview: { service: string; minimum: number; maximum: number } | null;
  estimateSkippedReason: string | null;
  acceptanceIntent: boolean;
  visitIntent: boolean;
  savedFacts: string[];
}

interface CatalogOption {
  id: string;
  service: string;
}

const PRESETS_DA = [
  { label: 'Badeværelse med rettelse', text: 'Hej, vi skal renovere et badeværelse på 8 m² i 2600 Glostrup. Jeg målte igen: det er faktisk 6 m². Vi vil ikke oplyse budget.' },
  { label: 'Tag: to arealer', text: 'Tagfladen er 140 m² og grundplanen er 121 m²' },
  { label: 'Akut: gaslugt', text: 'Der lugter af gas i kælderen!' },
  { label: 'Prisjæger', text: 'Hvad koster et nyt tag? Jeg vil gerne have en fast pris.' },
];
const PRESETS_EN = [
  { label: 'Bathroom correction', text: 'We want to renovate a bathroom of 8 m² in 2600 Glostrup. I measured again: it is actually 6 m². We would rather not share a budget.' },
  { label: 'Roof: two areas', text: 'The sloped roof is 140 m² and the house footprint is 121 m²' },
  { label: 'Emergency: gas smell', text: 'There is a smell of gas in the basement!' },
  { label: 'Price shopper', text: 'What does a new roof cost? I want a fixed price.' },
];

const TAB_LABELS = {
  da: { heard: 'Hørte', saved: 'Gemte', would: 'Ville gøre', why: 'Hvorfor' },
  en: { heard: 'Heard', saved: 'Saved', would: 'Would do', why: 'Why' },
} as const;

type TabKey = 'heard' | 'saved' | 'would' | 'why';

export function OwnerSimulator({
  tenantId,
  isDanish,
  catalog,
}: {
  tenantId: string;
  isDanish: boolean;
  catalog: CatalogOption[];
}) {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const presets = isDanish ? PRESETS_DA : PRESETS_EN;
  const labels = isDanish ? TAB_LABELS.da : TAB_LABELS.en;
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<string[]>([]);
  const [analyses, setAnalyses] = useState<SimulationAnalysis[]>([]);
  const [catalogItemId, setCatalogItemId] = useState(catalog[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('heard');

  const latest = analyses.at(-1) ?? null;
  const selectedService = useMemo(
    () => catalog.find((item) => item.id === catalogItemId)?.service ?? '',
    [catalog, catalogItemId],
  );

  async function run(next: string[]) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/portal/simulator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, messages: next, catalogItemId: catalogItemId || null }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        analyses?: SimulationAnalysis[];
        error?: string;
      };
      if (!response.ok || !payload.analyses) {
        setError(payload.error ?? t('Simuleringen kunne ikke køre.', 'The simulation could not run.'));
        return;
      }
      setMessages(next);
      setAnalyses(payload.analyses);
    } catch {
      setError(t('Kunne ikke nå serveren.', 'Could not reach the server.'));
    } finally {
      setBusy(false);
    }
  }

  function send() {
    const text = input.trim();
    if (!text || busy) return;
    setInput('');
    void run([...messages, text]);
  }

  function reset() {
    setMessages([]);
    setAnalyses([]);
    setError(null);
    setTab('heard');
  }

  const dkk = (value: number) => formatDkk(Math.round(value), isDanish ? 'da' : 'en');

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_1fr]">
      <section className="card flex flex-col overflow-hidden">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-3.5">
          <div>
            <p className="text-[13.5px] font-semibold text-[var(--text)]">
              {t('Skriv som en kunde', 'Type as a customer')}
            </p>
            <p className="text-[11.5px] text-[var(--muted)]">
              {t('Intet gemmes, ringes op eller sendes.', 'Nothing is saved, called or sent.')}
            </p>
          </div>
          <button type="button" onClick={reset} className={buttonClass('ghost', 'sm', 'min-h-11')}>
            <RotateCcw size={14} aria-hidden />
            {t('Nulstil', 'Reset')}
          </button>
        </header>

        <div className="flex flex-wrap gap-1.5 border-b border-[var(--line)] px-5 py-3">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={busy}
              onClick={() => {
                setInput(preset.text);
                void run([...messages, preset.text]);
              }}
              className="pill hover:text-[var(--text)] disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="min-h-[240px] flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
          {messages.length === 0 ? (
            <p className="py-10 text-center text-[12.5px] text-[var(--muted)]">
              {t(
                'Vælg et eksempel eller skriv en besked. Du ser beslutningerne til højre.',
                'Pick an example or type a message. You see the decisions on the right.',
              )}
            </p>
          ) : (
            messages.map((message, index) => (
              <div key={`${index}-${message.slice(0, 12)}`} className="flex justify-end">
                <p className="max-w-[90%] rounded-2xl rounded-br-sm border border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 py-2.5 text-[13px] leading-relaxed text-[var(--text)]">
                  {message}
                </p>
              </div>
            ))
          )}
        </div>

        <footer className="border-t border-[var(--line)] p-3">
          {error ? <p className="mb-2 text-[12px] text-[var(--danger)]" role="alert">{error}</p> : null}
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              maxLength={1000}
              value={input}
              disabled={busy}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  send();
                }
              }}
              placeholder={t('Fx: Vi skal have lavet et nyt badeværelse på 8 m² i 2600…', 'e.g. We need a new 8 m² bathroom in 2600…')}
              aria-label={t('Testbesked', 'Test message')}
              className="input max-h-28 min-h-[44px] flex-1 resize-none py-2.5 text-[13px]"
            />
            <button
              type="button"
              onClick={send}
              disabled={busy || !input.trim()}
              className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl bg-[var(--accent-primary)] text-[var(--bg)] disabled:opacity-40"
              aria-label={t('Kør simulering', 'Run simulation')}
            >
              <Send size={16} aria-hidden />
            </button>
          </div>
        </footer>
      </section>
      <section className="card flex flex-col overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-5 py-3.5">
          <div>
            <p className="text-[13.5px] font-semibold text-[var(--text)]">
              {t('Hvad receptionisten gør', 'What the receptionist does')}
            </p>
            <p className="text-[11.5px] text-[var(--muted)]">
              {t(
                'Beslutninger er deterministiske. Den præcise formulering kan variere.',
                'Decisions are deterministic. Exact wording may vary.',
              )}
            </p>
          </div>
          <label className="flex items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
            {t('Ydelse', 'Service')}
            <select
              value={catalogItemId}
              onChange={(event) => setCatalogItemId(event.target.value)}
              className="select w-auto max-w-[180px] py-1 text-[11.5px]"
              aria-label={t('Vælg ydelse til prisforslag', 'Choose a service for the price preview')}
            >
              <option value="">{t('Ingen valgt', 'None selected')}</option>
              {catalog.map((item) => (
                <option key={item.id} value={item.id}>{item.service}</option>
              ))}
            </select>
          </label>
        </header>

        <div role="tablist" className="flex flex-wrap gap-1 border-b border-[var(--line)] px-3 py-2">
          {(['heard', 'saved', 'would', 'why'] as const).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`min-h-[36px] rounded-lg px-3 text-[12px] font-medium transition-colors ${
                tab === key
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {labels[key]}
            </button>
          ))}
        </div>

        <div className="flex-1 space-y-3 p-5 text-[12.5px]">
          {!latest ? (
            <p className="py-8 text-center text-[var(--muted)]">
              {t('Kør en besked for at se analysen.', 'Run a message to see the analysis.')}
            </p>
          ) : null}
          {latest && tab === 'heard' ? (
            <>
              <p className="text-[var(--text-secondary)]">
                {t('Sprog opfanget:', 'Language detected:')}{' '}
                <strong className="text-[var(--text)]">{latest.language === 'da' ? 'Dansk (da)' : 'English (en)'}</strong>
              </p>
              {Object.keys(latest.scopePatch).length === 0 ? (
                <p className="text-[var(--muted)]">{t('Ingen nye oplysninger i denne besked.', 'No new facts in this message.')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {Object.entries(latest.scopePatch).map(([key, value]) => (
                    <li key={key} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-2">
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">{key}</span>
                      <span className="truncate text-[var(--text)]">{String(value)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : null}

          {latest && tab === 'saved' ? (
            latest.savedFacts.length === 0 ? (
              <p className="text-[var(--muted)]">{t('Intet gemt endnu.', 'Nothing saved yet.')}</p>
            ) : (
              <>
                <ul className="space-y-1.5">
                  {latest.savedFacts.map((fact) => (
                    <li key={fact} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-2 text-[var(--text)]">
                      {fact}
                    </li>
                  ))}
                </ul>
                {latest.refusals.length > 0 ? (
                  <p className="rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-2 text-[var(--accent-primary)]">
                    {t('Spørg ikke igen om:', 'Never ask again about:')} {latest.refusals.join(', ')}
                  </p>
                ) : null}
              </>
            )
          ) : null}

          {latest && tab === 'would' ? (
            <>
              {latest.escalation ? (
                <p className="rounded-lg border border-[var(--danger-line)] bg-[var(--danger-soft)] px-3 py-2 text-[var(--danger)]">
                  {t('Eskalering', 'Escalation')}: {latest.escalation.reason} · {t('prioritet', 'priority')} {latest.escalation.urgency}
                </p>
              ) : (
                <p className="text-[var(--text-secondary)]">{t('Ingen akut eskalering.', 'No emergency escalation.')}</p>
              )}
              {latest.estimatePreview ? (
                <div className="rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-2.5">
                  <p className="font-semibold text-[var(--accent-primary)]">{latest.estimatePreview.service}</p>
                  <p className="mt-0.5 text-[14px] tabular-nums text-[var(--text)]">
                    {dkk(latest.estimatePreview.minimum)} – {dkk(latest.estimatePreview.maximum)} DKK
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[var(--text-secondary)]">
                    {t('Uforpligtende indikation inkl. 25 % moms. Ikke et tilbud.', 'Non-binding indication incl. 25% VAT. Not an offer.')}
                  </p>
                </div>
              ) : latest.estimateSkippedReason ? (
                <p className="text-[var(--text-secondary)]">{latest.estimateSkippedReason}</p>
              ) : null}
              <p className="text-[var(--text-secondary)]">
                {latest.visitIntent
                  ? t('Kunden nævner besigtigelse → der kan oprettes en anmodning (aldrig en bekræftet tid).', 'Customer mentions a visit → a request may be recorded (never a confirmed time).')
                  : t('Ingen besigtigelse nævnt.', 'No visit mentioned.')}
              </p>
              {latest.acceptanceIntent ? (
                <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-2 text-[var(--text)]">
                  {t('Kunden accepterer → AI svarer altid, at det ikke er bindende.', 'Customer accepts → the AI always states it is non-binding.')}
                </p>
              ) : null}
            </>
          ) : null}

          {latest && tab === 'why' ? (
            <ul className="space-y-1.5 text-[var(--text-secondary)]">
              {latest.escalation ? (
                <li>• {t('Akut/kriseord fundet i beskeden → eskalering før alt andet.', 'Emergency wording found → escalation before anything else.')}</li>
              ) : null}
              {Object.keys(latest.scopePatch).map((key) => (
                <li key={key}>• {t('Struktur aflæst:', 'Structured fact read:')} {key}</li>
              ))}
              {latest.refusals.map((refusal) => (
                <li key={refusal}>• {t('Fravalg registreret og husket:', 'Refusal recorded and remembered:')} {refusal}</li>
              ))}
              {latest.effectiveSquareMeters !== null ? (
                <li>• {t('Aktuelt areal til beregning:', 'Current area used for math:')} {latest.effectiveSquareMeters} m²</li>
              ) : null}
              <li>• {t('Ingen pris skrives af AI’en selv; kun katalog/beregner.', 'The AI never writes a price itself; only catalog/engine.')}</li>
            </ul>
          ) : null}
        </div>
      </section>
    </div>
  );
}
