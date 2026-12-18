'use client';

import { ArrowRight, Check, Sparkles } from 'lucide-react';
import {
  formatEur,
  OFFER_FULL_MONTHLY_EUR,
  OFFER_PREPAID_3M_EUR,
  OFFER_PREPAID_MONTHLY_EUR,
  OFFER_RECEPTIONIST_ONLY_EUR,
} from '@/lib/showcase/offer-pricing';

interface DownsellFeatureCardsProps {
  language: 'da' | 'en';
  disabled?: boolean;
  onSelect: (message: string) => void;
  onDismiss?: () => void;
}

/**
 * Tactile feature-value comparison cards displayed when a prospect asks for
 * a smaller scope or budget option, quoting exclusively in Danish kroner.
 */
export function DownsellFeatureCards({
  language,
  disabled = false,
  onSelect,
  onDismiss,
}: DownsellFeatureCardsProps) {
  const da = language === 'da';
  const t = (daText: string, enText: string) => (da ? daText : enText);

  const plans = [
    {
      id: 'receptionist',
      badge: t('Mindre startpakke', 'Starter tier'),
      title: t('Kun AI-receptionist', 'AI Receptionist Only'),
      price: `${formatEur(OFFER_RECEPTIONIST_ONLY_EUR)}/md`,
      sub: t('0 kr. opstart · ingen binding', '0 DKK setup · no lock-in'),
      math: t('Spar ~4–6 timer/uge på telefon & tilbagekald', 'Save ~4–6 hrs/wk on calls & callbacks'),
      points: [
        t('Svarer på +45 på dansk og engelsk døgnet rundt', 'Answers +45 calls in Danish and English 24/7'),
        t('Kvalificerer opgaven og stopper unødvendige køreture', 'Screens jobs and stops wasted site drives'),
        t('Al telefoni- & SMS-forbrug inkluderet', 'All telephony & SMS usage included'),
      ],
      prompt: t(
        `Jeg vil starte med AI-receptionisten alene til ${formatEur(OFFER_RECEPTIONIST_ONLY_EUR)}/md — hvad er næste skridt?`,
        `I want to start with the AI Receptionist Only tier at €${OFFER_RECEPTIONIST_ONLY_EUR}/mo — what is the next step?`,
      ),
      recommended: false,
    },
    {
      id: 'full_monthly',
      badge: t('Hele systemet', 'Full system'),
      title: t('Receptionist + Tilbudsflow', 'Receptionist + Quoting'),
      price: `${formatEur(OFFER_FULL_MONTHLY_EUR)}/md`,
      sub: t('0 kr. opstart · opstart inden for 2 dage', '0 DKK setup · live within 2 days'),
      math: t('Spar ~6–10 aftentimer/uge på tilbud & telefon', 'Save ~6–10 evening hrs/wk on quotes & calls'),
      points: [
        t('Alt i AI-receptionisten inkl. AI-knap i appen', 'Everything in AI Receptionist + in-app toggle'),
        t('Indtaling/noter → færdig moms-PDF & dansk bogføring', 'Voice/notes → ready VAT PDF & Danish accounting export'),
        t('Ret priser med ord eller direkte i PDF’en', 'Edit prices by voice/text or directly in the PDF'),
      ],
      prompt: t(
        `Hele systemet til ${formatEur(OFFER_FULL_MONTHLY_EUR)}/md måned-for-måned giver bedst mening for mig.`,
        `The full system at €${OFFER_FULL_MONTHLY_EUR}/mo month-to-month makes the most sense for me.`,
      ),
      recommended: false,
    },
    {
      id: 'three_month',
      badge: t('Anbefalet · Inkl. gratis GBP', 'Recommended · Free GBP'),
      title: t('3 mdr. forud + Google-vækst', '3 Months Upfront + Google'),
      price: formatEur(OFFER_PREPAID_3M_EUR),
      sub: t(`Svarer til ${formatEur(OFFER_PREPAID_MONTHLY_EUR)}/md · express-opstart på 3–4 timer`, `€${OFFER_PREPAID_MONTHLY_EUR}/mo · express 3–4 hr go-live`),
      math: t('Gratis Google Business Profile + hurtigst live', 'Free Google Business Profile + fastest launch'),
      points: [
        t('Alt i hele systemet uden ekstra AI-/SMS-regninger', 'Full system with all AI & SMS costs included'),
        t('Gratis Google Business Profile-styring (60–90 dages optimering)', 'Free Google Business Profile management (60–90 day optimization)'),
        t('Auto-anmeldelseslink efter afsluttede opgaver', 'Auto-copy Google review link after finished jobs'),
      ],
      prompt: t(
        `Jeg vil gerne tage 3-måneders pakken til ${formatEur(OFFER_PREPAID_3M_EUR)} så Google Business Profile og express-opstart kommer med.`,
        `I want the 3-month upfront plan at €${OFFER_PREPAID_3M_EUR} so Google Business Profile and express setup are included.`,
      ),
      recommended: true,
    },
  ];

  return (
    <section
      aria-label={t('Sammenlign pakker og fordele', 'Compare plans and benefits')}
      className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[14px] font-medium text-[var(--text)]">
            {t('Vælg præcis det niveau, der betaler sig hurtigst for jer', 'Pick the exact scope that pays back fastest for you')}
          </h3>
          <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
            {t(
              'Alle priser er i danske kroner inkl. al AI-, tale- og SMS-forbrug — 0 kr. i opstart.',
              'All prices in DKK with all AI, voice, and SMS usage included — 0 DKK setup fee.',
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

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {plans.map((plan) => (
          <button
            key={plan.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(plan.prompt)}
            className={`group flex flex-col justify-between rounded-xl border p-4 text-left transition-colors disabled:opacity-50 ${
              plan.recommended
                ? 'border-[var(--accent-line)] bg-[var(--accent-soft)] hover:border-[var(--accent-primary)]'
                : 'border-[var(--line)] bg-[var(--surface-raised)] hover:border-[var(--border-control)]'
            }`}
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    plan.recommended
                      ? 'bg-[var(--accent-primary)] text-white'
                      : 'border border-[var(--border-subtle)] bg-[var(--panel)] text-[var(--text-secondary)]'
                  }`}
                >
                  {plan.recommended ? <Sparkles size={11} aria-hidden /> : null}
                  {plan.badge}
                </span>
              </div>

              <div>
                <p className="text-[14px] font-semibold text-[var(--text)]">{plan.title}</p>
                <p className="mt-1 font-mono text-[18px] font-semibold tracking-tight text-[var(--text)]">
                  {plan.price}
                </p>
                <p className="text-[11.5px] text-[var(--text-secondary)]">{plan.sub}</p>
              </div>

              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--accent-primary)]">
                {plan.math}
              </div>

              <ul className="space-y-1.5 pt-1 text-[12px] text-[var(--text-secondary)]">
                {plan.points.map((point) => (
                  <li key={point} className="flex items-start gap-1.5">
                    <Check size={13} strokeWidth={2} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[12px] font-medium text-[var(--text)] group-hover:text-[var(--accent-primary)]">
              <span>{t('Vælg denne løsning', 'Select this option')}</span>
              <ArrowRight size={14} strokeWidth={1.75} aria-hidden />
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
