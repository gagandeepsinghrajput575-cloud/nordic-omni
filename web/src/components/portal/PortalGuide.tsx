'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useFocusTrap } from '@/components/ui/overlay';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  Headphones,
  MousePointerClick,
  PlayCircle,
  Video,
  X,
} from 'lucide-react';
import { SPRING_SOFT, springFor } from '@/lib/motion/springs';
import { buttonClass } from '@/components/ui/form';
import dynamic from 'next/dynamic';

// The two story players are large and only mount after the owner opens them,
// so they load on demand instead of shipping with every page that shows Guide.
const CustomerJourneyTheater = dynamic(
  () => import('@/components/portal/CustomerJourneyTheater').then((m) => m.CustomerJourneyTheater),
  { ssr: false },
);
const OwnerStoryPlayer = dynamic(
  () => import('@/components/portal/owner-story/OwnerStoryPlayer').then((m) => m.OwnerStoryPlayer),
  { ssr: false },
);

const STORAGE_MODE_KEY = 'nordic_portal_guide_mode';
const STORAGE_STEP_KEY = 'nordic_portal_guide_step';

type GuideMode = 'choose' | 'owner-story' | 'customer' | 'owner';

// AppShell mounts `toolbar` in both mobile (lg:hidden) and desktop (hidden lg:block) headers.
// Ensure strictly one mounted PortalGuide instance owns global events, sessionStorage, and portals.
let nextGuideInstanceId = 1;
let activeGuideHostId: number | null = null;
const hostChangeListeners = new Set<() => void>();

function claimGuideHost(id: number): boolean {
  if (activeGuideHostId === null) {
    activeGuideHostId = id;
  }
  return activeGuideHostId === id;
}

function releaseGuideHost(id: number) {
  if (activeGuideHostId !== id) return;
  activeGuideHostId = null;
  hostChangeListeners.forEach((notify) => notify());
}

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
  const searchParams = useSearchParams();
  const asking = searchParams.get('guideQuestion') === '1';
  const prospectToken = searchParams.get('p');
  const routeWithSession = useCallback((route: string) => {
    if (!previewRoute || !prospectToken) return route;
    const [path, query] = route.split('?');
    const params = new URLSearchParams(query);
    params.set('p', prospectToken);
    return `${path}?${params}`;
  }, [previewRoute, prospectToken]);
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
    const overview = previewRoute ?? '/portal';
    const assistant = previewRoute ? `${previewRoute}?view=assistant` : '/portal/chat';
    const leads = previewRoute ? `${previewRoute}?view=leads` : '/portal/leads';
    const settings = previewRoute ? `${previewRoute}?view=settings` : '/portal/settings';
    const chatTarget = previewRoute ? '#prospect-chat' : '[data-guide="ai-assistant"]';
    return [
      {
        id: 'today',
        route: overview,
        target: '[data-guide="portal-overview"]',
        chapter: t('1 · I dag', '1 · Today'),
        title: t('Start dagen med fuldt overblik', 'Start your day in 10 seconds'),
        scene: t(
          'I dag samler din pipelineværdi, bookede besigtigelser og akutte sager på én skærm — så du ser, hvad der kræver dig først, uden at gennemgå telefonsvarere.',
          'Today brings your pipeline value, booked site visits, and urgent cases onto one screen — so you see what needs you first without digging through voicemails.',
        ),
        benefit: t(
          'Du fanger akutte opgaver straks og kender værdien af dine igangværende henvendelser.',
          'Spot urgent jobs immediately and know the value of every open enquiry.',
        ),
        tryIt: t(
          'Se nøgletallene og de seneste kunder her på I dag.',
          'Scan the key numbers and recent callers here on Today.',
        ),
      },
      {
        id: 'setup',
        route: showChatbot || previewRoute ? assistant : settings,
        target: showChatbot || previewRoute ? chatTarget : 'main',
        chapter: t('2 · Opsætning', '2 · Setup'),
        title: t('Lær receptionisten dine regler', 'Set up your receptionist'),
        scene: t(
          'I AI Assistent fortæller du bare med dine egne ord, hvilke opgaver du tager ind, hvor du kører hen, og hvad du vil vide før en besigtigelse. Ingen tunge menuer.',
          'In AI Assistant, simply explain in your own words which jobs you take on, where you work, and what you want collected before a site visit. No complex forms.',
        ),
        benefit: t(
          'Receptionisten bruger dine egne regler på hvert eneste opkald fra dag ét.',
          'Your receptionist follows your exact rules on every call from day one.',
        ),
        tryIt: t(
          'Fortæl assistenten, hvad kunderne typisk spørger om.',
          'Tell the assistant what customers usually ask.',
        ),
      },
      ...(showCaller || previewRoute ? [{
        id: 'voice',
        route: previewRoute ? assistant : '/portal/simulator',
        target: previewRoute ? '[data-guide="prospect-call"]' : '[data-guide="test-ai"]',
        chapter: t('3 · Prøveopkald', '3 · Test call'),
        title: t('Ring op som en rigtig kunde', 'Call as a customer'),
        scene: t(
          'Prøv selv at ringe ind som boligejer. Stil et typisk spørgsmål om pris eller tid — og afbryd den gerne midt i en sætning for at mærke, hvor naturligt den svarer.',
          'Try calling in like a real homeowner. Ask a typical question about pricing or availability — and interrupt mid-sentence to hear how naturally it responds.',
        ),
        benefit: t(
          'Du hører præcis, hvordan dine kunder bliver mødt, og hvilke detaljer der bliver afklaret.',
          'Hear exactly how callers are greeted and which details the receptionist captures.',
        ),
        tryIt: t(
          'Åbn stemmetesten og stil et spørgsmål som en kunde.',
          'Start the voice test and ask a question as a customer.',
        ),
      }] : []),
      ...(showLeads || previewRoute ? [{
        id: 'intake',
        route: leads,
        target: '[data-guide="leads-board"]',
        chapter: t('4 · Kunder & Pipeline', '4 · Leads & Pipeline'),
        title: t('Se præcis hvad kunden bad om', 'See what the customer asked for'),
        scene: t(
          'Når opkaldet slutter, lander sagen automatisk her med kundens navn, telefonnummer, opgavesammendrag og anslået værdi. Klik på en sag for at se hele billedet eller ringe tilbage med ét tryk.',
          'When the call ends, the enquiry lands here automatically with the caller name, phone number, job summary, and estimated value. Click any lead to inspect the full dossier or call back in one tap.',
        ),
        benefit: t(
          'Du ringer tilbage forberedt — og slipper for spildte besigtigelser og løse sedler.',
          'Call back with full context — no more wasted drives or scribbled notes.',
        ),
        tryIt: t(
          'Klik på en sag i Kunder & Pipeline for at åbne kundedossieret.',
          'Click a lead in Leads & Pipeline to open its dossier.',
        ),
      }] : []),
      ...(showChatbot || previewRoute ? [{
        id: 'quote',
        route: assistant,
        target: chatTarget,
        chapter: t('5 · Tilbud & opfølgning', '5 · Quotes & follow-up'),
        title: t('Fra besigtigelse til tilbudsudkast', 'Turn a site visit into a quote draft'),
        scene: t(
          'Efter besigtigelsen giver du bare assistenten mål og materialer — så får du et struktureret tilbudsudkast inkl. moms, som du selv gennemgår og godkender før afsendelse.',
          'After a site visit, give the assistant your measurements and scope — it prepares a structured VAT-inclusive quote draft that you review and approve before anything is sent.',
        ),
        benefit: t(
          'Du sparer aftenarbejdet på kontoret og bevarer fuld kontrol over prisen.',
          'Cut out evening admin while keeping full control over every price.',
        ),
        tryIt: t(
          'Spørg assistenten, hvad den behøver til et udkast eller en anmeldelse.',
          'Ask the assistant what it needs for a draft or post-job review.',
        ),
      }] : []),
      ...(showSettings || previewRoute ? [{
        id: 'settings',
        route: settings,
        target: previewRoute ? '[data-guide="showcase-settings"]' : 'main',
        chapter: t('6 · Indstillinger & app', '6 · Settings & app'),
        title: t('Hent appen, hjemmesideknap & fulde detaljer', 'Install the app, site button & full details'),
        scene: t(
          'Under Indstillinger kan du installere appen på telefonen og kopiere din hjemmesideknap. Vil du se mere, klikker du blot på Åbningstider & opkaldsregler eller Det receptionisten allerede ved for at åbne fuld 7-dages plan, prisliste, vidensbase og AI-profil.',
          'In Settings you can install the app on your phone and copy your website button. Whenever you want the full details, click Opening hours & call routing or What your receptionist already knows to open the 7-day schedule, price list, knowledge base, and AI profile.',
        ),
        benefit: t(
          'Oversigten forbliver rolig til daglig — og fuld manuel kontrol ligger ét klik væk, når du vil tjekke noget.',
          'The overview stays calm day to day — while full manual control sits one click away whenever you want to inspect it.',
        ),
        tryIt: t(
          'Klik på Åbningstider & opkaldsregler eller Det receptionisten allerede ved nederst på siden.',
          'Click Opening hours & call routing or What your receptionist already knows at the bottom of the page.',
        ),
      }] : []),
    ];
  }, [showCaller, showLeads, showChatbot, showSettings, previewRoute, t]);

  const [mounted, setMounted] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const instanceIdRef = useRef<number>(0);
  const [mode, setMode] = useState<GuideMode | null>(null);
  const [activeIndex, setActiveIndex] = useState<number>(0);

  useEffect(() => {
    setMounted(true);
    const id = instanceIdRef.current || (instanceIdRef.current = nextGuideInstanceId++);
    const syncHost = () => setIsHost(claimGuideHost(id));
    syncHost();
    hostChangeListeners.add(syncHost);
    return () => {
      hostChangeListeners.delete(syncHost);
      releaseGuideHost(id);
    };
  }, []);

  useEffect(() => {
    if (!isHost) return;
    try {
      const savedMode = window.sessionStorage.getItem(STORAGE_MODE_KEY) as GuideMode | null;
      const savedStep = Number(window.sessionStorage.getItem(STORAGE_STEP_KEY) ?? '0');
      if (savedMode === 'owner-story' || savedMode === 'customer' || savedMode === 'owner' || savedMode === 'choose') {
        setMode(savedMode);
        setActiveIndex(Number.isInteger(savedStep) && savedStep >= 0 ? savedStep : 0);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [isHost]);

  const steps = mode === 'customer' ? customerSteps : mode === 'owner' ? ownerSteps : [];
  const currentStep = isHost && mode === 'owner' ? steps[activeIndex] ?? null : null;

  const closeGuide = useCallback(() => {
    setMode(null);
    setActiveIndex(0);
    try {
      window.sessionStorage.removeItem(STORAGE_MODE_KEY);
      window.sessionStorage.removeItem(STORAGE_STEP_KEY);
    } catch {
      // Ignore
    }
  }, []);

  const chooseRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(chooseRef, mode === 'choose', closeGuide);

  const handleTryWithOwnBusiness = useCallback(() => {
    closeGuide();
    const targetRoute = previewRoute ? `${previewRoute}?view=assistant` : '/portal/chat';
    if (previewRoute) {
      window.dispatchEvent(new CustomEvent('nordic:prospect-stage', { detail: 'prospect-chat' }));
    }
    const currentUrl = typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '';
    if (currentUrl !== targetRoute) {
      router.push(targetRoute);
      if (previewRoute) {
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('nordic:prospect-stage', { detail: 'prospect-chat' }));
        }, 180);
      }
    }
  }, [closeGuide, previewRoute, router]);

  const selectMode = useCallback(
    (nextMode: 'owner-story' | 'customer' | 'owner') => {
      if (nextMode === 'owner-story' || nextMode === 'customer') {
        setMode(nextMode);
        setActiveIndex(0);
        try {
          window.sessionStorage.setItem(STORAGE_MODE_KEY, nextMode);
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
      if (first && window.location.pathname + window.location.search !== routeWithSession(first.route)) {
        router.push(routeWithSession(first.route));
      }
    },
    [ownerSteps, routeWithSession, router],
  );

  const openChooser = useCallback(() => {
    setMode('choose');
    setActiveIndex(0);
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
      const target = routeWithSession(targetStep.route);
      if (window.location.pathname + window.location.search !== target) {
        router.push(target);
      }
    },
    [steps, routeWithSession, router],
  );

  const askQuestion = () => {
    const target = routeWithSession(previewRoute ? `${previewRoute}?view=assistant` : '/portal/chat');
    router.push(`${target}${target.includes('?') ? '&' : '?'}guideQuestion=1`);
  };

  useEffect(() => {
    if (!isHost || !asking || mode !== 'owner') return;
    const focusComposer = () => {
      window.dispatchEvent(new CustomEvent('nordic:prospect-stage', { detail: 'prospect-chat' }));
      const composer = document.querySelector<HTMLTextAreaElement>('#prospect-chat-input, [data-guide="ai-assistant"] textarea');
      if (!composer) return false;
      composer.focus();
      return true;
    };
    if (focusComposer()) return;
    const observer = new MutationObserver(() => {
      if (focusComposer()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [asking, isHost, mode, pathname]);

  useEffect(() => {
    if (!currentStep || asking || mode !== 'owner') return;
    const [stepPath, query] = currentStep.route.split('?');
    const expected = new URLSearchParams(query);
    if (pathname !== stepPath || searchParams.get('view') !== expected.get('view')) return;

    const attribute = 'data-guide-highlight';
    let highlighted: HTMLElement | null = null;
    let observer: MutationObserver | undefined;
    const attach = () => {
      const target = document.querySelector<HTMLElement>(currentStep.target);
      if (!target || target === highlighted) return;
      highlighted?.removeAttribute(attribute);
      target.setAttribute(attribute, '');
      highlighted = target;
      const box = target.getBoundingClientRect();
      if (box.top < 80 || box.top >= window.innerHeight) {
        target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      }
    };
    const frame = window.requestAnimationFrame(() => {
      const stage = currentStep.target === '#prospect-chat'
        ? 'prospect-chat'
        : currentStep.target.match(/^\[data-guide="(prospect-call|prospect-setup)"\]$/)?.[1];
      if (stage) window.dispatchEvent(new CustomEvent('nordic:prospect-stage', { detail: stage }));
      attach();
      observer = new MutationObserver(attach);
      observer.observe(document.body, { childList: true, subtree: true });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      highlighted?.removeAttribute(attribute);
    };
  }, [currentStep, pathname, searchParams, reduceMotion, asking, mode]);

  useEffect(() => {
    if (!isHost) return;
    const onOpenGuide = () => openChooser();
    const onOpenOwnerStory = () => selectMode('owner');
    window.addEventListener('nordic:open-portal-guide', onOpenGuide);
    window.addEventListener('nordic:open-owner-story', onOpenOwnerStory);
    return () => {
      window.removeEventListener('nordic:open-portal-guide', onOpenGuide);
      window.removeEventListener('nordic:open-owner-story', onOpenOwnerStory);
    };
  }, [isHost, openChooser, selectMode]);

  useEffect(() => {
    if (!isHost || !mode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeGuide();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isHost, mode, closeGuide]);

  const guideDock = mounted && isHost ? document.getElementById('portal-guide-dock') : null;
  const progressPct = steps.length > 0 ? ((activeIndex + 1) / steps.length) * 100 : 0;

  return (
    <>
      {!hiddenButton ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event('nordic:open-portal-guide'))}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-control)] hover:text-[var(--text)] sm:px-3"
          >
            <Compass size={16} strokeWidth={1.5} aria-hidden />
            <span>Guide</span>
          </button>
          {showIntroVideo ? (
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-2.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-control)] hover:text-[var(--text)] sm:px-3"
              onClick={() => window.dispatchEvent(new Event('nordic:open-showcase-intro'))}
            >
              <Video size={16} strokeWidth={1.5} aria-hidden />
              <span>Video</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {mounted && isHost
        ? createPortal(
            <>
              {mode === 'owner-story' ? (
                <OwnerStoryPlayer
                  tenantName={tenantName}
                  isDanish={isDanish}
                  onClose={closeGuide}
                  onTryWithOwnBusiness={handleTryWithOwnBusiness}
                  onSwitchToCustomer={() => selectMode('customer')}
                />
              ) : mode === 'customer' ? (
                <CustomerJourneyTheater
                  tenantName={tenantName}
                  tenantSlug={tenantSlug}
                  isDanish={isDanish}
                  onClose={closeGuide}
                  onTryLiveDemo={() => {
                    closeGuide();
                    const targetRoute = previewRoute ? `${previewRoute}?view=assistant` : `/showcase/${encodeURIComponent(tenantSlug)}`;
                    const currentUrl = typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '';
                    if (currentUrl !== targetRoute) {
                      router.push(targetRoute);
                    }
                  }}
                  demoActionLabel={previewRoute ? t('Prøv receptionisten', 'Try the receptionist') : undefined}
                  onSwitchToOwner={() => selectMode('owner')}
                />
              ) : mode === 'choose' ? (
                <motion.div
                  ref={chooseRef}
                  tabIndex={-1}
                  initial={reduceMotion ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={reduceMotion ? undefined : { opacity: 0 }}
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4"
                  role="dialog"
                  aria-modal="true"
                  aria-label={t('Vælg din guide', 'Choose your guide')}
                >
                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.99 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: 8, scale: 0.99 }}
                    transition={springFor(reduceMotion, SPRING_SOFT)}
                    className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-xl overflow-y-auto overscroll-contain rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 sm:p-6"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-[12px] font-medium text-[var(--muted)]">
                          {t('Rundvisning', 'Walkthrough')}
                        </p>
                        <h2 className="mt-1 text-[20px] font-medium tracking-[-0.02em] text-[var(--text)]">
                          {t(`Hvad vil du opleve i ${tenantName}?`, `What would you like to see in ${tenantName}?`)}
                        </h2>
                        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
                          {t(
                            'Vælg en vej — så guider vi dig trin for trin gennem den rigtige oplevelse.',
                            'Pick a story below and we will walk you through it step by step.',
                          )}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={closeGuide}
                        aria-label={t('Luk guide', 'Close guide')}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
                      >
                        <X size={16} />
                      </button>
                    </div>

                    {showIntroVideo ? (
                      <button
                        type="button"
                        className={`${buttonClass('secondary')} mt-4 !min-h-[44px] w-full justify-start`}
                        onClick={() => {
                          closeGuide();
                          window.dispatchEvent(new Event('nordic:open-showcase-intro-from-guide'));
                        }}
                      >
                        <Video size={16} strokeWidth={1.5} aria-hidden />
                        {t('Se introduktionsvideo', 'Watch intro video')}
                      </button>
                    ) : null}

                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => selectMode('owner')}
                        className="flex h-full flex-col justify-between rounded-xl border border-[var(--accent-line)] bg-[var(--surface-raised)] p-4 text-left transition-colors hover:border-[var(--accent-primary)] sm:p-5"
                      >
                        <div>
                          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                            <PlayCircle size={16} strokeWidth={1.5} aria-hidden />
                          </span>
                          <h3 className="mt-3 text-[15px] font-medium text-[var(--text)]">
                            {t('Sådan bruger du appen', 'How to use the app')}
                          </h3>
                          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                            {t(
                              'Følg de rigtige skærme fra opsætning til opfølgning, og stil spørgsmål undervejs.',
                              'Follow the actual app screens from setup to follow-up, and ask questions along the way.',
                            )}
                          </p>
                        </div>
                        <span className="mt-4 inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent-primary)]">
                          {t('Åbn guiden', 'Open the guide')}
                          <ArrowRight size={13} aria-hidden />
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => selectMode('customer')}
                        className="flex h-full flex-col justify-between rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-left transition-colors hover:border-[var(--border-control)] sm:p-5"
                      >
                        <div>
                          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
                            <Headphones size={16} strokeWidth={1.5} aria-hidden />
                          </span>
                          <h3 className="mt-3 text-[15px] font-medium text-[var(--text)]">
                            {t('Se hvordan det føles for dine kunder', 'See how it feels for your customer')}
                          </h3>
                          <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                            {t(
                              'Træd i kundens sko: hør AI’en svare på under 1 sekund, stil spørgsmål og se hvordan opkaldet lander hos dig.',
                              'Step into your customer’s shoes: hear the AI answer in 1 second, ask real questions, and see how leads are captured.',
                            )}
                          </p>
                        </div>
                        <span className="mt-4 inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--accent-primary)]">
                          {t('Start kundeoplevelse', 'Experience as customer')}
                          <ArrowRight size={13} aria-hidden />
                        </span>
                      </button>
                    </div>


                  </motion.div>
                </motion.div>
              ) : null}
            </>,
            document.body,
          )
        : null}
      {mounted && guideDock ? createPortal(
        <AnimatePresence>
          {currentStep ? (
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: 10 }}
              transition={springFor(reduceMotion, SPRING_SOFT)}
              className="overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)] xl:sticky xl:top-20"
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

              {asking && mode === 'owner' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <span className="text-sm">{t('Spørg assistenten om dette trin.', 'Ask the assistant about this step.')}</span>
                  <button type="button" className={buttonClass('secondary', 'sm', 'min-h-11')} onClick={() => goToStep(activeIndex)}>
                    {t('Fortsæt guiden', 'Resume guide')}
                  </button>
                </div>
              ) : <div className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-md border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
                      {currentStep.chapter}
                    </span>
                    <button
                      type="button"
                      onClick={openChooser}
                      className="text-[12px] font-medium text-[var(--text-muted)] underline-offset-2 transition-colors hover:text-[var(--text)] hover:underline"
                    >
                      {t('Skift spor', 'Switch path')}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={closeGuide}
                    aria-label={t('Luk guide', 'Close guide')}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
                  >
                    <X size={15} />
                  </button>
                </div>

                <motion.div
                  initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: reduceMotion ? 0 : 0.04 }}
                >
                  <h3 className="mt-3 text-[18px] font-medium leading-snug text-[var(--text)]">{currentStep.title}</h3>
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
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3.5 text-[12.5px]">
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
                  </div>
                </motion.div>

                {mode === 'owner' && (previewRoute || showChatbot) && (
                  <button type="button" onClick={askQuestion} className={buttonClass('secondary', 'sm', 'mt-4 min-h-11')}>
                    {t('Spørg om noget', 'Ask a question')}
                  </button>
                )}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3.5">
                  <div className="flex items-center gap-1">
                    {steps.map((s, idx) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => goToStep(idx)}
                        aria-label={s.title}
                        aria-current={idx === activeIndex ? 'step' : undefined}
                        className={`min-h-8 min-w-8 rounded-md px-1 text-xs transition-colors ${
                          idx === activeIndex
                            ? 'bg-[var(--accent-soft)] text-[var(--text)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--surface-raised)]'
                        }`}
                      >{idx + 1}</button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    {activeIndex > 0 ? (
                      <button
                        type="button"
                        onClick={() => goToStep(activeIndex - 1)}
                        className={`${buttonClass('secondary', 'sm')} !min-h-[44px]`}
                      >
                        <ArrowLeft size={13} aria-hidden />
                        {t('Tilbage', 'Back')}
                      </button>
                    ) : null}

                    {activeIndex < steps.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => goToStep(activeIndex + 1)}
                        className={`${buttonClass('primary', 'sm')} !min-h-[44px]`}
                      >
                        {t('Næste', 'Next')}
                        <ArrowRight size={13} aria-hidden />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={closeGuide}
                        className={`${buttonClass('primary', 'sm')} !min-h-[44px]`}
                      >
                        {t('Færdig', 'Got it')}
                      </button>
                    )}
                  </div>
                </div>
              </div>}
            </motion.div>
          ) : null}
        </AnimatePresence>,
        guideDock,
      ) : null}
    </>
  );
}
