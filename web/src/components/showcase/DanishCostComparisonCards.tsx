'use client';

import { ExternalLink } from 'lucide-react';
import { formatEur, OFFER_FULL_MONTHLY_EUR, OFFER_RECEPTIONIST_ONLY_EUR } from '@/lib/showcase/offer-pricing';

interface DanishCostComparisonCardsProps {
  language: 'da' | 'en';
  onDismiss?: () => void;
}

/**
 * Reframes Scalix Elite's monthly investment against typical Danish in-house
 * staffing and local-SEO agency costs, with verified external source links.
 */
export function DanishCostComparisonCards({ language, onDismiss }: DanishCostComparisonCardsProps) {
  const da = language === 'da';
  const t = (daText: string, enText: string) => (da ? daText : enText);

  const benchmarks = [
    {
      role: t('Fysisk receptionist / kontorassistent', 'In-house receptionist / office assistant'),
      marketCost: '24.000 – 42.600 kr./md',
      marketNote: t(
        'Typisk 24.000–33.000 kr./md i det private (Jobindex/HK) · op til ~42.600 kr./md inkl. pension (DST LONS20). Dækker typisk kun 8–16.',
        'Typically 24,000–33,000 DKK/mo private sector (Jobindex/HK) · up to ~42,600 DKK/mo incl. pension (DST LONS20). Daytime hours only.',
      ),
      ourCost: t(`${formatEur(OFFER_RECEPTIONIST_ONLY_EUR)}/md (kun receptionist) · ${formatEur(OFFER_FULL_MONTHLY_EUR)}/md (hele systemet)`, `€${OFFER_RECEPTIONIST_ONLY_EUR}/mo (receptionist only) · €${OFFER_FULL_MONTHLY_EUR}/mo (full system)`),
      sourceLabel: t('Jobindex Løntjek', 'Jobindex Salary Check'),
      sourceHref: 'https://www.jobindex.dk/tjek-din-loen/receptionist-kontorassistent',
    },
    {
      role: t('Traditionel lokal SEO / Google-profil hos bureau', 'Traditional local SEO / Google profile agency'),
      marketCost: '3.000 – 6.000 kr./md',
      marketNote: t(
        'Gennemsnitlig dansk bureauaftale ekskl. moms for løbende lokal optimering, billeder og opslag (ofte oveni telefon & tilbud).',
        'Typical Danish agency retainer ex. VAT for ongoing local optimization, photos, and posts (separate from calls & quoting).',
      ),
      ourCost: t('0 kr. ekstra ved 3 mdr. forud (inkl. i hele systemet)', '0 DKK extra with 3-month upfront plan (included)'),
      sourceLabel: t('Danmarks Statistik (LONS20)', 'Statistics Denmark (LONS20)'),
      sourceHref: 'https://www.dst.dk',
    },
  ];

  return (
    <section
      aria-label={t('Danske omkostningsrammer sammenlignet med Scalix Elite', 'Danish cost benchmarks vs Scalix Elite')}
      className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-medium text-[var(--text)]">
            {t('Hvad koster alternativerne i Danmark i dag?', 'What do the alternatives cost in Denmark today?')}
          </h3>
          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
            {t(
              'Nøgterne danske markedspriser med kilder, så du kan regne på det uden gætteri.',
              'Verified Danish market benchmarks with source links so you can check the math yourself.',
            )}
          </p>
        </div>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            className="text-[12px] text-[var(--text-muted)] underline-offset-4 hover:text-[var(--text)] hover:underline"
          >
            {t('Skjul', 'Hide')}
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {benchmarks.map((item) => (
          <div
            key={item.role}
            className="flex flex-col justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4"
          >
            <div className="space-y-1.5">
              <p className="text-[12px] font-medium text-[var(--text-secondary)]">{item.role}</p>
              <p className="font-mono text-[17px] font-semibold text-[var(--text)]">{item.marketCost}</p>
              <p className="text-[12px] leading-relaxed text-[var(--text-secondary)]">{item.marketNote}</p>
            </div>
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2.5">
              <p className="text-[12px] font-medium text-[var(--accent-primary)]">
                {t('Hos os:', 'With us:')} {item.ourCost}
              </p>
              <a
                href={item.sourceHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11.5px] text-[var(--text-muted)] underline underline-offset-4 hover:text-[var(--text)]"
              >
                <span>{t('Kilde:', 'Source:')} {item.sourceLabel}</span>
                <ExternalLink size={11} aria-hidden />
              </a>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
