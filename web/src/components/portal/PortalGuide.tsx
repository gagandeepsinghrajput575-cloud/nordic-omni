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
  Video,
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
  showIntroVideo?: boolean;
  previewRoute?: string;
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
  showIntroVideo = false,
  previewRoute,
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
        route: previewRoute ?? '/portal',
        target: '[data-guide="portal-overview"]',
        chapter: t('Kapitel 1 · Dit overblik & nøgletal', 'Chapter 1 · Your front desk & figures'),
        title: t(`Velkommen til ${tenantName}`, `Welcome to ${tenantName}`),
        scene: t(
          'Tænk på denne side som dit morgenoverblik. På 3 sekunder ser du de 4 vigtigste tal: hvor mange kroner der ligger i aktive tilbud, nye henvendelser i dag, hvor mange der er booket, og hvad der haster.',
          'Think of this page as your morning briefing. In 3 seconds you see all 4 key numbers: total kr. in active quotes, new callers today, booked jobs, and anything urgent.',
        ),
        benefit: t(
          'Hvert eneste opkald, SMS og tilbud opdaterer disse tal automatisk — helt uden regneark.',
          'Every call, text, and quote updates these figures automatically—zero spreadsheets.',
        ),
        tryIt: t(
          'Kig på disse 4 nøgletal for at se dagens omsætning i pipelinen med det samme.',
          'Check these 4 numbers anytime to see your live pipeline value right away.',
        ),
      },
    ];

    if (previewRoute) return list;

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
        chapter: t(`Kapitel ${list.length + 1} · Dine kunder & sager`, `Chapter ${list.length + 1} · Leads & job figures`),
        title: t('Hver kunde, billeder og mål samlet ét sted', 'Every caller, photo, and measurement in one place'),
        scene: t(
          'Alle kunder ligger pænt sorteret fra Ny → Kvalificeret → Booket → Vundet. Når du åbner en kunde, ser du deres mål (m², etager, byggeår), billeder og hele opkaldet — og kan sende et skriftligt tilbud eller bede om en 5-stjernet Google-anmeldelse.',
          'Every customer is neatly organized from New → Qualified → Booked → Won. Open anyone to see their exact measurements (m², floors, building year), photos, and call notes—then send a written offer or request a 5-star Google review.',
        ),
        benefit: t(
          'Ingen tabte noter: du ved altid præcis hvad kunden bad om, og hvad sagen er værd i kr.',
          'Zero lost notes: you always know what they asked for and what each job is worth.',
        ),
        tryIt: t(
          'Åbn en kunde her, eller tryk på det lille chat-ikon på profilen for at tale med AI’en om dem.',
          'Open any customer—or tap the small chat icon on their card for an instant AI popup.',
        ),
      });
    }

    if (showChatbot) {
      list.push({
        id: 'owner-assistant',
        route: '/portal/chat',
        target: '[data-guide="ai-assistant"]',
        chapter: t(`Kapitel ${list.length + 1} · Sådan laver du tilbud`, `Chapter ${list.length + 1} · End-to-end quote building`),
        title: t('Tag @kunden og få alle tal regnet ud', 'Tag @customer and get every quote figure'),
        scene: t(
          'Skriv @navn for at tagge en kunde og sig "Lav tilbud". AI’en spørger om de rigtige mål til netop den projekttype (f.eks. m², etager, byggeår) og regner derefter alt ud for dig: Materialer, Arbejdstimer, 25% moms, din Dækningsgrad/Fortjeneste og forventede dage.',
          'Type @name to tag any pipeline customer and hit "Build quote". Your AI asks for the exact measurements for that job type (like m², floors, or building year), then breaks down every figure: Materials, Labor & Hours, 25% VAT, Your Gross Profit & Margin, and Estimated Days.',
        ),
        benefit: t(
          'Den advarer også automatisk om danske regler (f.eks. asbest før 1990) og lader dig ændre priser med én sætning.',
          'It also flags Danish rules automatically (like pre-1990 asbestos) and lets you update prices in one sentence.',
        ),
        tryIt: t(
          'Skriv @ for at tagge en kunde, eller klik "Lær tilbudsagent" for at tilføje dine egne projekttyper.',
          'Type @ to tag a customer, or tap "Teach quote agent" to add your own project types.',
        ),
      });
    }

    if (showSettings) {
      list.push({
        id: 'owner-settings',
        route: '/portal/settings',
        target: 'main',
        chapter: t(`Kapitel ${list.length + 1} · Lær agenten & anmeldelser`, `Chapter ${list.length + 1} · Custom rules & auto-reviews`),
        title: t('Tilpas mål, priser og Auto-Review på 10 sek.', 'Customize measurements, pricing & Auto-Review'),
        scene: t(
          'Under Indstillinger → Agent kan du tilføje dine egne projekttyper og præcise målespørgsmål én gang for alle, så tilbudsagenten altid spørger om dem. Du kan også slå Auto-Review Mode til, så glade kunder automatisk får en høflig Google-anmeldelsesbesked.',
          'In Settings → Agent, add your own project types and measurement questions once so your Quote Agent always asks them. You can also toggle Auto-Review Mode so happy customers automatically receive a polite Google review link when a job finishes.',
        ),
        benefit: t(
          'Din tilbudsagent bliver klogere for hver opgave, og dine priser + timer er altid opdateret.',
          'Your Quote Agent gets smarter for your exact trade, and your prices and hours stay live everywhere.',
        ),
        tryIt: t(
          'Åbn fanen Agent herunder for at tilføje din første brugerdefinerede projekttype.',
          'Open the Agent tab here anytime to add your own custom project types and measurements.',
        ),
      });
    }

    return list;
  }, [tenantName, showCaller, showLeads, showChatbot, showSettings, previewRoute, t]);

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

  const hintKey = `nordic:guide-hint-seen:${tenantSlug}`;
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    if (!showIntroVideo) return;
    try {
      setShowHint(window.localStorage.getItem(hintKey) !== '1');
    } catch {
      setShowHint(true);
    }
  }, [hintKey, showIntroVideo]);

  const openFromToolbar = () => {
    if (showHint) {
      setShowHint(false);
      try {
        window.localStorage.setItem(hintKey, '1');
      } catch { /* Hide for this visit when storage is unavailable. */ }
    }
    openChooser();
  };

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

    let rafId = 0;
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

    const scheduleMeasure = () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(measure);
    };

    const scrollAndMeasure = () => {
      if (pathname === currentStep.route) {
        const el = document.querySelector(currentStep.target) as HTMLElement | null;
        if (el && (el.getBoundingClientRect().top < 120 || el.getBoundingClientRect().bottom > window.innerHeight)) {
          el.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
        }
      }
      scheduleMeasure();
    };

    const timers = [
      window.setTimeout(scrollAndMeasure, 60),
      window.setTimeout(scheduleMeasure, 240),
      window.setTimeout(scheduleMeasure, 520),
    ];
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure);
    };
  }, [currentStep, pathname, reduceMotion]);

  useEffect(() => {
    const onOpenGuide = () => openChooser();
    window.addEventListener('nordic:open-portal-guide', onOpenGuide);
    return () => window.removeEventListener('nordic:open-portal-guide', onOpenGuide);
  }, [openChooser]);

  useEffect(() => {
    if (!mode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeGuide();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, closeGuide]);

  const guideDock = mounted ? document.getElementById('portal-guide-dock') : null;
  const progressPct = steps.length > 0 ? ((activeIndex + 1) / steps.length) * 100 : 0;

  return (
    <>
      {!hiddenButton ? (
        <div className="flex items-center gap-2">
        {showHint && !mode ? (
          <motion.span
            className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-[var(--accent-primary)]"
            animate={reduceMotion ? undefined : { x: [0, 3, 0] }}
            transition={{ duration: 1.4, repeat: Infinity }}
            aria-hidden
          >
            {t('Klik her', 'Click here')} <ArrowRight size={14} />
          </motion.span>
        ) : null}
        <motion.button
          type="button"
          whileHover={reduceMotion ? undefined : { scale: 1.03 }}
          whileTap={reduceMotion ? undefined : { scale: 0.95 }}
          transition={springFor(reduceMotion, SPRING)}
          onClick={openFromToolbar}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 text-[12px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)]"
        >
          <Compass size={13} strokeWidth={1.9} aria-hidden />
          <span>Guide</span>
        </motion.button>
        {showIntroVideo ? (
          <button
            type="button"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 text-xs font-medium text-[var(--accent-primary)] hover:border-[var(--accent-primary)]"
            onClick={() => window.dispatchEvent(new Event('nordic:open-showcase-intro'))}
          >
            <Video size={15} aria-hidden />
            Video
          </button>
        ) : null}
        </div>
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
                    router.push(previewRoute ? `${previewRoute}?view=leads` : `/showcase/${encodeURIComponent(tenantSlug)}`);
                  }}
                  demoActionLabel={previewRoute ? t('Se eksempler i pipeline', 'Explore the sample pipeline') : undefined}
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

                    {showIntroVideo ? (
                      <button
                        type="button"
                        className="btn mt-5 min-h-11 w-full justify-start gap-2"
                        onClick={() => {
                          closeGuide();
                          window.dispatchEvent(new Event('nordic:open-showcase-intro-from-guide'));
                        }}
                      >
                        <Video size={18} aria-hidden />
                        {t('Se introduktionsvideo', 'Watch intro video')}
                      </button>
                    ) : null}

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
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
      {mounted && currentStep && rect ? createPortal(
        <motion.div
          aria-hidden
          initial={false}
          animate={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }}
          transition={springFor(reduceMotion, SPRING_SOFT)}
          className="pointer-events-none fixed z-10 rounded-2xl border-2 border-[var(--accent-primary)]"
        />,
        document.body,
      ) : null}
      {mounted && guideDock ? createPortal(
        <AnimatePresence>
          {currentStep ? (
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: 10 }}
              transition={springFor(reduceMotion, SPRING_SOFT)}
              style={GLASS_SURFACE_STYLE}
              className="max-h-[70dvh] overflow-auto rounded-2xl border border-[var(--line)] xl:sticky xl:top-20"
              role="region"
              aria-label={t('Produktrundvisning', 'Product guide')}
            >
              <div className="h-1 w-full bg-[var(--surface-raised)]">
                <motion.div
                  className="h-full bg-[var(--accent-primary)]"
                  initial={false}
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
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
                  >
                    <X size={15} />
                  </button>
                </div>

                <motion.div
                  initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: reduceMotion ? 0 : 0.04 }}
                >
                  <h3 className="mt-3 text-[18px] font-semibold leading-snug text-[var(--text)]">{currentStep.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    {currentStep.scene}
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
                        {currentStep.benefit}
                      </div>
                      <div className="flex items-start gap-2 font-medium text-[var(--text)]">
                        <MousePointerClick size={14} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                        {currentStep.tryIt}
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
                        className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]"
                      >
                        <ArrowLeft size={13} />
                        {t('Tilbage', 'Back')}
                      </button>
                    ) : null}

                    {activeIndex < steps.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => goToStep(activeIndex + 1)}
                        className="btn btn-accent min-h-11 rounded-xl px-3.5 text-[12px]"
                      >
                        {t('Næste', 'Next')}
                        <ArrowRight size={13} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={closeGuide}
                        className="btn btn-accent min-h-11 rounded-xl px-3.5 text-[12px]"
                      >
                        {t('Færdig', 'Got it')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>,
        guideDock,
      ) : null}
    </>
  );
}
