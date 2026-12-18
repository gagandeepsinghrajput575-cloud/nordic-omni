'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePhoneLayout } from './usePhoneLayout';
import { createPortal } from 'react-dom';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useFocusTrap } from '@/components/ui/overlay';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Compass,
  Headphones,
  MousePointerClick,
  LayoutDashboard,
  CalendarClock, FileText, Users, Phone, Settings,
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
  const asking = searchParams.get('guideQuestion') === '1'
    && (previewRoute ? searchParams.get('view') === 'assistant' : pathname === '/portal/chat');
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

  const ownerSteps = useMemo<GuideStep[]>(() => {
    const overview = previewRoute ? `${previewRoute}?view=dashboard` : '/portal';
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
      ...(showChatbot || previewRoute ? [{
        id: 'setup',
        route: assistant,
        target: chatTarget,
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
      }] : []),
      ...(showCaller || previewRoute ? [{
        id: 'voice',
        route: previewRoute ? assistant : '/portal/simulator',
        target: previewRoute ? '[data-guide="prospect-call"]' : '#test-receptionist',
        chapter: t('3 · Prøveopkald', '3 · Test call'),
        title: t('Prøv AI-receptionisten', 'Try the AI receptionist'),
        scene: t(
          'I AI-receptionisten kan du både skrive som en kunde og ringe op som boligejer. Stil et typisk spørgsmål om pris eller tid — og afbryd den gerne midt i en sætning for at mærke, hvor naturligt den svarer.',
          'In the AI receptionist you can type as a customer and call in like a homeowner. Ask a typical question about pricing or availability — and interrupt mid-sentence to hear how naturally it responds.',
        ),
        benefit: t(
          'Du hører præcis, hvordan dine kunder bliver mødt, og hvilke detaljer der bliver afklaret.',
          'Hear exactly how callers are greeted and which details the receptionist captures.',
        ),
        tryIt: t(
          'Åbn AI-receptionisten, og prøv stemme- eller teksttesten som en kunde.',
          'Open the AI receptionist and try the voice or text test as a customer.',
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

  const [compact, setCompact] = useState(false);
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
        setActiveIndex(Number.isInteger(savedStep) && savedStep >= 0 && savedStep < ownerSteps.length ? savedStep : 0);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [isHost, ownerSteps.length]);

  const steps = mode === 'owner' ? ownerSteps : [];
  const currentStep = isHost && mode === 'owner' ? steps[activeIndex] ?? null : null;

  const closeGuide = useCallback(() => {
    if (asking) {
      const url = new URL(window.location.href);
      url.searchParams.delete('guideQuestion');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    }
    setCompact(false);
    setMode(null);
    setActiveIndex(0);
    try {
      window.sessionStorage.removeItem(STORAGE_MODE_KEY);
      window.sessionStorage.removeItem(STORAGE_STEP_KEY);
    } catch {
      // Ignore
    }
  }, [asking]);

  const chooseRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(chooseRef, mode === 'choose', closeGuide);

  const handleTryWithOwnBusiness = useCallback(() => {
    closeGuide();
    const targetRoute = routeWithSession(previewRoute ? `${previewRoute}?view=assistant` : '/portal/chat');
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
  }, [closeGuide, previewRoute, routeWithSession, router]);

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
      setCompact(false);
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
      setCompact(false);
      setActiveIndex(clamped);
      try {
        window.sessionStorage.setItem(STORAGE_STEP_KEY, String(clamped));
      } catch {
        // Ignore
      }
      const route = previewRoute && targetStep.id === 'voice'
        ? targetStep.route + '&panel=call' : targetStep.route;
      const target = routeWithSession(route);
      if (window.location.pathname + window.location.search !== target) {
        router.push(target);
      }
    },
    [steps, routeWithSession, router, previewRoute],
  );

  const askQuestion = () => {
    if (previewRoute) window.dispatchEvent(new CustomEvent('nordic:prospect-stage', { detail: 'prospect-chat' }));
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
      const target = document.querySelector<HTMLElement>(currentStep.target)
        ?? (currentStep.id === 'intake' ? document.querySelector<HTMLElement>('#main-content') : null);
      if (!target || target === highlighted) return;
      highlighted?.removeAttribute(attribute);
      target.setAttribute(attribute, '');
      highlighted = target;
      const box = target.getBoundingClientRect();
      const sheet = document.querySelector<HTMLElement>('[data-owner-guide]');
      const bottom = sheet && getComputedStyle(sheet).position === 'fixed'
        ? sheet.getBoundingClientRect().top : window.innerHeight;
      if (box.top < 72 || box.top + Math.min(180, box.height) > bottom) {
        window.scrollTo({
          top: window.scrollY + box.top - 72,
          behavior: reduceMotion ? 'auto' : 'smooth',
        });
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

  const phone = usePhoneLayout();
  const ownerDialog = useRef<HTMLDivElement>(null);
  const fullStep = phone && Boolean(currentStep) && !asking && !compact;
  useFocusTrap(ownerDialog, fullStep, closeGuide);
  const stepIcon = { today: LayoutDashboard, setup: CalendarClock, voice: Phone,
    intake: Users, quote: FileText, settings: Settings };
  const StepIcon = stepIcon[currentStep?.id as keyof typeof stepIcon] ?? LayoutDashboard;
  const revealStep = () => {
    setCompact(true);
    if (!currentStep) return;
    requestAnimationFrame(() => {
      const section = document.querySelector<HTMLElement>(currentStep.target);
      const control = section?.querySelector<HTMLElement>(
        currentStep.id === 'setup' || currentStep.id === 'quote' ? 'textarea' :
        currentStep.id === 'voice' ? 'button:not([disabled])' :
        currentStep.id === 'intake' ? 'tbody button, tbody a' : '[data-guide-action]'
      );
      (control ?? section)?.scrollIntoView({ block: control ? 'center' : 'start', behavior: reduceMotion ? 'instant' : 'smooth' });
    });
  };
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
                  onTryLiveDemo={showCaller || previewRoute ? () => {
                    closeGuide();
                    const targetRoute = routeWithSession(previewRoute ? `${previewRoute}?view=assistant&panel=call` : '/portal/simulator');
                    if (previewRoute) window.dispatchEvent(new CustomEvent('nordic:prospect-stage', { detail: 'prospect-call' }));
                    const currentUrl = typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '';
                    if (currentUrl !== targetRoute) {
                      router.push(targetRoute);
                    }
                  } : undefined}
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
                  className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-3 sm:p-4"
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
                    <div className="mb-5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-[var(--text-secondary)]">{tenantName}</p>
                        <h2 className="display mt-1 text-2xl font-semibold tracking-tight">
                          {t('Vælg din guide', 'Choose your guide')}
                        </h2>
                      </div>
                      <button type="button" onClick={closeGuide} aria-label={t('Luk guide', 'Close guide')}
                        className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--surface-raised)]">
                        <X size={18} />
                      </button>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {([
                        ['owner', LayoutDashboard, t('Sådan bruger du appen', 'How to use the app'),
                          t('Følg en sag fra første opkald til opfølgning i din egen app.', 'Follow a lead from the first call to follow-up in your app.')],
                        ['customer', Headphones, t('Kundens oplevelse', 'The customer experience'),
                          t('Se, hvad kunden oplever fra Google til den sidste anmeldelse.', 'See what happens from the first Google search to the final review.')],
                      ] as const).map(([track, Icon, title, summary]) => (
                        <button key={track} type="button" onClick={() => selectMode(track)}
                          className="group overflow-hidden rounded-2xl border border-[var(--line)] text-left hover:border-[var(--accent-primary)]">
                          <span aria-hidden className="flex h-24 items-center justify-center gap-4 overflow-hidden bg-[var(--surface-raised)] text-[var(--accent-primary)] sm:h-32">
                            {track === 'owner' ? (
                              <span className="mt-5 flex w-44 items-end gap-2 rounded-t-xl border border-[var(--line)] bg-[var(--panel)] p-3 shadow-sm">
                                <span className="mr-2 grid gap-2"><Icon size={18}/><span className="h-1 w-9 rounded bg-[var(--line)]"/><span className="h-1 w-6 rounded bg-[var(--line)]"/></span>
                                {[18,32,24,40,52].map(h => <span key={h} style={{height:h}} className="flex-1 rounded-t bg-current opacity-50 last:opacity-100"/>)}
                              </span>
                            ) : (
                              <span className="flex items-center gap-3 rounded-full border border-[var(--line)] bg-[var(--panel)] p-2 pr-5 shadow-sm">
                                <span className="grid size-11 place-items-center rounded-full bg-[var(--accent-primary)] text-[var(--accent-contrast)]"><Icon size={21}/></span>
                                <span className="flex items-center gap-1">{[6,12,22,14,30,20,8,14,26,34,20,10,16,8,4].map((h,i) =>
                                  <span key={i} style={{height:h}} className="w-1 rounded-full bg-current"/>)}</span>
                              </span>
                            )}
                          </span>
                          <span className="block p-4">
                            <span className="flex items-center justify-between gap-2 text-base font-semibold">{title}<ArrowRight size={18} className="shrink-0 text-[var(--accent-primary)]"/></span>
                            <span className="mt-1 block text-sm leading-5 text-[var(--text-secondary)]">{summary}</span>
                          </span>
                        </button>
                      ))}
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
              ref={ownerDialog}
              aria-modal={fullStep || undefined}
              data-owner-guide={asking || compact ? 'compact' : 'expanded'}
              className="flex max-h-[calc(100dvh-6rem)] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)] xl:sticky xl:top-20 max-xl:fixed max-xl:inset-x-0 max-xl:bottom-[var(--portal-tabbar-h)] max-xl:z-[60] max-xl:max-h-[53dvh] max-xl:rounded-b-none max-xl:border-x-0 max-xl:border-b-0 max-xl:pb-[env(safe-area-inset-bottom)] max-xl:shadow-[0_-16px_40px_rgb(0_0_0/_.18)]"
              role={fullStep ? 'dialog' : 'region'}
              aria-label={t('Produktrundvisning', 'Product guide')}
            >
              <div className="h-1 w-full shrink-0 bg-[var(--surface-raised)]">
                <motion.div
                  className="h-full w-full origin-left bg-[var(--accent-primary)]"
                  initial={false}
                  animate={{ scaleX: progressPct / 100 }}
                  transition={springFor(reduceMotion, SPRING_SOFT)}
                />
              </div>

              {asking && mode === 'owner' ? (
                <div className="flex items-center justify-between gap-2 px-4 py-2">
                  <button type="button" className={buttonClass('secondary', 'sm', 'min-h-11')} onClick={() => goToStep(activeIndex)}>
                    {t('Fortsæt guiden', 'Resume guide')}
                  </button>
                  <button type="button" onClick={closeGuide} aria-label={t('Luk guide','Close guide')} className="grid size-11 place-items-center"><X size={17}/></button>
                </div>
              ) : <div className="flex min-h-0 flex-col px-4">
                <div className="flex shrink-0 items-center justify-between gap-1 py-1">
                  {compact && phone && <button type="button" className="min-h-11 text-sm font-semibold" onClick={() => setCompact(false)}>{t('Fortsæt','Resume')}</button>}
                  <button type="button" onClick={() => compact ? setCompact(false) : revealStep()}
                    aria-expanded={!compact} aria-label={compact ? t('Vis trin','Expand step') : t('Minimer guide','Minimize guide')}
                    className="flex min-h-11 min-w-0 items-center gap-1 text-sm font-semibold text-[var(--accent-primary)]">
                    <ChevronDown size={17} className={compact ? 'shrink-0 rotate-180' : 'shrink-0'} />
                    <span className="truncate">{activeIndex+1} · {currentStep.chapter.replace(/^\d+ · /, '')}</span>
                  </button>
                  <button type="button" onClick={openChooser} className="ml-auto min-h-11 shrink-0 px-1 text-[13px] text-[var(--text-secondary)]">
                    {t('Skift spor', 'Switch path')}
                  </button>
                  <button type="button" onClick={closeGuide} aria-label={t('Luk guide','Close guide')} className="grid size-11 shrink-0 place-items-center">
                    <X size={17} />
                  </button>
                </div>
                {!compact && <>
                  <div key={currentStep.id} className="min-h-0 overflow-y-auto overscroll-contain pb-3 max-sm:flex-1">
                    {phone && <div className="mb-5 flex items-center gap-3 pt-4">
                      <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent-primary)]"><StepIcon size={26}/></span>
                      <span className="truncate text-sm text-[var(--text-secondary)]">{tenantName}</span>
                    </div>}
                    <motion.div
                      key={`${currentStep.id}-scene`}
                      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: reduceMotion ? 0 : 0.04 }}
                    >
                      <h3 className="mt-1 text-[19px] max-sm:text-2xl max-sm:font-semibold font-medium leading-snug text-[var(--text)]">{currentStep.title}</h3>
                      <p className="mt-1.5 text-sm leading-5 max-sm:mt-3 max-sm:text-base max-sm:leading-6 text-[var(--text-secondary)]">
                        {currentStep.scene}
                      </p>
                    </motion.div>

                    <motion.div
                      key={`${currentStep.id}-benefit`}
                      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: reduceMotion ? 0 : 0.08 }}
                      className="mt-3"
                    >
                      <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3 text-[13px]">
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
                  </div>
                  {phone && <button type="button" onClick={revealStep} className={buttonClass('secondary','md','mb-3 min-h-12 w-full shrink-0')}>
                    <MousePointerClick size={17}/>{t('Vis mig i appen','Show me in the app')}
                  </button>}
                  <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--line)] py-2">
                    <label className="relative flex h-11 w-20 items-center justify-center gap-1 rounded-lg bg-[var(--surface-raised)] text-sm font-medium focus-within:ring-2">
                      {activeIndex+1} / {steps.length} <ChevronDown size={14} aria-hidden />
                      <select value={activeIndex} onChange={e => goToStep(Number(e.target.value))}
                      aria-label={t('Gå til trin', 'Go to step')}
                      className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0">
                      {steps.map((step, idx) => (
                        <option key={step.id} value={idx}>{idx + 1}/{steps.length} · {step.title}</option>
                      ))}
                      </select>
                    </label>
                    <div className="flex items-center gap-2">
                      {activeIndex > 0 ? (
                        <button
                          type="button"
                          onClick={() => goToStep(activeIndex - 1)}
                          className={buttonClass('secondary', 'sm', '!min-h-11 !min-w-11')}
                        >
                          <ArrowLeft size={13} aria-hidden />
                          <span className="max-sm:sr-only">{t('Tilbage', 'Back')}</span>
                        </button>
                      ) : null}

                      {activeIndex < steps.length - 1 ? (
                        <button
                          type="button"
                          onClick={() => goToStep(activeIndex + 1)}
                          className={`${buttonClass('primary', 'sm')} guide-next !min-h-12 px-5 text-sm font-semibold max-sm:flex-1`}
                        >
                          {t('Næste', 'Next')}
                          <ArrowRight size={13} aria-hidden />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={closeGuide}
                          className={`${buttonClass('primary', 'sm')} guide-next !min-h-12 px-5 text-sm font-semibold max-sm:flex-1`}
                        >
                          {t('Færdig', 'Got it')}
                        </button>
                      )}
                    </div>
                  </div>
                </>}
              </div>}
            </motion.div>
          ) : null}
        </AnimatePresence>,
        guideDock,
      ) : null}
    </>
  );
}
