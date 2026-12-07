'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  MapPin,
  MessageSquare,
  MousePointerClick,
  Pause,
  Phone,
  Play,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import {
  EASE_EXIT,
  SPRING,
  SPRING_CURSOR,
  SPRING_SNAP,
  SPRING_SOFT,
  springFor,
  staggerFor,
} from '@/lib/motion/springs';
import {
  GLASS_CARD_STYLE,
  GLASS_SUBTLE_STYLE,
  GLASS_SURFACE_STYLE,
  KineticHeadline,
  MagnifyingText,
  OpticalLensCard,
} from '@/components/portal/TheaterPrimitives';

interface SceneBeat {
  step: string;
  label: string;
}

interface JourneyScene {
  id: string;
  act: string;
  headline: string;
  story: string;
  beats: SceneBeat[];
  highlight: string;
  cursor: { x: number; y: number };
  durationMs: number;
}

export interface CustomerJourneyTheaterProps {
  tenantName: string;
  tenantSlug: string;
  isDanish: boolean;
  onClose: () => void;
  onTryLiveDemo: () => void;
  onSwitchToOwner: () => void;
}

function AnimatedCursor({
  x,
  y,
  clicking,
  reduceMotion,
}: {
  x: number;
  y: number;
  clicking: boolean;
  reduceMotion: boolean;
}) {
  const prevX = useRef(x);
  const [tilt, setTilt] = useState(0);

  useEffect(() => {
    const dx = x - prevX.current;
    prevX.current = x;
    if (Math.abs(dx) < 1) return;
    setTilt(Math.max(-12, Math.min(12, dx * 0.22)));
    const timer = window.setTimeout(() => setTilt(0), 340);
    return () => window.clearTimeout(timer);
  }, [x]);

  if (reduceMotion) return null;

  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute z-30"
      animate={{
        left: `${x}%`,
        top: `${y}%`,
        rotate: clicking ? -10 : tilt,
      }}
      transition={{
        left: SPRING_CURSOR,
        top: SPRING_CURSOR,
        rotate: SPRING_SNAP,
      }}
    >
      <div className="relative">
        {/* Soft glowing cursor halo */}
        <motion.span
          animate={{
            scale: clicking ? 1.45 : 1,
            opacity: clicking ? 0.5 : 0.25,
          }}
          transition={SPRING_SNAP}
          className="absolute -left-3 -top-3 h-10 w-10 rounded-full bg-[var(--accent-primary)] blur-md"
        />

        {/* Squash-and-stretch pointer SVG */}
        <motion.div
          animate={{
            scaleX: clicking ? 0.84 : 1,
            scaleY: clicking ? 0.88 : 1,
            y: clicking ? 1.5 : 0,
          }}
          transition={SPRING_SNAP}
          className="relative origin-top-left"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="drop-shadow-lg">
            <path
              d="M4 3L19 11L12.5 13.5L10 20L4 3Z"
              fill="currentColor"
              className="text-[var(--text)]"
              stroke="var(--panel)"
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
          </svg>
        </motion.div>

        {/* Double-ring click shockwave */}
        <AnimatePresence>
          {clicking ? (
            <>
              <motion.span
                key="ring-inner"
                initial={{ scale: 0.35, opacity: 0.9 }}
                animate={{ scale: 2.2, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
                className="absolute -left-2.5 -top-2.5 h-7 w-7 rounded-full border-2 border-[var(--accent-primary)]"
              />
              <motion.span
                key="ring-outer"
                initial={{ scale: 0.3, opacity: 0.65 }}
                animate={{ scale: 2.9, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.62, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="absolute -left-2.5 -top-2.5 h-7 w-7 rounded-full border border-[var(--accent-primary)]"
              />
            </>
          ) : null}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

export function CustomerJourneyTheater({
  tenantName,
  tenantSlug,
  isDanish,
  onClose,
  onTryLiveDemo,
  onSwitchToOwner,
}: CustomerJourneyTheaterProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const t = useCallback((da: string, en: string) => (isDanish ? da : en), [isDanish]);

  const scenes = useMemo<JourneyScene[]>(
    () => [
      {
        id: 'discovery',
        act: t('Akt 1 · Google & Hjemmeside', 'Act 1 · Google & Website'),
        headline: t(
          'Kunden ser at du har **åbent 24/7**',
          'They spot **24/7 availability** right away',
        ),
        story: t(
          `En kunde finder ${tenantName} på Google eller din hjemmeside. I stedet for "Lukket til i morgen" ser de **døgnåben hjælp** — og kan trykke direkte.`,
          `A customer finds ${tenantName} on your Website or Google Business Profile. Instead of "Closed until 8 AM", they see **live 24/7 availability** and tap right in.`,
        ),
        beats: [
          {
            step: '01',
            label: t(
              'Finder dig på **Google Maps** eller din hjemmeside.',
              'Finds you on **Google Search** or your website.',
            ),
          },
          {
            step: '02',
            label: t(
              'Ser **Åben 24/7** i stedet for en lukket telefonsvarer.',
              'Sees **Open 24/7** instead of a closed voicemail box.',
            ),
          },
          {
            step: '03',
            label: t(
              'Trykker **Ring nu** eller **Send SMS** på ét sekund.',
              'Taps **Call Now** or **Message (SMS)** in one second.',
            ),
          },
        ],
        highlight: t(
          'Fra Google-søgning til **direkte besked** på 2 sekunder.',
          'From Google search to **direct message** in 2 seconds.',
        ),
        cursor: { x: 74, y: 54 },
        durationMs: 6500,
      },
      {
        id: 'pickup',
        act: t('Akt 2 · Mobilopkald & Svar', 'Act 2 · Mobile Call Pickup'),
        headline: t(
          'Receptionisten tager den på **første ring**',
          'Your AI receptionist picks up **immediately**',
        ),
        story: t(
          'Kunden trykker "Ring nu" på mobilen. Din AI svarer med det samme på **naturligt sprog** — roligt, varmt og menneskeligt.',
          'They tap Call Now on their phone. Your AI receptionist picks up on the **first ring**, answering warmly in natural speech.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              'Forbundet på **0,8 sekunder** — nul ventemusik.',
              'Connected in **0.8 seconds** — zero hold music.',
            ),
          },
          {
            step: '02',
            label: t(
              'Svarer roligt på **priser, åbningstider og område**.',
              'Answers **pricing, hours, and service area** naturally.',
            ),
          },
          {
            step: '03',
            label: t(
              'Kunden kan **afbryde midt i sætningen** som et menneske.',
              'Handles **natural interruptions** just like a real person.',
            ),
          },
        ],
        highlight: t(
          'Ingen ventetid, ingen telefonsvarer, **ingen mistet kunde**.',
          'Zero hold music, zero voicemail, **zero lost callers**.',
        ),
        cursor: { x: 52, y: 66 },
        durationMs: 6500,
      },
      {
        id: 'sms_projects',
        act: t('Akt 3 · SMS med tidligere projekter', 'Act 3 · Permission + Past Projects'),
        headline: t(
          'Spørger høfligt om lov til at **sende eksempler**',
          'Asks permission, then **texts past work**',
        ),
        story: t(
          'Under samtalen spørger AI’en høfligt om lov til at sende **billeder af tidligere projekter** direkte på SMS. Kunden siger ja.',
          'Mid-call, your AI politely asks to share **photos of past projects** right on SMS. They say yes—and proof lands instantly.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              'Spørger **høfligt om lov** før den sender noget.',
              'Asks **polite permission** before texting anything.',
            ),
          },
          {
            step: '02',
            label: t(
              'Sender **ægte projektbilleder** og anmeldelser på SMS.',
              'Delivers **real project photos** and ratings via SMS.',
            ),
          },
          {
            step: '03',
            label: t(
              'Vedhæfter **garanti og tidsplan** i samme tråd.',
              'Includes **warranty & timeline** in the same thread.',
            ),
          },
        ],
        highlight: t(
          'Bygger **tillid i sekundet** med ægte billeder på SMS.',
          'Builds **instant trust** right inside their text messages.',
        ),
        cursor: { x: 28, y: 76 },
        durationMs: 7000,
      },
      {
        id: 'quote_priority',
        act: t('Akt 4 · Hurtigt tilbud & VIP-prioritet', 'Act 4 · Fast Quote & Priority'),
        headline: t(
          'Detaljeret tilbud + **ejeren sætter dem i prioritet**',
          'Detailed fast quote + **owner priority**',
        ),
        story: t(
          'Efter et par hurtige spørgsmål sender AI’en et **klart prisoverslag** — og fortæller at ejeren har sat dem som prioritet.',
          'After quick follow-up questions, the customer gets a **transparent quote**—and hears your owner put them on priority.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              'Opdeler **materialer og arbejdstid** overskueligt.',
              'Breaks down **materials & craftsmanship** cleanly.',
            ),
          },
          {
            step: '02',
            label: t(
              'Viser **samlet pris inkl. moms** uden overraskelser.',
              'Shows **VAT-inclusive total** with zero guesswork.',
            ),
          },
          {
            step: '03',
            label: t(
              'Giver en varm **VIP-besked fra ejeren**.',
              'Adds a personal **owner priority note**.',
            ),
          },
        ],
        highlight: t(
          'Personlig **VIP-følelse** + fuldt gennemskueligt tilbud.',
          'Feels like **VIP personal service** with a transparent quote.',
        ),
        cursor: { x: 76, y: 24 },
        durationMs: 7000,
      },
      {
        id: 'lead_to_booked',
        act: t('Akt 5 · Fra henvendelse til kalender', 'Act 5 · Lead Closed to Booked'),
        headline: t(
          'Fra ny kunde til **booket tid & udført opgave**',
          'From inquiry to **booked slot to work done**',
        ),
        story: t(
          'Kunden godkender, tiden **låses i kalenderen**, og sagen rykker automatisk fra Ny Kunde → Booket → Udført.',
          'The customer locks in a visit time, the lead moves cleanly from **New → Quoted → Booked**, and your crew finishes on schedule.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              '**Ny kunde** gemmes automatisk med opkaldsnoter.',
              '**New lead** saved automatically with call summary.',
            ),
          },
          {
            step: '02',
            label: t(
              '**Tilbud godkendt** og tid låst i kalenderen.',
              '**Quote accepted** and visit locked on your calendar.',
            ),
          },
          {
            step: '03',
            label: t(
              '**Opgave udført** — klar til næste skridt.',
              '**Work completed** — ready for instant follow-up.',
            ),
          },
        ],
        highlight: t(
          'Ikke ét eneste opkald falder **mellem to stole**.',
          'From first tap to finished job without a **single dropped ball**.',
        ),
        cursor: { x: 82, y: 78 },
        durationMs: 6500,
      },
      {
        id: 'review_popup',
        act: t('Akt 6 · Øjeblikkelig Google-anmeldelse', 'Act 6 · Instant Polite Review'),
        headline: t(
          'Høflig popup der **kopierer & sender til Google**',
          'Polite popup → **auto-copy → Google Reviews**',
        ),
        story: t(
          'Så snart opgaven er færdig, får kunden en venlig besked. De vælger stjerner, **teksten kopieres automatisk**, og Google åbner.',
          'The moment the job is marked done, your app sends a polite check-in. They tap their rating, **words auto-copy**, and Google opens.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              'Sendes automatisk **lige når opgaven afsluttes**.',
              'Sent automatically **right when the job finishes**.',
            ),
          },
          {
            step: '02',
            label: t(
              'Kunden skriver 1 sætning — **kopieres med ét tryk**.',
              'Customer writes 1 line — **auto-copied in one tap**.',
            ),
          },
          {
            step: '03',
            label: t(
              '**Google-anmeldelser åbner** klar til indsæt.',
              '**Google Reviews opens** ready to paste and post.',
            ),
          },
        ],
        highlight: t(
          'Flere **5-stjernede Google-anmeldelser** helt uden besvær.',
          'Effortless **5-star Google reviews** right while they are happiest.',
        ),
        cursor: { x: 66, y: 80 },
        durationMs: 7500,
      },
    ],
    [tenantName, t],
  );

  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [cursorClick, setCursorClick] = useState(false);
  const activeScene = scenes[index] ?? scenes[0];

  useEffect(() => {
    if (!playing || reduceMotion) return;
    const clickTimer = window.setTimeout(() => setCursorClick(true), 850);
    const resetTimer = window.setTimeout(() => setCursorClick(false), 1450);
    const nextTimer = window.setTimeout(() => {
      setIndex((curr) => (curr + 1 < scenes.length ? curr + 1 : 0));
    }, activeScene.durationMs);
    return () => {
      window.clearTimeout(clickTimer);
      window.clearTimeout(resetTimer);
      window.clearTimeout(nextTimer);
    };
  }, [index, playing, reduceMotion, scenes.length, activeScene.durationMs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') {
        setPlaying(false);
        setIndex((c) => Math.min(scenes.length - 1, c + 1));
      }
      if (e.key === 'ArrowLeft') {
        setPlaying(false);
        setIndex((c) => Math.max(0, c - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, scenes.length]);

  const progressPct = ((index + 1) / scenes.length) * 100;

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reduceMotion ? undefined : { opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t('Kundeoplevelse', 'Customer Journey')}
    >
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 22, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduceMotion ? undefined : { opacity: 0, y: 14, scale: 0.97 }}
        transition={springFor(reduceMotion, SPRING_SOFT)}
        style={GLASS_SURFACE_STYLE}
        className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[var(--line)]"
      >
        {/* Top timeline bar */}
        <div className="h-1.5 w-full bg-[var(--surface-raised)]/70">
          <motion.div
            className="h-full bg-[var(--accent-primary)]"
            animate={{ width: `${progressPct}%` }}
            transition={springFor(reduceMotion, SPRING_SOFT)}
          />
        </div>

        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
              <Sparkles size={11} aria-hidden />
              {t('Kundens rejse', 'Customer Journey')}
            </span>
            <span className="text-[12.5px] font-medium text-[var(--text-muted)]">{tenantName}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 px-3 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]"
            >
              {playing ? <Pause size={12} /> : <Play size={12} />}
              {playing ? t('Pause', 'Pause') : t('Afspil', 'Auto-play')}
            </button>
            <button
              type="button"
              onClick={onSwitchToOwner}
              className="hidden h-8 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 px-3 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--text)] sm:inline-flex"
            >
              {t('Se ejer-guide', 'Switch to owner guide')}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Luk', 'Close')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {/* Main 2-column cinematic body */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[1.05fr_1.15fr]">
          {/* Left: Storyline, Kinetic Typography & Numbered Micro-Beats */}
          <div className="flex flex-col justify-between border-b border-[var(--border-subtle)] p-6 lg:border-b-0 lg:border-r lg:p-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeScene.id}
                initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -8, transition: EASE_EXIT }}
                transition={springFor(reduceMotion, SPRING_SOFT)}
                className="space-y-4"
              >
                <span className="inline-block font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-primary)]">
                  {activeScene.act} · {index + 1}/{scenes.length}
                </span>

                <KineticHeadline
                  text={activeScene.headline}
                  as="h2"
                  className="display text-[24px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text)] sm:text-[28px]"
                />

                <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  <MagnifyingText text={activeScene.story} magnifyScale={1.12} />
                </p>

                {/* Numbered step-by-step micro-beats */}
                <motion.ol
                  initial={reduceMotion ? false : 'hidden'}
                  animate="show"
                  variants={{
                    hidden: {},
                    show: { transition: staggerFor(reduceMotion, 0.09, 0.08) },
                  }}
                  className="space-y-2 pt-1"
                >
                  {activeScene.beats.map((beat) => (
                    <motion.li
                      key={`${activeScene.id}-${beat.step}`}
                      variants={{
                        hidden: reduceMotion ? { opacity: 1 } : { opacity: 0, x: -10 },
                        show: {
                          opacity: 1,
                          x: 0,
                          transition: springFor(reduceMotion, SPRING),
                        },
                      }}
                    >
                      <OpticalLensCard
                        style={GLASS_SUBTLE_STYLE}
                        className="rounded-xl border border-[var(--border-subtle)] px-3.5 py-2.5 transition-colors hover:border-[var(--accent-line)]"
                      >
                        <div className="flex items-start gap-3">
                          <span className="mt-0.5 inline-flex h-5 min-w-[24px] items-center justify-center rounded-md border border-[var(--accent-line)] bg-[var(--accent-soft)] px-1 font-mono text-[10.5px] font-bold text-[var(--accent-primary)]">
                            {beat.step}
                          </span>
                          <span className="text-[12.5px] leading-snug text-[var(--text-secondary)]">
                            <MagnifyingText text={beat.label} magnifyScale={1.11} />
                          </span>
                        </div>
                      </OpticalLensCard>
                    </motion.li>
                  ))}
                </motion.ol>

                <OpticalLensCard
                  style={GLASS_SUBTLE_STYLE}
                  className="rounded-2xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3.5"
                >
                  <div className="flex items-start gap-2.5 text-[13px] font-medium text-[var(--text)]">
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                    <MagnifyingText text={activeScene.highlight} magnifyScale={1.1} />
                  </div>
                </OpticalLensCard>
              </motion.div>
            </AnimatePresence>

            {/* Scene Navigation & Actions */}
            <div className="mt-6 space-y-4 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  {scenes.map((scene, idx) => (
                    <button
                      key={scene.id}
                      type="button"
                      onClick={() => {
                        setPlaying(false);
                        setIndex(idx);
                      }}
                      aria-label={scene.act}
                      className={`h-2 rounded-full transition-all ${
                        idx === index
                          ? 'w-7 bg-[var(--accent-primary)]'
                          : 'w-2 bg-[var(--border-control)] hover:bg-[var(--text-muted)]'
                      }`}
                    />
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => {
                      setPlaying(false);
                      setIndex((c) => Math.max(0, c - 1));
                    }}
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 px-3 text-[12px] font-medium text-[var(--text)] disabled:opacity-40"
                  >
                    <ArrowLeft size={13} />
                    {t('Tilbage', 'Back')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setIndex((c) => (c + 1 < scenes.length ? c + 1 : 0));
                    }}
                    className="btn btn-accent h-9 rounded-xl px-3.5 text-[12px]"
                  >
                    {index === scenes.length - 1 ? t('Start forfra', 'Replay') : t('Næste', 'Next')}
                    <ArrowRight size={13} />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-4">
                <button
                  type="button"
                  onClick={onTryLiveDemo}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 px-3.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]"
                >
                  <ExternalLink size={13} className="text-[var(--accent-primary)]" />
                  {t(`Prøv rigtig AI-demo for ${tenantSlug}`, 'Try real live AI voice room')}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Animated Visual Stage (Glassy + Ambient Radial Glow + Poppy Cursor) */}
          <div
            className="relative flex min-h-[380px] items-center justify-center overflow-hidden p-5 sm:p-8"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--bg-raised) 70%, transparent)',
              backgroundImage:
                'radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--accent-primary) 14%, transparent), transparent 65%)',
            }}
          >
            <AnimatedCursor
              x={activeScene.cursor.x}
              y={activeScene.cursor.y}
              clicking={cursorClick}
              reduceMotion={reduceMotion}
            />

            <AnimatePresence mode="wait">
              {activeScene.id === 'discovery' ? (
                <motion.div
                  key="stage-discovery"
                  initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12, transition: EASE_EXIT }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="relative w-full max-w-md space-y-3"
                >
                  {/* Google Business Profile Card */}
                  <OpticalLensCard
                    style={GLASS_CARD_STYLE}
                    className="rounded-2xl border border-[var(--line)] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          <MapPin size={11} className="text-[var(--accent-primary)]" />
                          Google Business Profile
                        </span>
                        <h3 className="mt-1 text-[15px] font-semibold text-[var(--text)]">
                          <MagnifyingText text={tenantName} magnifyScale={1.08} />
                        </h3>
                        <p className="mt-0.5 flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
                          <span className="font-semibold text-[var(--text)]">4.9</span>
                          <span className="flex text-[var(--accent-primary)]">
                            {[0, 1, 2, 3, 4].map((i) => (
                              <Star key={i} size={11} className="fill-current" />
                            ))}
                          </span>
                          <span className="text-[var(--text-muted)]">(84)</span>
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[var(--studio-mint)]" />
                        {t('Åben 24/7', 'Open 24/7')}
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <div className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 py-2 text-[12px] font-medium text-[var(--text)]">
                        <Phone size={13} className="text-[var(--accent-primary)]" />
                        {t('Ring nu', 'Call now')}
                      </div>
                      <motion.div
                        animate={cursorClick && !reduceMotion ? { scale: 0.95 } : { scale: 1 }}
                        transition={SPRING_SNAP}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-soft)] py-2 text-[12px] font-semibold text-[var(--accent-primary)]"
                      >
                        <MessageSquare size={13} />
                        {t('Send SMS / Besked', 'Message (SMS)')}
                      </motion.div>
                    </div>
                  </OpticalLensCard>

                  {/* Website 24/7 Bar */}
                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ ...springFor(reduceMotion, SPRING), delay: 0.2 }}
                  >
                    <OpticalLensCard
                      style={GLASS_CARD_STYLE}
                      className="rounded-2xl border border-[var(--line)] px-4 py-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <Globe size={16} className="text-[var(--accent-primary)]" />
                          <div>
                            <p className="text-[12.5px] font-medium text-[var(--text)]">
                              {tenantSlug}.dk
                            </p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {t('AI svarer på sekunder — dag & nat', 'AI answers in seconds — day & night')}
                            </p>
                          </div>
                        </div>
                        <MousePointerClick size={15} className="text-[var(--accent-primary)]" />
                      </div>
                    </OpticalLensCard>
                  </motion.div>
                </motion.div>
              ) : null}

              {activeScene.id === 'pickup' ? (
                <motion.div
                  key="stage-pickup"
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.94, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12, transition: EASE_EXIT }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-[310px]"
                >
                  <OpticalLensCard
                    style={GLASS_CARD_STYLE}
                    className="rounded-[28px] border-2 border-[var(--border-control)] p-4"
                  >
                    <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-[var(--border-subtle)]" />
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 p-2.5 text-[11.5px] text-[var(--text-secondary)]">
                      <span className="block font-mono text-[10px] text-[var(--text-muted)]">
                        SMS · {t('Direkte besked', 'Direct SMS')}
                      </span>
                      <MagnifyingText
                        text={t('“Hej! Kan I se på en opgave hos os?”', '“Hi! Can someone take a look at a job for us?”')}
                        magnifyScale={1.08}
                      />
                    </div>

                    <motion.div
                      initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ ...springFor(reduceMotion, SPRING), delay: 0.3 }}
                      className="mt-4 flex flex-col items-center rounded-2xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-5 text-center"
                    >
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--panel)] text-[var(--accent-primary)] shadow-md">
                        <Phone size={20} />
                      </span>
                      <p className="mt-3 text-[14px] font-semibold text-[var(--text)]">{tenantName}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-[var(--accent-primary)]">
                        {t('Forbundet på 0,8 sek · Live AI', 'Picked up in 0.8s · Live AI')}
                      </p>
                      {/* Animated waveform */}
                      <div className="mt-4 flex h-6 items-center gap-1" aria-hidden>
                        {[0, 1, 2, 3, 4, 5, 6].map((bar) => (
                          <motion.span
                            key={bar}
                            className="w-1 rounded-full bg-[var(--accent-primary)]"
                            style={{ height: 18 }}
                            animate={reduceMotion ? undefined : { scaleY: [0.3, 1, 0.35] }}
                            transition={{ duration: 0.8, repeat: Infinity, delay: bar * 0.1 }}
                          />
                        ))}
                      </div>
                    </motion.div>
                  </OpticalLensCard>
                </motion.div>
              ) : null}

              {activeScene.id === 'sms_projects' ? (
                <motion.div
                  key="stage-sms-projects"
                  initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12, transition: EASE_EXIT }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-md space-y-3"
                >
                  <OpticalLensCard
                    style={GLASS_CARD_STYLE}
                    className="rounded-2xl border border-[var(--line)] p-4"
                  >
                    <div className="space-y-2.5">
                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 p-3 text-[12.5px] text-[var(--text)]">
                        <span className="block font-mono text-[10px] text-[var(--accent-primary)]">
                          {t('AI-receptionist (stemme)', 'AI Receptionist (Voice)')}
                        </span>
                        <MagnifyingText
                          text={t(
                            '“Må jeg have lov til at sende et par billeder af vores **tidligere projekter** og info direkte på din SMS?”',
                            '“By the way, would it be wrong if I shared a few photos of our **past projects** and info right on your SMS?”',
                          )}
                          magnifyScale={1.08}
                        />
                      </div>
                      <motion.div
                        initial={reduceMotion ? false : { opacity: 0, x: 14 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ ...springFor(reduceMotion, SPRING), delay: 0.3 }}
                        className="ml-auto w-fit rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text)]"
                      >
                        {t('“Ja tak, send dem endelig!”', '“Yes please, send them over!”')}
                      </motion.div>
                    </div>
                  </OpticalLensCard>

                  {/* Past projects fanning into SMS */}
                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ ...springFor(reduceMotion, SPRING), delay: 0.55 }}
                    className="grid grid-cols-2 gap-2.5"
                  >
                    <OpticalLensCard
                      style={GLASS_CARD_STYLE}
                      className="-rotate-1 rounded-xl border border-[var(--line)] p-3"
                    >
                      <span className="inline-block rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                        SMS · {t('Tidligere projekt', 'Past Project #1')}
                      </span>
                      <p className="mt-2 text-[12px] font-semibold text-[var(--text)]">
                        <MagnifyingText
                          text={t('Komplet renovering · Frederiksberg', 'Full Renovation · Copenhagen')}
                          magnifyScale={1.08}
                        />
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">4.9 ★ · 14 {t('dage', 'days')}</p>
                    </OpticalLensCard>
                    <OpticalLensCard
                      style={GLASS_CARD_STYLE}
                      className="rotate-1 rounded-xl border border-[var(--line)] p-3"
                    >
                      <span className="inline-block rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                        SMS · {t('Pris & info', 'Info & Warranty')}
                      </span>
                      <p className="mt-2 text-[12px] font-semibold text-[var(--text)]">
                        <MagnifyingText
                          text={t('5 års garanti + fast tidsplan', '5-Year Guarantee + Timeline')}
                          magnifyScale={1.08}
                        />
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{t('Sendt til mobil ✓', 'Delivered to SMS ✓')}</p>
                    </OpticalLensCard>
                  </motion.div>
                </motion.div>
              ) : null}

              {activeScene.id === 'quote_priority' ? (
                <motion.div
                  key="stage-quote"
                  initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12, transition: EASE_EXIT }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-md space-y-3"
                >
                  <OpticalLensCard
                    style={GLASS_CARD_STYLE}
                    className="rounded-2xl border border-[var(--line)] p-5"
                  >
                    <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
                      <div className="flex items-center gap-2">
                        <FileText size={16} className="text-[var(--accent-primary)]" />
                        <span className="text-[13.5px] font-semibold text-[var(--text)]">
                          {t('Detaljeret hurtigt tilbud', 'Detailed Fast Quote')}
                        </span>
                      </div>
                      <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]">
                        {t('VIP-prioritet', 'Priority Slot')}
                      </span>
                    </div>

                    <div className="mt-3 space-y-2 text-[12px] text-[var(--text-secondary)]">
                      <div className="flex justify-between">
                        <span>{t('Materialer & klargøring', 'Materials & prep')}</span>
                        <span className="font-mono font-medium text-[var(--text)]">18.400 DKK</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('Udførelse & arbejdstid', 'Craftsmanship & labor')}</span>
                        <span className="font-mono font-medium text-[var(--text)]">24.600 DKK</span>
                      </div>
                      <div className="flex justify-between border-t border-[var(--border-subtle)] pt-2 text-[13px] font-semibold text-[var(--text)]">
                        <span>{t('Samlet overslag inkl. moms', 'Total estimate incl. VAT')}</span>
                        <span className="font-mono text-[var(--accent-primary)]">43.000 DKK</span>
                      </div>
                    </div>

                    <motion.div
                      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ ...springFor(reduceMotion, SPRING), delay: 0.35 }}
                      className="mt-4 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3 text-[12px] text-[var(--text)]"
                    >
                      <span className="block font-semibold text-[var(--accent-primary)]">
                        {t('Besked fra AI:', 'AI Personal Note:')}
                      </span>
                      <MagnifyingText
                        text={t(
                          '“Vores ejer har **sat dig på prioritet** og fået dette arrangeret hurtigt til dig.”',
                          '“Our owner **put you on priority** and had this arranged quickly for you.”',
                        )}
                        magnifyScale={1.08}
                      />
                    </motion.div>
                  </OpticalLensCard>
                </motion.div>
              ) : null}

              {activeScene.id === 'lead_to_booked' ? (
                <motion.div
                  key="stage-booked"
                  initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12, transition: EASE_EXIT }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-md"
                >
                  <OpticalLensCard
                    style={GLASS_CARD_STYLE}
                    className="rounded-2xl border border-[var(--line)] p-5"
                  >
                    <div className="space-y-3">
                      {[
                        { label: t('1. Ny kunde (Google / SMS)', '1. New Lead (Google / SMS)'), done: true },
                        { label: t('2. Hurtigt detaljeret tilbud sendt', '2. Fast Detailed Quote Sent'), done: true },
                        { label: t('3. Tid booket · Tirsdag kl. 09:00', '3. Booked · Tuesday 09:00'), done: true },
                        { label: t('4. Opgave udført ✓', '4. Work Completed ✓'), done: true, accent: true },
                      ].map((item, idx) => (
                        <motion.div
                          key={item.label}
                          initial={reduceMotion ? false : { opacity: 0, x: -12 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ ...springFor(reduceMotion, SPRING), delay: idx * 0.18 }}
                          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-[12.5px] font-medium ${
                            item.accent
                              ? 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--text)]'
                              : 'border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 text-[var(--text)]'
                          }`}
                        >
                          <MagnifyingText text={item.label} magnifyScale={1.07} />
                          {item.accent ? (
                            <CalendarCheck size={15} className="text-[var(--accent-primary)]" />
                          ) : (
                            <Check size={14} className="text-[var(--accent-primary)]" />
                          )}
                        </motion.div>
                      ))}
                    </div>
                  </OpticalLensCard>
                </motion.div>
              ) : null}

              {activeScene.id === 'review_popup' ? (
                <motion.div
                  key="stage-review"
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.95, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12, transition: EASE_EXIT }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-md space-y-3"
                >
                  <OpticalLensCard
                    style={GLASS_CARD_STYLE}
                    className="rounded-2xl border border-[var(--line)] p-5"
                  >
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--accent-primary)]">
                      <ShieldCheck size={13} />
                      {t('Automatisk sendt efter udført opgave', 'Sent automatically when work finishes')}
                    </div>
                    <h4 className="mt-2 text-[15px] font-semibold text-[var(--text)]">
                      <MagnifyingText
                        text={t('Hvordan var arbejdet & kommunikationen?', 'How was the work & communication?')}
                        magnifyScale={1.08}
                      />
                    </h4>
                    <div className="mt-3 flex items-center gap-1.5 text-[var(--accent-primary)]">
                      {[0, 1, 2, 3, 4].map((star) => (
                        <motion.span
                          key={star}
                          initial={reduceMotion ? false : { scale: 0.5, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ ...springFor(reduceMotion, SPRING), delay: star * 0.09 }}
                        >
                          <Star size={20} className="fill-current" />
                        </motion.span>
                      ))}
                    </div>
                    <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 p-3 text-[12px] text-[var(--text-secondary)]">
                      <MagnifyingText
                        text={t(
                          '“Super hurtigt svar, fair pris og virkelig flot arbejde fra start til slut!”',
                          '“Super quick response, clear quote, and top-quality work from start to finish!”',
                        )}
                        magnifyScale={1.08}
                      />
                    </div>
                    <motion.div
                      animate={cursorClick && !reduceMotion ? { scale: 0.96 } : { scale: 1 }}
                      transition={SPRING_SNAP}
                      className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-[12px] font-semibold text-[var(--accent-primary)]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Copy size={13} />
                        {t('Tekst kopieret ✓ -> Åbner Google', 'Text copied ✓ -> Opening Google Reviews')}
                      </span>
                      <ExternalLink size={13} />
                    </motion.div>
                  </OpticalLensCard>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
