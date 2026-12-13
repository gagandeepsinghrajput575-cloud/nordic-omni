'use client';

import { useState } from 'react';
import { RotateCcw, Send } from 'lucide-react';
import { buttonClass } from '@/components/ui/form';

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

export function OwnerSimulator({
  tenantId,
  isDanish,
}: {
  tenantId: string;
  isDanish: boolean;
}) {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const presets = isDanish ? PRESETS_DA : PRESETS_EN;
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(next: string[]) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/api/portal/simulator', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, messages: next }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        analyses?: unknown[];
        error?: string;
      };
      if (!response.ok || !payload.analyses) {
        setError(payload.error ?? t('Simuleringen kunne ikke køre.', 'The simulation could not run.'));
        return;
      }
      setMessages(next);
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
    setError(null);
  }

  return (
    <section className="card flex flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
        <h2 className="text-[13.5px] font-medium text-[var(--text)]">
          {t('Skriv som en kunde', 'Type as a customer')}
        </h2>
        <button type="button" onClick={reset} className={buttonClass('ghost', 'sm', 'min-h-11')}>
          <RotateCcw size={14} aria-hidden />
          {t('Nulstil', 'Reset')}
        </button>
      </header>

      <div className="flex flex-wrap gap-x-3 gap-y-1 border-b border-[var(--line)] px-4 py-2.5">
        {presets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            disabled={busy}
            onClick={() => {
              setInput(preset.text);
              void run([...messages, preset.text]);
            }}
            className="text-[11.5px] text-[var(--text-secondary)] underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--text)] disabled:opacity-50"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="min-h-[240px] flex-1 space-y-2 overflow-y-auto px-4 py-3">
        {messages.length === 0 ? (
          <p className="py-10 text-center text-[12.5px] text-[var(--muted)]">
            {t('Vælg et eksempel eller skriv en besked.', 'Pick an example or type a message.')}
          </p>
        ) : (
          messages.map((message, index) => (
            <div key={`${index}-${message.slice(0, 12)}`} className="flex justify-end">
              <p className="max-w-[90%] rounded-xl rounded-br-sm bg-[var(--surface-raised)] px-3.5 py-2 text-[13px] leading-relaxed text-[var(--text)]">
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
            className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)] text-[var(--bg)] disabled:opacity-40"
            aria-label={t('Kør simulering', 'Run simulation')}
          >
            <Send size={16} aria-hidden />
          </button>
        </div>
      </footer>
    </section>
  );
}
