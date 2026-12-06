'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ArrowRight, CheckCircle2, Compass, MousePointerClick, Sparkles, X } from 'lucide-react';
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
  hook: string;
  benefit: string;
  tryIt: string;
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
        hook: t(
          'Din digitale reception arbejder 24/7 — også når du er ude på opgave.',
          'Your 24/7 digital front desk — working even when you are on a job.',
        ),
        benefit: t(
          'Alle opkald, beskeder og anslåede jobværdier samles automatisk her.',
          'Every call, chat, and estimated job value is captured here automatically.',
        ),
        tryIt: t(
          'Hold øje med disse 4 tal for at se, hvad der venter i dag.',
          'Check these 4 numbers anytime to see what is waiting today.',
        ),
      },
    ];

    if (showCaller) {
      list.push({
        id: 'test-ai',
        route: '/portal',
        target: '[data-guide="test-ai"]',
        kicker: t('Trin 2 · Prøv din AI', 'Step 2 · Wanna test your AI?'),
        title: t('Hør hvordan din AI lyder for kunder', 'Test your AI like a real customer'),
        hook: t(
          'Prøv et live opkald på 20 sekunder — helt uden opsætning.',
          'Run a 20-second live test call right from your browser.',
        ),
        benefit: t(
          'Spørg om priser, åbningstider eller en tid, præcis som en kunde gør.',
          'Ask about prices, opening hours, or booking a visit like a real caller.',
        ),
        tryIt: t(
          'Klik "Start opkald" her — og bed AI-assistenten ændre alt, du vil rette bagefter.',
          'Click "Start call" here — and tell your AI Assistant to tweak anything afterward.',
        ),
      });
    }

    if (showLeads) {
      list.push({
        id: 'leads',
        route: '/portal/leads',
        target: '[data-guide="leads-board"]',
        kicker: t(`Trin ${list.length + 1} · Kunder & pipeline`, `Step ${list.length + 1} · Customers & pipeline`),
        title: t('Alle dine kunder samlet ét sted', 'Every customer, neatly organized'),
        hook: t(
          'Ingen mistede opkald eller glemte sedler i bilen.',
          'Zero missed leads or forgotten notes.',
        ),
        benefit: t(
          'Se hele samtalen, kundens billeder og næste skridt på ét klik.',
          'Open any customer to read the full chat, view photos, or ask for a review.',
        ),
        tryIt: t(
          'Klik på en kunde og tryk "Byg tilbud" for at regne prisen ud.',
          'Open any customer and hit "Build quote" to price the job in seconds.',
        ),
      });
    }

    if (showChatbot) {
      list.push({
        id: 'assistant',
        route: '/portal/chat',
        target: '[data-guide="ai-assistant"]',
        kicker: t(`Trin ${list.length + 1} · Din AI-assistent`, `Step ${list.length + 1} · Your AI Assistant`),
        title: t('Styr hele systemet med almindelig tekst', 'Run everything just by chatting'),
        hook: t(
          'Ingen komplicerede menuer — skriv bare, hvad du vil have gjort.',
          'No complicated menus — just tell your assistant what you need.',
        ),
        benefit: t(
          'Få dagens to-do liste, byg tilbud på mål, eller skift dine priser med det samme.',
          'Get today\'s to-do list, build quotes from measurements, or update rates instantly.',
        ),
        tryIt: t(
          'Tryk på "Dagens to-do liste" eller skriv "Skift timepris til 750 kr".',
          'Tap "Today\'s to-do list" or type "Change hourly rate to 750 kr".',
        ),
      });
    } else if (showSettings) {
      list.push({
        id: 'settings',
        route: '/portal/settings',
        target: 'main',
        kicker: t(`Trin ${list.length + 1} · Indstillinger`, `Step ${list.length + 1} · Settings`),
        title: t('Ret åbningstider og priser selv', 'Adjust hours and prices anytime'),
        hook: t(
          'Alle ændringer slår igennem hos din AI-receptionist med det samme.',
          'Any change goes live for your AI receptionist immediately.',
        ),
        benefit: t(
          'Opdater åbningstider, priser og Auto-Review tilstand her.',
          'Update opening hours, pricing, and Auto-Review Mode here.',
        ),
        tryIt: t(
          'Skift et tal og tryk Gem — så er det live.',
          'Change any detail and hit Save — it is live right away.',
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

  useEffect(() => {
    if (activeIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeGuide();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, closeGuide]);

  const progressPct = activeIndex !== null ? ((activeIndex + 1) / steps.length) * 100 : 0;

  return (
    <>
      <motion.button
        type="button"
        whileHover={reduceMotion ? undefined : { scale: 1.03 }}
        whileTap={reduceMotion ? undefined : { scale: 0.95 }}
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
                        boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.5)',
                      }}
                    >
                      {!reduceMotion ? (
                        <motion.span
                          className="absolute -inset-1 rounded-2xl border border-[var(--accent-primary)]"
                          animate={{ opacity: [0.65, 0, 0.65], scale: [1, 1.015, 1] }}
                          transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                        />
                      ) : null}
                      <motion.div
                        initial={reduceMotion ? false : { opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={springFor(reduceMotion, SPRING)}
                        className="absolute -top-3.5 left-4 inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--panel)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)] shadow-sm"
                      >
                        <MousePointerClick size={11} aria-hidden />
                        {t('Se her', 'Look here')}
                      </motion.div>
                    </motion.div>
                  ) : (
                    <motion.div
                      aria-hidden
                      initial={reduceMotion ? false : { opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={reduceMotion ? undefined : { opacity: 0 }}
                      className="fixed inset-0 bg-black/45"
                    />
                  )}

                  {/* Floating eye-catching story card */}
                  <motion.div
                    key={currentStep.id}
                    initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: 10 }}
                    transition={springFor(reduceMotion, SPRING_SOFT)}
                    className="pointer-events-auto fixed bottom-4 left-4 right-4 mx-auto max-w-md overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-2xl sm:left-auto sm:right-6 sm:bottom-6 sm:w-[420px]"
                  >
                    {/* Animated step progress bar */}
                    <div className="h-1 w-full bg-[var(--surface-raised)]">
                      <motion.div
                        className="h-full bg-[var(--accent-primary)]"
                        initial={{ width: 0 }}
                        animate={{ width: `${progressPct}%` }}
                        transition={springFor(reduceMotion, SPRING_SOFT)}
                      />
                    </div>

                    <div className="p-5">
                      <div className="flex items-start justify-between gap-3">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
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

                      <motion.div
                        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: reduceMotion ? 0 : 0.04 }}
                      >
                        <h3 className="mt-3 text-[18px] font-semibold leading-snug tracking-[-0.02em] text-[var(--text)]">
                          {currentStep.title}
                        </h3>
                        <p className="mt-1.5 text-[13.5px] font-medium leading-snug text-[var(--text)]">
                          {currentStep.hook}
                        </p>
                      </motion.div>

                      <motion.div
                        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: reduceMotion ? 0 : 0.08 }}
                        className="mt-3.5 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3.5 text-[12.5px]"
                      >
                        <div className="flex items-start gap-2 text-[var(--text-secondary)]">
                          <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                          <span>{currentStep.benefit}</span>
                        </div>
                        <div className="flex items-start gap-2 font-medium text-[var(--text)]">
                          <MousePointerClick size={14} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                          <span>{currentStep.tryIt}</span>
                        </div>
                      </motion.div>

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
