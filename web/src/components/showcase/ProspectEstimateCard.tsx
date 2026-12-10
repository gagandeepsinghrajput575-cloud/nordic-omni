'use client';

import { useState } from 'react';
import { Card } from '@/components/ui/core';

export function ProspectEstimateCard({ language }: { language: 'da' | 'en' }) {
  const t = (da: string, en: string) => language === 'da' ? da : en;
  const [inputs, setInputs] = useState(['', '', '', '']);
  const [quotes, minutes, job, margin] = inputs.map((value) => value.trim() === '' ? NaN : Number(value));
  const valid = (value: number, max: number) => Number.isFinite(value) && value >= 0 && value <= max;
  const hours = valid(quotes, 10000) && valid(minutes, 1440) ? quotes * minutes / 60 : null;
  const gross = valid(job, 100000000) && valid(margin, 100) ? job * margin / 100 : null;
  const format = new Intl.NumberFormat(language === 'da' ? 'da-DK' : 'en-GB', { maximumFractionDigits: 2 });
  const fields = [
    { label: t('Tilbud pr. uge', 'Quotes per week'), max: 10000 },
    { label: t('Anslåede minutter sparet pr. tilbud', 'Estimated minutes saved per quote'), max: 1440 },
    { label: t('Opgaveværdi uden moms (DKK)', 'Job value before VAT (DKK)'), max: 100000000 },
    { label: t('Bruttomargin (%)', 'Gross margin (%)'), max: 100 },
  ];

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div>
        <h2 className="font-semibold">{t('Regn på dine egne tal', 'Try your own numbers')}</h2>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          {t('Se et eksempel på tidsbesparelse og bruttofortjeneste ud fra dine antagelser.', 'Estimate time savings and gross profit using your own assumptions.')}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map(({ label, max }, index) => (
          <label key={index} className="space-y-1 text-sm">
            <span className="block">{label}</span>
            <input type="number" min={0} max={max} step="any" className="input min-h-11 w-full" value={inputs[index]}
              onChange={(event) => setInputs((previous) => previous.map((value, position) => position === index ? event.target.value : value))} />
          </label>
        ))}
      </div>
      <div className="space-y-1 rounded-xl bg-[var(--surface-raised)] p-3 text-sm" aria-live="polite">
        {hours !== null && <p>{t('Anslået tid sparet pr. uge', 'Estimated time saved per week')} · <strong>{format.format(hours)} {t('timer', 'hours')}</strong></p>}
        {gross !== null && <p>{t('Bruttofortjeneste, hvis du vinder opgaven', 'Gross profit if you win the job')} · <strong>{format.format(gross)} DKK</strong></p>}
        {hours === null && gross === null && <p>{t('Udfyld to felter i samme beregning.', 'Fill in both fields for either estimate.')}</p>}
      </div>
    </Card>
  );
}
