'use client';

import { useState } from 'react';
import { Plus, Ruler, Trash2 } from 'lucide-react';
import { Badge, Card, CardHeader } from '@/components/ui/core';

export interface QuotePreferenceItem {
  id: string;
  projectType: string;
  questions: string[];
}

export function QuotePreferencesPanel({
  initialPreferences,
  isDanish,
  tenantId,
}: {
  initialPreferences: QuotePreferenceItem[];
  isDanish: boolean;
  tenantId: string;
}) {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const [preferences, setPreferences] = useState<QuotePreferenceItem[]>(initialPreferences);
  const [projectType, setProjectType] = useState('');
  const [rawQuestions, setRawQuestions] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    const cleanType = projectType.trim();
    const questions = rawQuestions
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);

    if (cleanType.length < 2 || questions.length === 0) {
      setError(
        t(
          'Skriv både projekttype og mindst ét mål eller spørgsmål.',
          'Please enter both a project type and at least one measurement or question.',
        ),
      );
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/portal/quote-preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectType: cleanType, questions, tenantId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        preference?: QuotePreferenceItem;
        error?: string;
      };
      if (!res.ok || !data.preference) {
        throw new Error(data.error ?? t('Kunne ikke gemme', 'Could not save'));
      }
      setPreferences((curr) => [
        data.preference!,
        ...curr.filter((p) => p.projectType.toLowerCase() !== cleanType.toLowerCase()),
      ]);
      setProjectType('');
      setRawQuestions('');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Kunne ikke gemme', 'Could not save'));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setPreferences((curr) => curr.filter((p) => p.id !== id));
    await fetch(
      `/api/portal/quote-preferences?id=${encodeURIComponent(id)}&tenantId=${encodeURIComponent(tenantId)}`,
      { method: 'DELETE' },
    ).catch(() => {});
  }

  return (
    <Card>
      <CardHeader
        title={t('Tilbudsagent · Projekttyper & mål', 'Quote Agent · Project Types & Measurements')}
        hint={t(
          'Lær din tilbudsagent, hvilke mål den skal spørge om for hver projekttype — så husker den det automatisk fremover.',
          'Teach your Quote Agent what measurements or details to ask for on any project type — it learns and applies them automatically.',
        )}
        action={<Badge tone="accent">{preferences.length}</Badge>}
      />

      <form onSubmit={(e) => void handleAdd(e)} className="space-y-3 border-b border-[var(--line)] p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text)]">
              {t('Projekttype', 'Project type')}
            </label>
            <input
              type="text"
              value={projectType}
              onChange={(e) => setProjectType(e.target.value)}
              placeholder={t('F.eks. Solceller, Indkørsel, Træterrasse', 'e.g. Solar Panels, Driveway, Deck')}
              className="w-full rounded-xl border border-[var(--border-control)] bg-[var(--panel)] px-3 py-2 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent-primary)]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-[12px] font-medium text-[var(--text)]">
              {t('Hvad skal tilbudsagenten spørge om?', 'What should it ask / measure?')}
            </label>
            <input
              type="text"
              value={rawQuestions}
              onChange={(e) => setRawQuestions(e.target.value)}
              placeholder={t('F.eks. Antal m², taghældning, skygge', 'e.g. Roof angle, kW target, shading')}
              className="w-full rounded-xl border border-[var(--border-control)] bg-[var(--panel)] px-3 py-2 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent-primary)]"
            />
          </div>
        </div>

        {error ? <p className="text-[12px] text-[var(--danger)]">{error}</p> : null}

        <div className="flex items-center justify-between gap-3">
          <p className="text-[11.5px] text-[var(--text-muted)]">
            {t(
              'Tip: Adskil flere mål med komma — du kan også bare skrive det i AI-chatten.',
              'Tip: Separate multiple measurements with commas — or teach it directly in AI Chat.',
            )}
          </p>
          <button
            type="submit"
            disabled={saving}
            className="btn btn-accent inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-4 text-[12.5px] disabled:opacity-50"
          >
            <Plus size={14} aria-hidden />
            {saving ? t('Gemmer…', 'Saving…') : t('Lær tilbudsagent', 'Add to Quote Agent')}
          </button>
        </div>
      </form>

      {preferences.length === 0 ? (
        <p className="p-5 text-[13px] text-[var(--muted)]">
          {t(
            'Ingen brugerdefinerede projekttyper endnu. Tilføj én ovenfor, så spørger din tilbudsagent automatisk om de rigtige mål.',
            'No custom project types added yet. Add one above so your Quote Agent asks for your exact measurements automatically.',
          )}
        </p>
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {preferences.map((pref) => (
            <li key={pref.id} className="flex items-start justify-between gap-3 px-5 py-3.5">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text)]">
                  <Ruler size={13} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
                  {pref.projectType}
                </p>
                <p className="mt-1 text-[12px] leading-5 text-[var(--text-secondary)]">
                  {pref.questions.join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDelete(pref.id)}
                aria-label={t(`Fjern ${pref.projectType}`, `Remove ${pref.projectType}`)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-raised)] hover:text-[var(--danger)]"
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
