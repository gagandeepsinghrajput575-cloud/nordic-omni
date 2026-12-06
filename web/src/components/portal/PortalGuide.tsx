'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Compass, Sparkles, X } from 'lucide-react';
import { SPRING, SPRING_SOFT, springFor } from '@/lib/motion/springs';

const STORAGE_KEY = 'nordic_portal_guide_step';

export interface PortalGuideProps {
  tenantName: string;
  isDanish: boolean;
  showCaller: boolean;
  showLeads: boolean;
  showChatbot: boolean;
  showSettings: boolean;
}

interface GuideStep {
  id: string;
  route: string;
  target: string;
  kicker: string;
  title: string;
  story: string;
  actionLabel?: string;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function PortalGuide({
  tenantName,
  isDanish,
  showCaller,
  showLeads,
  showChatbot,
  showSettings,
}: PortalGuideProps) {
  const router = useRouter();
  const pathname = usePathname();
  const reduceMotion = Boolean(useReducedMotion());
  const t = useCallback((da: string, en: string) => (isDanish ? da : en), [isDanish]);

  const steps = useMemo<GuideStep[]>(() => {
    const list: GuideStep[] = [
      {
        id: 'overview',
        route: '/portal',
        target: '[data-guide="portal-overview"]',
        kicker: t('Trin 1 · Dit overblik', 'Step 1 · Your front desk'),
        title: t(`Velkommen til ${tenantName}`, `Welcome to ${tenantName}`),
        story: t(
          'Tænk på dette som din digitale reception døgnet rundt. Her ser du med det samme, hvem der har ringet eller skrevet, hvor meget de vil købe for, og hvad der kræver din opmærksomhed.',
          'Think of this as your 24/7 digital front desk. At a glance, you see everyone who called or messaged, their estimated job value, and anything that needs your attention.',
        ),
      },
    ];

    if (showCaller) {
      list.push({
        id: 'test-ai',
        route: '/portal',
        target: '[data-guide="test-ai"]',
        kicker: t('Trin 2 · Vil du prøve din AI?', 'Step 2 · Wanna test your AI?'),
        title: t('Ring og test, som var du kunde', 'Test your AI like a real customer'),
        story: t(
          'Klik på "Start opkald" lige her og spørg om priser, åbningstider eller en tid—præcis som en kunde ville gøre. Når du lægger på, kan du bede din AI-assistent ændre alt, du ikke var helt tilfreds med.',
          'Click "Start call" right here and talk to your AI like a real customer—ask about prices, opening hours, or booking a visit. When you hang up, if you want anything changed, just tell your AI Assistant!',
        ),
      });
    }

    if (showLeads) {
      list.push({
        id: 'leads',
        route: '/portal/leads',
        target: '[data-guide="leads-board"]',
        kicker: t(`Trin ${list.length + 1} · Kunder & pipeline`, `Step ${list.length + 1} · Customers & pipeline`),
        title: t('Alle henvendelser samlet automatisk', 'Every customer, neatly organized'),
        story: t(
          'Hvert opkald og hver chat lander her med telefonnummer, noter og billeder. Klik på en kunde for at læse hele samtalen eller trykke "Byg tilbud" direkte ud fra dine mål.',
          'Every call and chat lands here automatically with their phone number, notes, and photos. Click any customer to read the full conversation or hit "Build quote" from your measurements.',
        ),
      });
    }

    if (showChatbot) {
      list.push({
        id: 'assistant',
        route: '/portal/chat',
        target: '[data-guide="ai-assistant"]',
        kicker: t(`Trin ${list.length + 1} · Din AI-assistent`, `Step ${list.length + 1} · Your AI Assistant`),
        title: t('Sig hvad der skal ændres—så sker det', 'Tell your assistant what to update'),
        story: t(
          'Kunne du ikke lide et svar i testopkaldet? Skriv det bare her—f.eks. "skift timepris til 750 kr", få "Dagens to-do liste", eller skriv mål for at regne et tilbud ud.',
          'Did not love something in your test call? Just write it here—like "change hourly rate to 750 kr", ask for "Today\'s to-do list", or type measurements to build a quote.',
        ),
      });
    } else if (showSettings) {
      list.push({
        id: 'settings',
        route: '/portal/settings',
        target: 'main',
        kicker: t(`Trin ${list.length + 1} · Indstillinger`, `Step ${list.length + 1} · Settings`),
        title: t('Ret åbningstider og priser selv', 'Adjust hours and prices anytime'),
        story: t(
          'Her kan du altid rette dine åbningstider, priser og virksomhedsinfo manuelt.',
          'You can update your opening hours, prices, and company details here anytime.',
        ),
      });
    }

    return list;
  }, [tenantName, showCaller, showLeads, showChatbot, showSettings, t]);

  const [mounted, setMounted] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [rect, setRect] = useState<SpotlightRect | null>(null);

  useEffect(() => {
    setMounted(true);
    try {
      const saved = window.sessionStorage.getItem(STORAGE_KEY);
      if (saved !== null) {
        const parsed = Number(saved);
        if (Number.isInteger(parsed) && parsed >= 0 && parsed < steps.length) {
          setActiveIndex(parsed);
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }, [steps.length]);

  const currentStep = activeIndex !== null ? steps[activeIndex] ?? null : null;

  const closeGuide = useCallback(() => {
    setActiveIndex(null);
    setRect(null);
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const goToStep = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(steps.length - 1, index));
      const targetStep = steps[clamped];
      if (!targetStep) return;
      setActiveIndex(clamped);
      try {
        window.sessionStorage.setItem(STORAGE_KEY, String(clamped));
      } catch {
        // Ignore
      }
      if (pathname !== targetStep.route) {
        router.push(targetStep.route);
      }
    },
    [steps, pathname, router],
  );

  const startGuide = useCallback(() => {
    goToStep(0);
  }, [goToStep]);

  // Measure and scroll the highlighted element into view whenever step or route changes.
  useEffect(() => {
    if (!currentStep) {
      setRect(null);
      return;
    }

    const measure = () => {
      if (pathname !== currentStep.route) {
        setRect(null);
        return;
      }
      const el = document.querySelector(currentStep.target) as HTMLElement | null;
      if (!el) {
        setRect(null);
        return;
      }
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) {
        setRect(null);
        return;
      }
      setRect({
        top: Math.max(8, box.top - 6),
        left: Math.max(8, box.left - 6),
        width: Math.min(window.innerWidth - 16, box.width + 12),
        height: box.height + 12,
      });
    };

    const scrollAndMeasure = () => {
      if (pathname === currentStep.route) {
        const el = document.querySelector(currentStep.target) as HTMLElement | null;
        if (el) {
          el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
        }
      }
      window.setTimeout(measure, 180);
    };

    const timer = window.setTimeout(scrollAndMeasure, 120);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure);
    };
  }, [currentStep, pathname, reduceMotion]);

  // Allow Escape key to close the Guide cleanly.
  useEffect(() => {
    if (activeIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeGuide();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, closeGuide]);

  return (
    <>
      <motion.button
        type="button"
        whileTap={reduceMotion ? undefined : { scale: 0.96 }}
        transition={springFor(reduceMotion, SPRING)}
        onClick={startGuide}
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 text-[12px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)]"
      >
        <Compass size={13} strokeWidth={1.9} aria-hidden />
        <span>Guide</span>
      </motion.button>

      {mounted
        ? createPortal(
            <AnimatePresence>
              {currentStep ? (
                <div className="fixed inset-0 z-50 pointer-events-none" role="dialog" aria-modal="false" aria-label="Product guide">
                  {/* Spotlight frame around the active section */}
                  {rect ? (
                    <motion.div
                      aria-hidden
                      initial={reduceMotion ? false : { opacity: 0 }}
                      animate={{
                        opacity: 1,
                        top: rect.top,
                        left: rect.left,
                        width: rect.width,
                        height: rect.height,
                      }}
                      exit={reduceMotion ? undefined : { opacity: 0 }}
                      transition={springFor(reduceMotion, SPRING_SOFT)}
                      className="fixed rounded-2xl border-2 border-[var(--accent-primary)]"
                      style={{
                        boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.48)',
                      }}
                    />
                  ) : (
                    <motion.div
                      aria-hidden
                      initial={reduceMotion ? false : { opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={reduceMotion ? undefined : { opacity: 0 }}
                      className="fixed inset-0 bg-black/45"
                    />
                  )}

                  {/* Floating story card */}
                  <motion.div
                    key={currentStep.id}
                    initial={reduceMotion ? false : { opacity: 0, y: 14, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: 10 }}
                    transition={springFor(reduceMotion, SPRING_SOFT)}
                    className="pointer-events-auto fixed bottom-4 left-4 right-4 mx-auto max-w-md rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 shadow-2xl sm:left-auto sm:right-6 sm:bottom-6 sm:w-[400px]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
                        <Sparkles size={11} aria-hidden />
                        {currentStep.kicker}
                      </span>
                      <button
                        type="button"
                        onClick={closeGuide}
                        aria-label={t('Luk guide', 'Close guide')}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
                      >
                        <X size={15} />
                      </button>
                    </div>

                    <h3 className="mt-3 text-[16px] font-semibold tracking-[-0.015em] text-[var(--text)]">
                      {currentStep.title}
                    </h3>
                    <p className="mt-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {currentStep.story}
                    </p>

                    <div className="mt-5 flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5">
                      <div className="flex items-center gap-1.5" aria-hidden>
                        {steps.map((s, idx) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => goToStep(idx)}
                            className={`h-1.5 rounded-full transition-all ${
                              idx === activeIndex
                                ? 'w-5 bg-[var(--accent-primary)]'
                                : 'w-1.5 bg-[var(--border-control)] hover:bg-[var(--text-muted)]'
                            }`}
                          />
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        {activeIndex !== null && activeIndex > 0 ? (
                          <button
                            type="button"
                            onClick={() => goToStep(activeIndex - 1)}
                            className="inline-flex h-9 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]"
                          >
                            <ArrowLeft size={13} />
                            {t('Tilbage', 'Back')}
                          </button>
                        ) : null}

                        {activeIndex !== null && activeIndex < steps.length - 1 ? (
                          <button
                            type="button"
                            onClick={() => goToStep(activeIndex + 1)}
                            className="btn btn-accent h-9 rounded-xl px-3.5 text-[12px]"
                          >
                            {t('Næste', 'Next')}
                            <ArrowRight size={13} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={closeGuide}
                            className="btn btn-accent h-9 rounded-xl px-3.5 text-[12px]"
                          >
                            {t('Færdig', 'Got it')}
                          </button>
                        )}
                      </div>
                    </div>
                  </motion.div>
                </div>
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
    </>
  );
}
