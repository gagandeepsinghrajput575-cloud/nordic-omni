'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Card } from '@/components/ui/core';
import { buttonClass } from '@/components/ui/form';
import { useFocusTrap } from '@/components/ui/overlay';

export interface OwnerStoryPlayerProps {
  tenantName: string;
  isDanish: boolean;
  onClose: () => void;
  onTryWithOwnBusiness: () => void;
  onSwitchToCustomer?: () => void;
}

const STEP_SECONDS = 18;
const CONTROL = 'min-h-11 rounded-lg border border-[var(--line)] px-3 text-sm font-medium hover:bg-[var(--surface-raised)] disabled:opacity-50';
const PRIMARY = buttonClass('primary', 'md', 'min-h-11');

export function OwnerStoryPlayer({
  tenantName, isDanish, onClose, onTryWithOwnBusiness, onSwitchToCustomer,
}: OwnerStoryPlayerProps) {
  const t = (da: string, en: string) => isDanish ? da : en;
  const reduceMotion = useReducedMotion();
  const [step, setStep] = useState(0);
  const [remaining, setRemaining] = useState(STEP_SECONDS);
  const [autoplay, setAutoplay] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true, onClose);
  const steps = [
    {
      title: t('Sæt receptionisten op', 'Set up your receptionist'),
      path: t('AI Assistent', 'AI Assistant'),
      action: t('Åbn “Se eller ret dine regler manuelt”, eller fortæl assistenten, hvad du normalt svarer inden et tilbud.', 'Open “View or edit your rules manually”, or tell the assistant what you usually answer before quoting.'),
      field: t('Dine regler', 'Your rules'),
      value: t('Vi tager terrasseopgaver i Lyngby. Spørg om adresse og opgavens omfang.', 'We take decking jobs in Lyngby. Ask for the address and scope of work.'),
      result: t('Gem svar', 'Save answer'),
      benefit: t('Receptionisten kan bruge dine godkendte svar, mens kunden er i røret.', 'The receptionist can use your approved answers while the customer is on the call.'),
    },
    {
      title: t('Vurdér henvendelsen', 'Review the enquiry'),
      path: t('Kunder & Pipeline', 'Leads & Pipeline'),
      action: t('Åbn henvendelsen, og læs, hvad receptionisten fik afklaret, før du ringer tilbage.', 'Open the enquiry and read what the receptionist found out before you call back.'),
      field: t('Terrasse i Lyngby', 'Decking enquiry in Lyngby'),
      value: t('Kunden ønsker at udskifte terrassen. Omfang og adresse er indsamlet.', 'The customer wants to replace the deck. The scope and address have been collected.'),
      result: t('Vurdér, om et besøg giver mening', 'Decide whether a visit makes sense'),
      benefit: t('Ring tilbage med kontekst, og brug køretiden på de relevante opgaver.', 'Call back with context and spend travel time on relevant jobs.'),
      pending: t('Eksemplet viser indsamlingen. De konkrete kriterier kommer senere.', 'This example shows intake. Detailed qualification criteria will follow.'),
    },
    {
      title: t('Gennemgå tilbuddet', 'Review the quote'),
      path: t('Kunder & Pipeline / Tilbud', 'Leads & Pipeline / Quote'),
      action: t('Åbn kundens tilbudsudkast. Kontrollér omfang og beløb inkl. moms før godkendelse.', 'Open the customer’s quote draft. Check the scope and total including VAT before approving.'),
      field: t('Tilbudsudkast', 'Quote draft'),
      value: t('Terrasse · Opgavens omfang · Beløb inkl. moms', 'Decking · Scope of work · Total including VAT'),
      result: t('Gennemgå og godkend', 'Review and approve'),
      benefit: t('Start med et udkast, og behold kontrollen over det, kunden modtager.', 'Start with a draft and keep control of what the customer receives.'),
      pending: t('Den detaljerede tilbudsproces kommer senere.', 'The detailed quoting walkthrough will follow.'),
    },
    {
      title: t('Følg op efter arbejdet', 'Follow up after the job'),
      path: t('Kundens anmeldelsesside', 'Customer review page'),
      action: t('Når opgaven er afsluttet, spørg: “Hvordan gik det med terrassen? Har du lyst til at dele din oplevelse?”', 'When the work is finished, ask: “How did things go with the deck? Would you like to share your experience?”'),
      field: t('Din anmeldelsestekst', 'Your review text'),
      value: t('Terrassen blev færdig til tiden, og vi er glade for resultatet.', 'The deck was finished on time and we’re happy with the result.'),
      result: t('Kopiér din tekst · Åbn Google Anmeldelser', 'Copy your text · Open Google Reviews'),
      benefit: t('Kunden kan genbruge sine egne ord og selv vælge at offentliggøre dem.', 'The customer can reuse their own words and choose whether to post them.'),
      pending: t('Samtalebaseret udsendelse og Trustpilot er vist som næste muligheder.', 'Conversational outreach and Trustpilot are planned options.'),
    },
  ];
  const current = steps[step];
  const last = step === steps.length - 1;

  function goTo(index: number) {
    setStep(index);
    setRemaining(STEP_SECONDS);
    stageRef.current?.scrollTo({ top: 0 });
  }

  useEffect(() => {
    if (!autoplay || reduceMotion || last) return;
    const timeout = window.setTimeout(() => {
      if (remaining > 1) {
        setRemaining(remaining - 1);
      } else {
        setStep(step + 1);
        setRemaining(STEP_SECONDS);
        stageRef.current?.scrollTo({ top: 0 });
      }
    }, 1000);
    return () => window.clearTimeout(timeout);
  }, [autoplay, reduceMotion, last, remaining, step]);

  return (
    <div ref={dialogRef} tabIndex={-1} className="fixed inset-0 z-50 grid place-items-center bg-black/65 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="owner-guide-title">
      <section className="flex h-dvh w-full min-w-0 flex-col bg-[var(--panel)] text-[var(--text)] sm:h-auto sm:max-h-[calc(100dvh-2rem)] sm:max-w-4xl sm:rounded-2xl sm:border sm:border-[var(--line)]">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-2 sm:px-6">
          <div className="min-w-0">
            <h2 className="text-base font-semibold" id="owner-guide-title">{t('Sådan bruger du appen', 'How to use the app')}</h2>
            <p className="truncate text-sm text-[var(--text-secondary)]">{tenantName}</p>
          </div>
          <button ref={closeRef} type="button" className={CONTROL} onClick={onClose}>{t('Luk', 'Close')}</button>
        </header>

        <div ref={stageRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6">
          <motion.div key={step} initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}>
            <p className="text-sm font-medium text-[var(--text-secondary)]">{t('Trin', 'Step')} {step + 1} / {steps.length}</p>
            <h3 className="mt-1 text-xl font-semibold">{current.title}</h3>
            <p className="mt-2 text-sm leading-relaxed">{current.action}</p>
            <Card className="mt-4 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
                <span className="text-sm font-semibold">{current.path}</span>
                <span className="text-xs text-[var(--text-secondary)]">{t('Eksempeldata', 'Sample data')}</span>
              </div>
              <div className="space-y-2 p-4">
                <p className="text-sm font-semibold">{current.field}</p>
                <p className="rounded-lg border border-[var(--line)] bg-[var(--bg)] p-3 text-sm">{current.value}</p>
                <motion.p initial={reduceMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: reduceMotion ? 0 : 0.3, duration: 0.2 }} className="w-fit rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-2 text-sm font-medium">
                  {current.result}
                </motion.p>
              </div>
            </Card>
            <p className="mt-4 text-sm">{current.benefit}</p>
            {current.pending && <p className="mt-2 text-sm text-[var(--text-secondary)]">{current.pending}</p>}
          </motion.div>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] p-3 sm:px-6">
          <div className="flex flex-wrap gap-2">
            {!reduceMotion && !last && (
              <button type="button" className={CONTROL} onClick={() => setAutoplay(!autoplay)}>
                {autoplay ? t(`Pause · ${remaining} sek.`, `Pause · ${remaining}s`) : t('Afspil automatisk', 'Play automatically')}
              </button>
            )}
            {onSwitchToCustomer && <button type="button" className={CONTROL} onClick={onSwitchToCustomer}>{t('Kundens rejse', 'Customer journey')}</button>}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={CONTROL} disabled={step === 0} onClick={() => goTo(step - 1)}>{t('Tilbage', 'Back')}</button>
            {last ? (
              <button type="button" className={PRIMARY} onClick={onTryWithOwnBusiness}>{t('Åbn assistenten', 'Open the assistant')}</button>
            ) : (
              <button type="button" className={PRIMARY} onClick={() => goTo(step + 1)}>{t('Næste', 'Next')}</button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}
