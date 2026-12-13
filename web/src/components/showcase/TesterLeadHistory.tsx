'use client';

import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { buttonClass } from '@/components/ui/form';

type TesterLead = {
  id: string;
  number: number;
  setup: { mode: string; answers: string[] } | null;
  text_history: { role: 'user' | 'assistant'; text: string }[];
  voice_summary: { items?: { label: string; evidence?: string }[] } | null;
};

export function TesterLeadHistory({ slug, token, isDanish, onNewLead }: {
  slug: string;
  token: string;
  isDanish: boolean;
  onNewLead: () => void;
}) {
  const t = (da: string, en: string) => isDanish ? da : en;
  const [open, setOpen] = useState(false);
  const [leads, setLeads] = useState<TesterLead[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState(false);
  const endpoint = `/api/showcases/tester-leads?slug=${encodeURIComponent(slug)}`;

  useEffect(() => {
    if (!open || creating) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch(endpoint, {
          headers: { 'x-prospect-token': token },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (!response.ok) throw new Error('Could not load Tester Leads');
        const data = await response.json() as { leads: TesterLead[] };
        if (active) { setLeads(data.leads); setFailed(false); }
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) timer = setTimeout(refresh, 5000);
      }
    }
    void refresh();
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [endpoint, token, open, creating]);

  async function createLead() {
    setCreating(true);
    setFailed(false);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'x-prospect-token': token },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error('Could not create Tester Lead');
      const data = await response.json() as { leads: TesterLead[] };
      setLeads(data.leads);
      setOpen(true);
      onNewLead();
    } catch {
      setFailed(true);
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-[var(--line)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" aria-expanded={open} className={buttonClass('secondary', 'sm', 'min-h-11')}
          onClick={() => setOpen((value) => !value)}>
          {open ? t('Skjul testhistorik', 'Hide test history') : t('Se Tester Leads', 'View Tester Leads')}
        </button>
        <button type="button" disabled={creating || (leads?.length ?? 0) >= 20}
          className={buttonClass('ghost', 'sm', 'min-h-11')} onClick={() => void createLead()}>
          <Plus size={15} aria-hidden />
          {creating ? t('Opretter…', 'Creating…') : t('Ny Tester Lead', 'New Tester Lead')}
        </button>
      </div>
      <p className="text-xs leading-5 text-[var(--text-secondary)]">
        {t('Brug eksempeldata. Testbeskeder og opkaldsresumeer gemmes her til sammenligning.',
          'Use sample details. Test messages and call summaries are kept here for comparison.')}
      </p>
      {failed && leads === null && <p role="status" className="text-sm">{t('Testhistorikken er ikke tilgængelig lige nu.', 'Test history is temporarily unavailable.')}</p>}
      {failed && leads !== null && <p role="status" className="text-xs text-[var(--muted)]">{t('Viser senest indlæste testhistorik — opdaterer igen om lidt.', 'Showing last loaded test history — retrying refresh shortly.')}</p>}
      {open && !failed && leads === null && <p role="status" className="text-sm">{t('Indlæser…', 'Loading…')}</p>}
      {open && leads?.length === 0 && <p className="text-sm">{t('Start en test for at oprette Tester Lead 1.', 'Start a test to create Tester Lead 1.')}</p>}
      {open && !!leads?.length && (
        <div className="grid gap-3 sm:grid-cols-2">
          {leads.map((lead, index) => (
            <details key={lead.id} className="min-w-0 space-y-2 rounded-lg border border-[var(--line)] p-3">
              <summary className="cursor-pointer text-sm font-medium">
                Tester Lead {lead.number}{index === 0 && <span className="ml-2 text-xs text-[var(--muted)]">{t('Aktiv', 'Active')}</span>}
              </summary>
              <p className="text-xs text-[var(--muted)]">
                {lead.setup?.mode === 'custom_setup' ? t('Med dine regler', 'With your rules')
                  : lead.setup ? t('Kun hjemmesidedata', 'Website information only')
                  : t('Klar til test', 'Ready to test')}
              </p>
              {!!lead.setup?.answers.length && (
                <ul className="list-disc space-y-1 break-words pl-4 text-xs text-[var(--text-secondary)]">
                  {lead.setup.answers.map((answer, i) => <li key={i}>{answer}</li>)}
                </ul>
              )}
              {!!lead.voice_summary?.items?.length && (
                <ul className="space-y-1 text-xs">
                  {lead.voice_summary.items.map((fact, i) => (
                    <li key={i}>{fact.label}{fact.evidence ? ` · ${fact.evidence}` : ''}</li>
                  ))}
                </ul>
              )}
              {lead.text_history.length ? (
                <ol className="max-h-64 space-y-2 overflow-y-auto text-sm">
                  {lead.text_history.map((message, i) => (
                    <li key={i} className="whitespace-pre-wrap break-words">
                      <strong className="block text-xs">{message.role === 'user' ? t('Kunde', 'Customer') : t('Receptionist', 'Receptionist')}</strong>
                      {message.text}
                    </li>
                  ))}
                </ol>
              ) : <p className="text-xs text-[var(--muted)]">{t('Ingen testbeskeder endnu.', 'No test messages yet.')}</p>}
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
