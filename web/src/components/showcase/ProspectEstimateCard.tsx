'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/core';
import { buttonClass } from '@/components/ui/form';

export type EstimateMode = 'quotes' | 'calls';

interface ProspectEstimateCardProps {
  language: 'da' | 'en';
  initialMode?: EstimateMode;
  prefillCount?: number | null;
  prefillMinutes?: number | null;
  compact?: boolean;
}

export function ProspectEstimateCard({
  language,
  initialMode = 'quotes',
  prefillCount = null,
  prefillMinutes = null,
  compact = false,
}: ProspectEstimateCardProps) {
  const t = (da: string, en: string) => (language === 'da' ? da : en);
  const [mode, setMode] = useState<EstimateMode>(initialMode);
  const [countInput, setCountInput] = useState(prefillCount != null ? String(prefillCount) : '');
  const [minutesInput, setMinutesInput] = useState(prefillMinutes != null ? String(prefillMinutes) : '');
  const [jobInput, setJobInput] = useState('');
  const [marginInput, setMarginInput] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    if (prefillCount != null) setCountInput(String(prefillCount));
    if (prefillMinutes != null) setMinutesInput(String(prefillMinutes));
  }, [prefillCount, prefillMinutes]);

  const toNum = (raw: string) => (raw.trim() === '' ? NaN : Number(raw));
  const count = toNum(countInput);
  const minutes = toNum(minutesInput);
  const job = toNum(jobInput);
  const margin = toNum(marginInput);

  const valid = (value: number, max: number) => Number.isFinite(value) && value >= 0 && value <= max;
  const hoursPerWeek = valid(count, 10000) && valid(minutes, 1440) ? (count * minutes) / 60 : null;
  const hoursPerMonth = hoursPerWeek !== null ? hoursPerWeek * 4.33 : null;
  const gross = valid(job, 100000000) && valid(margin, 100) ? (job * margin) / 100 : null;
  const format = new Intl.NumberFormat(language === 'da' ? 'da-DK' : 'en-GB', { maximumFractionDigits: 1 });
  const formatDkk = new Intl.NumberFormat(language === 'da' ? 'da-DK' : 'en-GB', { maximumFractionDigits: 0 });

  function applyExample() {
    if (mode === 'quotes') {
      setCountInput('6');
      setMinutesInput('20');
    } else {
      setCountInput('12');
      setMinutesInput('8');
    }
  }

  function applyMarginExample() {
    setJobInput('25000');
    setMarginInput('30');
  }

  return (
    <Card className={compact ? 'space-y-3.5 p-3.5 sm:p-4' : 'space-y-4 p-4 sm:p-5'}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">
            {t('Regn på dine egne tal (estimat)', 'Estimate with your own numbers')}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {t(
              'Ret tallene frit. Vi skelner mellem sparet tid og mulig bruttofortjeneste — tallene er et estimat, ikke en garanti.',
              'Edit freely. Time saved and possible gross profit are shown separately — these are estimates, not guarantees.',
            )}
          </p>
        </div>
        <div
          role="tablist"
          aria-label={t('Vælg beregning', 'Choose workflow')}
          className="inline-flex rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'quotes'}
            onClick={() => setMode('quotes')}
            className={`min-h-[36px] rounded-md px-2.5 text-xs font-medium transition-colors ${
              mode === 'quotes'
                ? 'bg-[var(--panel)] text-[var(--text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            {t('Tilbud', 'Quotes')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'calls'}
            onClick={() => setMode('calls')}
            className={`min-h-[36px] rounded-md px-2.5 text-xs font-medium transition-colors ${
              mode === 'calls'
                ? 'bg-[var(--panel)] text-[var(--text)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text)]'
            }`}
          >
            {t('Opkald', 'Calls')}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t('Eksempler', 'Example presets')}>
        <button type="button" className={`${buttonClass('secondary', 'sm')} !min-h-[44px]`} onClick={applyExample}>
          {mode === 'quotes'
            ? t('Eksempel: 6 tilbud × 20 min', 'Example: 6 quotes × 20 min')
            : t('Eksempel: 12 opkald × 8 min', 'Example: 12 calls × 8 min')}
        </button>
        <button type="button" className={`${buttonClass('secondary', 'sm')} !min-h-[44px]`} onClick={applyMarginExample}>
          {t('Eksempel: 25.000 kr. × 30 %', 'Example: 25,000 DKK × 30%')}
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-xs font-medium">
          <span className="block text-[var(--text-secondary)]">
            {mode === 'quotes'
              ? t('Tilbud pr. uge', 'Quotes per week')
              : t('Opkald du ringer tilbage på pr. uge', 'Returned calls per week')}
          </span>
          <input
            type="number"
            min={0}
            max={10000}
            step="any"
            className="input !min-h-[44px] w-full tabular-nums"
            value={countInput}
            onChange={(event) => setCountInput(event.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs font-medium">
          <span className="block text-[var(--text-secondary)]">
            {mode === 'quotes'
              ? t('Minutter pr. tilbud', 'Minutes per quote')
              : t('Minutter pr. opkald', 'Minutes per call')}
          </span>
          <input
            type="number"
            min={0}
            max={1440}
            step="any"
            className="input !min-h-[44px] w-full tabular-nums"
            value={minutesInput}
            onChange={(event) => setMinutesInput(event.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs font-medium">
          <span className="block text-[var(--text-secondary)]">
            {t('Typisk opgaveværdi uden moms (kr., valgfrit)', 'Typical job value ex. VAT (DKK, optional)')}
          </span>
          <input
            type="number"
            min={0}
            max={100000000}
            step="any"
            className="input !min-h-[44px] w-full tabular-nums"
            value={jobInput}
            onChange={(event) => setJobInput(event.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs font-medium">
          <span className="block text-[var(--text-secondary)]">
            {t('Bruttomargin (%, valgfrit)', 'Gross margin (%, optional)')}
          </span>
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            className="input !min-h-[44px] w-full tabular-nums"
            value={marginInput}
            onChange={(event) => setMarginInput(event.target.value)}
          />
        </label>
      </div>

      <div className="space-y-1.5 rounded-xl bg-[var(--surface-raised)] p-3 text-sm" aria-live="polite">
        {hoursPerWeek !== null ? (
          <p className="tabular-nums">
            {t('Anslået tidsforbrug', 'Estimated time spent')} ·{' '}
            <strong>
              {format.format(hoursPerWeek)} {t('timer/uge', 'hrs/week')}
            </strong>{' '}
            <span className="text-xs text-[var(--text-secondary)]">
              ({t('ca.', 'approx.')} {format.format(hoursPerMonth ?? 0)} {t('timer/md.', 'hrs/mo')})
            </span>
          </p>
        ) : null}
        {gross !== null ? (
          <p className="tabular-nums">
            {t('Mulig bruttofortjeneste pr. vundet opgave', 'Possible gross profit per won job')} ·{' '}
            <strong>{formatDkk.format(gross)} kr.</strong>{' '}
            <span className="text-xs text-[var(--text-secondary)]">
              ({t('kun hvis opgaven vindes', 'only if won')})
            </span>
          </p>
        ) : null}
        {hoursPerWeek === null && gross === null ? (
          <p className="text-xs text-[var(--text-secondary)]">
            {t(
              'Udfyld antal og minutter ovenfor — eller tryk på et eksempel for at se regnestykket.',
              'Fill in count and minutes above — or tap an example to see the calculation.',
            )}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
