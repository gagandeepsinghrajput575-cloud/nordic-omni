'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Headphones,
  LayoutDashboard,
  MousePointerClick,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { SPRING, SPRING_SOFT, springFor } from '@/lib/motion/springs';
import { CustomerJourneyTheater } from '@/components/portal/CustomerJourneyTheater';
import {
  GLASS_CARD_STYLE,
  GLASS_SUBTLE_STYLE,
  GLASS_SURFACE_STYLE,
  KineticHeadline,
  MagnifyingText,
  OpticalLensCard,
} from '@/components/portal/TheaterPrimitives';

const STORAGE_MODE_KEY = 'nordic_portal_guide_mode';
const STORAGE_STEP_KEY = 'nordic_portal_guide_step';

type GuideMode = 'choose' | 'customer' | 'owner';

export interface PortalGuideProps {
  tenantName: string;
  tenantSlug: string;
  isDanish: boolean;
  showCaller: boolean;
  showLeads: boolean;
  showChatbot: boolean;
  showSettings: boolean;
  hiddenButton?: boolean;
}

interface GuideStep {
  id: string;
  route: string;
  target: string;
  chapter: string;
  title: string;
  scene: string;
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
  tenantSlug,
  isDanish,
  showCaller,
  showLeads,
  showChatbot,
  showSettings,
  hiddenButton = false,
}: PortalGuideProps) {
  const router = useRouter();
  const pathname = usePathname();
  const reduceMotion = Boolean(useReducedMotion());
  const t = useCallback((da: string, en: string) => (isDanish ? da : en), [isDanish]);

  const customerSteps = useMemo<GuideStep[]>(() => {
    const showcaseRoute = `/showcase/${encodeURIComponent(tenantSlug)}`;
    return [
      {
        id: 'cust-arrival',
        route: showcaseRoute,
        target: '[data-guide="showcase-hero"]',
        chapter: t('Scene 1 · Kl. 20:30 en tirsdag aften', 'Scene 1 · Tuesday at 8:30 PM'),
        title: t('Kunden ringer efter fyraften', 'A customer reaches out after hours'),
        scene: t(
          `Forestil dig en boligejer, der opdager en skade eller vil have et tilbud på ${tenantName}. I stedet for en telefonsvarer svarer din AI på under ét sekund — roligt, høfligt og på naturligt dansk eller engelsk.`,
          `Picture a homeowner needing a quote from ${tenantName} at 8:30 PM. Instead of hitting voicemail, your AI answers in under a second—calm, polite, and grounded in your real business.`,
        ),
        benefit: t(
          'Kunden føler sig taget seriøst med det samme — og går ikke videre til konkurrenten.',
          'The customer feels looked after immediately instead of calling the next company on Google.',
        ),
        tryIt: t(
          'Klik på "Start conversation" herunder, og spørg om priser, åbningstider eller en tid.',
          'Tap "Start conversation" below and ask about prices, opening hours, or booking a visit.',
        ),
      },
      {
        id: 'cust-convo',
        route: showcaseRoute,
        target: '[data-guide="showcase-hero"]',
        chapter: t('Scene 2 · Midt i samtalen', 'Scene 2 · During the conversation'),
        title: t('Du kan afbryde — præcis som et menneske', 'Natural back-and-forth, zero robot pauses'),
        scene: t(
          'Hvis kunden kommer i tanke om noget midt i et svar, stopper AI’en straks og lytter. Den kender dine priser, dit område og dine regler.',
          'If the customer interrupts mid-sentence, your AI stops right away and listens. It knows your exact services, pricing, and hours.',
        ),
        benefit: t(
          'Lyder som din bedste medarbejder på kontoret — aldrig som en stiv telefonmenu.',
          'Feels like speaking with your best office coordinator—never a stiff press-1-for-sales menu.',
        ),
        tryIt: t(
          'Prøv at skrive eller tale i rummet — og se svarene dukke op live.',
          'Try speaking or typing a question in the live box to see how fast it responds.',
        ),
      },
      {
        id: 'cust-capture',
        route: showcaseRoute,
        target: '[data-guide="showcase-proof"]',
        chapter: t('Scene 3 · Klar til dig', 'Scene 3 · Handed straight to you'),
        title: t('Alt landes pænt i din indbakke', 'Every detail arrives neatly packaged'),
        scene: t(
          'Når samtalen slutter, er kundens navn, telefonnummer, opgavebeskrivelse og eventuelle billeder allerede gemt i dit arbejdsrum — og når opgaven er udført, kan én høflig besked indsamle en Google-anmeldelse.',
          'The moment they finish, their name, phone number, job summary, and photos are saved in your app—and when the job is done, one polite message collects their Google review.',
        ),
        benefit: t(
          'Du vågner op til færdige, kvalificerede kundeemner i stedet for ubesvarede opkald.',
          'You wake up to organized, ready-to-quote leads instead of missed calls.',
        ),
        tryIt: t(
          'Klik "Tilbage til min app" nedenfor for at se, hvordan du styrer det hele som ejer.',
          'Click "Back to my app" below whenever you are ready to see the owner side.',
        ),
      },
    ];
  }, [tenantName, tenantSlug, t]);

  const ownerSteps = useMemo<GuideStep[]>(() => {
    const list: GuideStep[] = [
      {
        id: 'owner-overview',
        route: '/portal',
        target: '[data-guide="portal-overview"]',
        chapter: t('Kapitel 1 · Dit overblik', 'Chapter 1 · Your front desk'),
        title: t(`Velkommen til ${tenantName}`, `Welcome to ${tenantName}`),
        hookPlaceholder: '',
        scene: t(
          'Tænk på denne side som dit kontrolrum. Her ser du med det samme, hvor mange penge der ligger i aktive sager, hvem der har ringet, og om nogen kræver opfølgning i dag.',
          'Think of this page as your morning coffee briefing. At a glance, you see your active pipeline value, recent callers, and anything urgent waiting for you.',
        ),
        benefit: t(
          'Du behøver ikke gætte — tallene opdateres automatisk efter hvert opkald og chat.',
          'No spreadsheets needed—everything updates automatically after every call and chat.',
        ),
        tryIt: t(
          'Kig på disse 4 nøgletal for at få pulsen på din forretning på 3 sekunder.',
          'Check these 4 numbers anytime to see where your business stands in 3 seconds.',
        ),
      } as GuideStep,
    ];

    if (showCaller) {
      list.push({
        id: 'owner-test-ai',
        route: '/portal',
        target: '[data-guide="test-ai"]',
        chapter: t('Kapitel 2 · Vil du prøve din AI?', 'Chapter 2 · Wanna test your AI?'),
        title: t('Ring op og hør den selv', 'Test your AI like a customer'),
        scene: t(
          'Klik "Start opkald" og stil et spørgsmål, som en kunde ville stille. Når du lægger på, kan du med ét klik bede din AI-assistent ændre alt — priser, tone eller åbningstider.',
          'Click "Start call" and ask a question just like a real customer would. When you hang up, if you want anything changed, one click lets you tell your AI Assistant to adjust it.',
        ),
        benefit: t(
          'Du har fuld kontrol over, hvordan din virksomhed lyder i telefonen.',
          'You stay 100% in control of how your business sounds before real customers hear it.',
        ),
        tryIt: t(
          'Prøv "Start opkald" her — eller gå videre til næste skridt.',
          'Hit "Start call" right here to try it live—or click Next to continue the tour.',
        ),
      });
    }

    if (showLeads) {
      list.push({
        id: 'owner-leads',
        route: '/portal/leads',
        target: '[data-guide="leads-board"]',
        chapter: t(`Kapitel ${list.length + 1} · Dine kunder`, `Chapter ${list.length + 1} · Your customers`),
        title: t('Fra opkald til færdigt tilbud', 'From first call to signed quote'),
        scene: t(
          'Her ligger alle kunder pænt ordnet efter stadie. Åbn en kunde for at læse samtalen, tryk "Byg tilbud" for at regne pris ud fra mål, eller tryk "Bed om anmeldelse" når jobbet er færdigt.',
          'Every customer sits here neatly organized by stage. Open anyone to read the chat, hit "Build quote" to price from exact measurements, or tap "Ask for review" when the job is done.',
        ),
        benefit: t(
          'Alt om hver kunde — chat, billeder, priser og noter — ligger samlet ét sted.',
          'Every chat, photo, estimate, and note for a customer stays in one clean place.',
        ),
        tryIt: t(
          'Klik på en kunde, eller brug det lille chat-ikon på profilen for at tale med AI’en om dem.',
          'Open any customer—or tap the small chat icon on their profile for an instant AI popup.',
        ),
      });
    }

    if (showChatbot) {
      list.push({
        id: 'owner-assistant',
        route: '/portal/chat',
        target: '[data-guide="ai-assistant"]',
        chapter: t(`Kapitel ${list.length + 1} · Din AI-assistent`, `Chapter ${list.length + 1} · Your AI Assistant`),
        title: t('Din højre hånd i hverdagen', 'Your everyday business co-pilot'),
        scene: t(
          'Spørg "Hvad skal jeg lave i dag?" for at få dagens to-do liste. Skriv "Skift timepris til 750 kr" for at ændre priser. Eller tag en kunde fra din pipeline for at regne et tilbud ud på mål.',
          'Tap "Today\'s to-do list" to see who to call first. Say "Change hourly rate to 750 kr" to update prices. Or tag any customer from your pipeline to build a quote from measurements.',
        ),
        benefit: t(
          'Du styrer hele appen med almindelige beskeder — ingen teknisk opsætning.',
          'You control the whole system in plain words—zero technical work.',
        ),
        tryIt: t(
          'Tryk på "Dagens to-do liste" nedenfor og se den analysere din pipeline live.',
          'Tap "Today\'s to-do list" below to see your live pipeline analyzed right now.',
        ),
      });
    } else if (showSettings) {
      list.push({
        id: 'owner-settings',
        route: '/portal/settings',
        target: 'main',
        chapter: t(`Kapitel ${list.length + 1} · Indstillinger`, `Chapter ${list.length + 1} · Settings`),
        title: t('Ret åbningstider og priser selv', 'Adjust hours and prices anytime'),
        scene: t(
          'Her kan du altid rette åbningstider, priser og Auto-Review tilstand manuelt.',
          'Update opening hours, pricing, and Auto-Review Mode here anytime.',
        ),
        benefit: t(
          'Ændringer træder i kraft med det samme for din AI-receptionist.',
          'Changes take effect immediately for your AI receptionist.',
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
  const [mode, setMode] = useState<GuideMode | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [rect, setRect] = useState<SpotlightRect | null>(null);

  useEffect(() => {
    setMounted(true);
    try {
      const savedMode = window.sessionStorage.getItem(STORAGE_MODE_KEY) as GuideMode | null;
      const savedStep = Number(window.sessionStorage.getItem(STORAGE_STEP_KEY) ?? '0');
      if (savedMode === 'customer' || savedMode === 'owner' || savedMode === 'choose') {
        setMode(savedMode);
        setActiveIndex(Number.isInteger(savedStep) && savedStep >= 0 ? savedStep : 0);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const steps = mode === 'customer' ? customerSteps : mode === 'owner' ? ownerSteps : [];
  const currentStep = mode && mode !== 'choose' ? steps[activeIndex] ?? null : null;

  const closeGuide = useCallback(() => {
    setMode(null);
    setActiveIndex(0);
    setRect(null);
    try {
      window.sessionStorage.removeItem(STORAGE_MODE_KEY);
      window.sessionStorage.removeItem(STORAGE_STEP_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const selectMode = useCallback(
    (nextMode: 'customer' | 'owner') => {
      if (nextMode === 'customer') {
        setMode('customer');
        setActiveIndex(0);
        try {
          window.sessionStorage.setItem(STORAGE_MODE_KEY, 'customer');
          window.sessionStorage.setItem(STORAGE_STEP_KEY, '0');
        } catch {
          // Ignore
        }
        return;
      }
      const targetSteps = ownerSteps;
      const first = targetSteps[0];
      setMode('owner');
      setActiveIndex(0);
      try {
        window.sessionStorage.setItem(STORAGE_MODE_KEY, 'owner');
        window.sessionStorage.setItem(STORAGE_STEP_KEY, '0');
      } catch {
        // Ignore
      }
      if (first && pathname !== first.route) {
        router.push(first.route);
      }
    },
    [ownerSteps, pathname, router],
  );

  const openChooser = useCallback(() => {
    setMode('choose');
    setActiveIndex(0);
    setRect(null);
    try {
      window.sessionStorage.setItem(STORAGE_MODE_KEY, 'choose');
      window.sessionStorage.setItem(STORAGE_STEP_KEY, '0');
    } catch {
      // Ignore
    }
  }, []);

  const goToStep = useCallback(
    (index: number) => {
      if (!steps.length) return;
      const clamped = Math.max(0, Math.min(steps.length - 1, index));
      const targetStep = steps[clamped];
      if (!targetStep) return;
      setActiveIndex(clamped);
      try {
        window.sessionStorage.setItem(STORAGE_STEP_KEY, String(clamped));
      } catch {
        // Ignore
      }
      if (pathname !== targetStep.route) {
        router.push(targetStep.route);
      }
    },
    [steps, pathname, router],
  );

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
    if (!mode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeGuide();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, closeGuide]);

  const progressPct = steps.length > 0 ? ((activeIndex + 1) / steps.length) * 100 : 0;

  return (
    <>
      {!hiddenButton ? (
        <motion.button
          type="button"
          whileHover={reduceMotion ? undefined : { scale: 1.03 }}
          whileTap={reduceMotion ? undefined : { scale: 0.95 }}
          transition={springFor(reduceMotion, SPRING)}
          onClick={openChooser}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 text-[12px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)]"
        >
          <Compass size={13} strokeWidth={1.9} aria-hidden />
          <span>Guide</span>
        </motion.button>
      ) : null}

      {mounted
        ? createPortal(
            <AnimatePresence>
              {mode === 'customer' ? (
                <CustomerJourneyTheater
                  tenantName={tenantName}
                  tenantSlug={tenantSlug}
                  isDanish={isDanish}
                  onClose={closeGuide}
                  onTryLiveDemo={() => {
                    closeGuide();
                    router.push(`/showcase/${encodeURIComponent(tenantSlug)}`);
                  }}
                  onSwitchToOwner={() => selectMode('owner')}
                />
              ) : mode === 'choose' ? (
                <motion.div
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={reduceMotion ? undefined : { opacity: 0 }}
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
                  role="dialog"
                  aria-modal="true"
                  aria-label={t('Vælg din guide', 'Choose your guide')}
                >
                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: 12, scale: 0.97 }}
                    transition={springFor(reduceMotion, SPRING_SOFT)}
                    style={GLASS_SURFACE_STYLE}
                    className="w-full max-w-xl overflow-hidden rounded-3xl border border-[var(--line)] p-6"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                          <Sparkles size={11} aria-hidden />
                          {t('Interaktiv rundvisning', 'Interactive Walkthrough')}
                        </span>
                        <KineticHeadline
                          text={t(`Hvad vil du opleve i ${tenantName}?`, `What would you like to see in ${tenantName}?`)}
                          as="h2"
                          className="mt-3 text-[20px] font-semibold tracking-[-0.02em] text-[var(--text)]"
                        />
                        <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                          <MagnifyingText
                            text={t(
                              'Vælg en vej — så guider vi dig trin for trin gennem den rigtige oplevelse.',
                              'Pick a story below and we will walk you through it step by step.',
                            )}
                            magnifyScale={1.08}
                          />
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={closeGuide}
                        aria-label={t('Luk guide', 'Close guide')}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
                      >
                        <X size={16} />
                      </button>
                    </div>

                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <motion.button
                        type="button"
                        whileHover={reduceMotion ? undefined : { y: -3 }}
                        whileTap={reduceMotion ? undefined : { scale: 0.98 }}
                        transition={springFor(reduceMotion, SPRING)}
                        onClick={() => selectMode('customer')}
                        className="group text-left"
                      >
                        <OpticalLensCard
                          style={GLASS_CARD_STYLE}
                          className="flex h-full flex-col justify-between rounded-2xl border border-[var(--border-subtle)] p-5 transition-colors hover:border-[var(--accent-primary)]"
                        >
                          <div>
                            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                              <Headphones size={18} />
                            </span>
                            <h3 className="mt-3.5 text-[15px] font-semibold text-[var(--text)]">
                              <MagnifyingText
                                text={t('Se hvordan det føles for dine kunder', 'See how it feels for your customer')}
                                magnifyScale={1.08}
                              />
                            </h3>
                            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                              <MagnifyingText
                                text={t(
                                  'Træd i kundens sko: hør AI’en svare på under 1 sekund, stil spørgsmål og se hvordan opkaldet lander hos dig.',
                                  'Step into your customer’s shoes: hear the AI answer in 1 second, ask real questions, and see how leads are captured.',
                                )}
                                magnifyScale={1.08}
                              />
                            </p>
                          </div>
                          <span className="mt-4 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-primary)]">
                            {t('Start kundeoplevelse', 'Experience as customer')}
                            <ArrowRight size={13} />
                          </span>
                        </OpticalLensCard>
                      </motion.button>

                      <motion.button
                        type="button"
                        whileHover={reduceMotion ? undefined : { y: -3 }}
                        whileTap={reduceMotion ? undefined : { scale: 0.98 }}
                        transition={springFor(reduceMotion, SPRING)}
                        onClick={() => selectMode('owner')}
                        className="group text-left"
                      >
                        <OpticalLensCard
                          style={GLASS_CARD_STYLE}
                          className="flex h-full flex-col justify-between rounded-2xl border border-[var(--border-subtle)] p-5 transition-colors hover:border-[var(--accent-primary)]"
                        >
                          <div>
                            <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                              <LayoutDashboard size={18} />
                            </span>
                            <h3 className="mt-3.5 text-[15px] font-semibold text-[var(--text)]">
                              <MagnifyingText
                                text={t('Lær hvordan du bruger din app', 'Learn how to use your app')}
                                magnifyScale={1.08}
                              />
                            </h3>
                            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                              <MagnifyingText
                                text={t(
                                  'Se dit daglige overblik, prøv et testopkald, byg tilbud ud fra mål og styr priser i AI-chatten.',
                                  'Tour your daily overview, run a test call, build quotes from measurements, and update rates in AI chat.',
                                )}
                                magnifyScale={1.08}
                              />
                            </p>
                          </div>
                          <span className="mt-4 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-primary)]">
                            {t('Start ejer-rundvisning', 'Start owner tour')}
                            <ArrowRight size={13} />
                          </span>
                        </OpticalLensCard>
                      </motion.button>
                    </div>
                  </motion.div>
                </motion.div>
              ) : currentStep ? (
                <div className="fixed inset-0 z-50 pointer-events-none" role="dialog" aria-modal="false" aria-label="Product guide">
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

                  <motion.div
                    key={currentStep.id}
                    initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: 10 }}
                    transition={springFor(reduceMotion, SPRING_SOFT)}
                    style={GLASS_SURFACE_STYLE}
                    className="pointer-events-auto fixed bottom-4 left-4 right-4 mx-auto max-w-md overflow-hidden rounded-2xl border border-[var(--line)] sm:left-auto sm:right-6 sm:bottom-6 sm:w-[430px]"
                  >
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
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                            <Sparkles size={11} aria-hidden />
                            {currentStep.chapter}
                          </span>
                          <button
                            type="button"
                            onClick={openChooser}
                            className="text-[11px] font-medium text-[var(--text-muted)] underline-offset-2 hover:text-[var(--text)] hover:underline"
                          >
                            {t('Skift spor', 'Switch path')}
                          </button>
                        </div>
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
                        <KineticHeadline
                          text={currentStep.title}
                          as="h3"
                          className="mt-3 text-[18px] font-semibold leading-snug tracking-[-0.02em] text-[var(--text)]"
                        />
                        <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                          <MagnifyingText text={currentStep.scene} magnifyScale={1.09} />
                        </p>
                      </motion.div>

                      <motion.div
                        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: reduceMotion ? 0 : 0.08 }}
                        className="mt-3.5"
                      >
                        <OpticalLensCard
                          style={GLASS_SUBTLE_STYLE}
                          className="rounded-xl border border-[var(--border-subtle)] p-3.5 text-[12.5px]"
                        >
                          <div className="space-y-2">
                            <div className="flex items-start gap-2 text-[var(--text-secondary)]">
                              <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                              <MagnifyingText text={currentStep.benefit} magnifyScale={1.08} />
                            </div>
                            <div className="flex items-start gap-2 font-medium text-[var(--text)]">
                              <MousePointerClick size={14} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                              <MagnifyingText text={currentStep.tryIt} magnifyScale={1.08} />
                            </div>
                          </div>
                        </OpticalLensCard>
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
                          {activeIndex > 0 ? (
                            <button
                              type="button"
                              onClick={() => goToStep(activeIndex - 1)}
                              className="inline-flex h-9 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]"
                            >
                              <ArrowLeft size={13} />
                              {t('Tilbage', 'Back')}
                            </button>
                          ) : null}

                          {activeIndex < steps.length - 1 ? (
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
