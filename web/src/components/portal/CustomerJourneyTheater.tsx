'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { SPRING, SPRING_SOFT, springFor } from '@/lib/motion/springs';

interface JourneyScene {
  id: string;
  act: string;
  headline: string;
  story: string;
  highlight: string;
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
  if (reduceMotion) return null;
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute z-30"
      animate={{ left: `${x}%`, top: `${y}%`, scale: clicking ? 0.86 : 1 }}
      transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="relative">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" className="drop-shadow-md">
          <path
            d="M4 3L19 11L12.5 13.5L10 20L4 3Z"
            fill="currentColor"
            className="text-[var(--text)]"
            stroke="var(--panel)"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
        {clicking ? (
          <motion.span
            initial={{ scale: 0.4, opacity: 0.85 }}
            animate={{ scale: 2.1, opacity: 0 }}
            transition={{ duration: 0.55, ease: 'easeOut' }}
            className="absolute -left-2 -top-2 h-6 w-6 rounded-full border-2 border-[var(--accent-primary)]"
          />
        ) : null}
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
        headline: t('Kunden ser at du har åbent 24/7', 'They spot 24/7 availability right away'),
        story: t(
          `En kunde finder ${tenantName} på Google eller din hjemmeside. I stedet for "Lukket til i morgen" ser de straks døgnåben hjælp — og kan skrive en direkte SMS eller trykke Ring nu.`,
          `A customer finds ${tenantName} on your Website or Google Business Profile. Instead of "Closed until 8 AM", they see live 24/7 availability and jump straight into SMS or Call Now.`,
        ),
        highlight: t('Fra Google-søgning til direkte besked på 2 sekunder.', 'From Google search to direct message in 2 seconds.'),
        durationMs: 6500,
      },
      {
        id: 'pickup',
        act: t('Akt 2 · Mobilopkald & Svar', 'Act 2 · Mobile Call Pickup'),
        headline: t('Receptionisten tager den på første ring', 'Your AI receptionist picks up immediately'),
        story: t(
          'Kunden trykker "Ring nu" på mobilen. Din AI tager telefonen med det samme på naturligt sprog — svarer roligt på spørgsmål og holder samtalen let og menneskelig.',
          'They tap Call Now on their phone. Your AI receptionist picks up on the first ring, handles any question naturally, and keeps the conversation warm and effortless.',
        ),
        highlight: t('Ingen ventetid, ingen telefonsvarer, ingen mistet kunde.', 'Zero hold music, zero voicemail, zero lost callers.'),
        durationMs: 6500,
      },
      {
        id: 'sms_projects',
        act: t('Akt 3 · SMS med tidligere projekter', 'Act 3 · Permission + Past Projects'),
        headline: t('Spørger høfligt om lov til at sende eksempler', 'Asks permission, then texts past work'),
        story: t(
          'Under samtalen spørger AI’en: "Må jeg have lov til at sende et par billeder af vores tidligere projekter og info direkte til dig på SMS?" Kunden siger ja — og modtager dem med det samme.',
          'Mid-call, your AI asks politely: "By the way, would it be wrong if I shared a few of our past projects and details right on your SMS?" They say yes—and photos land in their texts instantly.',
        ),
        highlight: t('Bygger tillid i sekundet med ægte billeder på SMS.', 'Builds instant trust right inside their text messages.'),
        durationMs: 7000,
      },
      {
        id: 'quote_priority',
        act: t('Akt 4 · Hurtigt tilbud & VIP-prioritet', 'Act 4 · Fast Quote & Priority'),
        headline: t('Detaljeret tilbud + ejeren sætter dem i prioritet', 'Detailed fast quote + owner priority'),
        story: t(
          'Efter et par hurtige opfølgningsspørgsmål sender AI’en et klart, detaljeret prisoverslag — og fortæller kunden, at ejeren har sat dem som prioritet og arrangeret det hurtigt for dem.',
          'After quick follow-up questions, the customer gets a fast, detailed quote—and the AI lets them know our owner put them on priority and arranged everything quickly.',
        ),
        highlight: t('Personlig VIP-følelse + fuldt gennemskueligt tilbud.', 'Feels like VIP personal service with a transparent quote.'),
        durationMs: 7000,
      },
      {
        id: 'lead_to_booked',
        act: t('Akt 5 · Fra henvendelse til kalender', 'Act 5 · Lead Closed to Booked'),
        headline: t('Fra ny kunde til booket tid & udført opgave', 'From inquiry to booked slot to work done'),
        story: t(
          'Kunden godkender, tiden låses automatisk i kalenderen, og sagen rykker pænt fra Ny Kunde → Booket → Arbejde Udført i dit kontrolrum.',
          'The customer locks in a visit time, the lead closes cleanly from New → Quoted → Booked, and your crew completes the job on schedule.',
        ),
        highlight: t('Ikke ét eneste opkald eller besked falder mellem to stole.', 'From first tap to finished job without a single dropped ball.'),
        durationMs: 6500,
      },
      {
        id: 'review_popup',
        act: t('Akt 6 · Øjeblikkelig Google-anmeldelse', 'Act 6 · Instant Polite Review'),
        headline: t('Høflig popup der kopierer & sender til Google', 'Polite popup -> auto-copy -> Google Reviews'),
        story: t(
          'Så snart opgaven er færdig, får kunden en venlig besked fra din app: "Var arbejdet og kommunikationen i top?" De trykker 5 stjerner, teksten kopieres automatisk, og Google åbner.',
          'The moment the job is marked done, your app sends a polite message asking about the work and communication. They rate 5 stars in a clean popup, their words auto-copy, and Google opens.',
        ),
        highlight: t('Flere 5-stjernede Google-anmeldelser helt uden besvær.', 'Effortless 5-star Google reviews right while they are happiest.'),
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
    const clickTimer = window.setTimeout(() => setCursorClick(true), 900);
    const resetTimer = window.setTimeout(() => setCursorClick(false), 1500);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={t('Kundeoplevelse', 'Customer Journey')}
    >
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 22, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduceMotion ? undefined : { opacity: 0, y: 14, scale: 0.97 }}
        transition={springFor(reduceMotion, SPRING_SOFT)}
        className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-[var(--line)] bg-[var(--panel)] shadow-2xl"
      >
        {/* Top timeline bar */}
        <div className="h-1.5 w-full bg-[var(--surface-raised)]">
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
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]"
            >
              {playing ? <Pause size={12} /> : <Play size={12} />}
              {playing ? t('Pause', 'Pause') : t('Afspil', 'Auto-play')}
            </button>
            <button
              type="button"
              onClick={onSwitchToOwner}
              className="hidden h-8 items-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 text-[11.5px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--text)] sm:inline-flex"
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
          {/* Left: Storyline & Kinetic Typography */}
          <div className="flex flex-col justify-between border-b border-[var(--border-subtle)] p-6 lg:border-b-0 lg:border-r lg:p-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeScene.id}
                initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
                transition={springFor(reduceMotion, SPRING_SOFT)}
                className="space-y-4"
              >
                <span className="inline-block font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[var(--accent-primary)]">
                  {activeScene.act} · {index + 1}/{scenes.length}
                </span>

                <h2 className="display text-[24px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text)] sm:text-[28px]">
                  {activeScene.headline}
                </h2>

                <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  {activeScene.story}
                </p>

                <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-4 text-[13px] font-medium text-[var(--text)]">
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                  <span>{activeScene.highlight}</span>
                </div>
              </motion.div>
            </AnimatePresence>

            {/* Scene Navigation & Actions */}
            <div className="mt-8 space-y-4 pt-4">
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
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 text-[12px] font-medium text-[var(--text)] disabled:opacity-40"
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
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3.5 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]"
                >
                  <ExternalLink size={13} className="text-[var(--accent-primary)]" />
                  {t(`Prøv rigtig AI-demo for ${tenantSlug}`, 'Try real live AI voice room')}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Animated Visual Stage (custom SaaS UI scenes) */}
          <div className="relative flex min-h-[380px] items-center justify-center overflow-hidden bg-[var(--bg-raised)] p-5 sm:p-8">
            <AnimatePresence mode="wait">
              {activeScene.id === 'discovery' ? (
                <motion.div
                  key="stage-discovery"
                  initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12 }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="relative w-full max-w-md space-y-3"
                >
                  <AnimatedCursor x={76} y={76} clicking={cursorClick} reduceMotion={reduceMotion} />
                  {/* Google Business Profile Card */}
                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4 shadow-lg">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          <MapPin size={11} className="text-[var(--accent-primary)]" />
                          Google Business Profile
                        </span>
                        <h3 className="mt-1 text-[15px] font-semibold text-[var(--text)]">{tenantName}</h3>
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
                      <div className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] py-2 text-[12px] font-medium text-[var(--text)]">
                        <Phone size={13} className="text-[var(--accent-primary)]" />
                        {t('Ring nu', 'Call now')}
                      </div>
                      <div className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-soft)] py-2 text-[12px] font-semibold text-[var(--accent-primary)]">
                        <MessageSquare size={13} />
                        {t('Send SMS / Besked', 'Message (SMS)')}
                      </div>
                    </div>
                  </div>

                  {/* Website 24/7 Bar */}
                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ ...springFor(reduceMotion, SPRING), delay: 0.25 }}
                    className="flex items-center justify-between rounded-2xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 shadow-md"
                  >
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
                  </motion.div>
                </motion.div>
              ) : null}

              {activeScene.id === 'pickup' ? (
                <motion.div
                  key="stage-pickup"
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.94, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12 }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-[310px] rounded-[28px] border-2 border-[var(--border-control)] bg-[var(--panel)] p-4 shadow-2xl"
                >
                  <div className="mx-auto mb-3 h-1 w-12 rounded-full bg-[var(--border-subtle)]" />
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-2.5 text-[11.5px] text-[var(--text-secondary)]">
                    <span className="block font-mono text-[10px] text-[var(--text-muted)]">SMS · {t('Direkte besked', 'Direct SMS')}</span>
                    {t('“Hej! Kan I se på en opgave hos os?”', '“Hi! Can someone take a look at a job for us?”')}
                  </div>

                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ ...springFor(reduceMotion, SPRING), delay: 0.35 }}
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
                </motion.div>
              ) : null}

              {activeScene.id === 'sms_projects' ? (
                <motion.div
                  key="stage-sms-projects"
                  initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12 }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-md space-y-3"
                >
                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4 shadow-lg space-y-2.5">
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3 text-[12.5px] text-[var(--text)]">
                      <span className="block font-mono text-[10px] text-[var(--accent-primary)]">
                        {t('AI-receptionist (stemme)', 'AI Receptionist (Voice)')}
                      </span>
                      {t(
                        '“Må jeg have lov til at sende et par billeder af vores tidligere projekter og info direkte på din SMS?”',
                        '“By the way, would it be wrong if I shared a few photos of our past projects and info right on your SMS?”',
                      )}
                    </div>
                    <motion.div
                      initial={reduceMotion ? false : { opacity: 0, x: 14 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ ...springFor(reduceMotion, SPRING), delay: 0.35 }}
                      className="ml-auto w-fit rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text)]"
                    >
                      {t('“Ja tak, send dem endelig!”', '“Yes please, send them over!”')}
                    </motion.div>
                  </div>

                  {/* Past projects fanning into SMS */}
                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ ...springFor(reduceMotion, SPRING), delay: 0.65 }}
                    className="grid grid-cols-2 gap-2.5"
                  >
                    <div className="-rotate-1 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3 shadow-md">
                      <span className="inline-block rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                        SMS · {t('Tidligere projekt', 'Past Project #1')}
                      </span>
                      <p className="mt-2 text-[12px] font-semibold text-[var(--text)]">
                        {t('Komplet renovering · Frederiksberg', 'Full Renovation · Copenhagen')}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">4.9 ★ · 14 {t('dage', 'days')}</p>
                    </div>
                    <div className="rotate-1 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-3 shadow-md">
                      <span className="inline-block rounded bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                        SMS · {t('Pris & info', 'Info & Warranty')}
                      </span>
                      <p className="mt-2 text-[12px] font-semibold text-[var(--text)]">
                        {t('5 års garanti + fast tidsplan', '5-Year Guarantee + Timeline')}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{t('Sendt til mobil ✓', 'Delivered to SMS ✓')}</p>
                    </div>
                  </motion.div>
                </motion.div>
              ) : null}

              {activeScene.id === 'quote_priority' ? (
                <motion.div
                  key="stage-quote"
                  initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12 }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-md space-y-3"
                >
                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 shadow-xl">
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
                      transition={{ ...springFor(reduceMotion, SPRING), delay: 0.4 }}
                      className="mt-4 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3 text-[12px] text-[var(--text)]"
                    >
                      <span className="block font-semibold text-[var(--accent-primary)]">
                        {t('Besked fra AI:', 'AI Personal Note:')}
                      </span>
                      {t(
                        '“Vores ejer har sat dig på prioritet og fået dette arrangeret hurtigt til dig.”',
                        '“Our owner put you on priority and had this arranged quickly for you.”',
                      )}
                    </motion.div>
                  </div>
                </motion.div>
              ) : null}

              {activeScene.id === 'lead_to_booked' ? (
                <motion.div
                  key="stage-booked"
                  initial={reduceMotion ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12 }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 shadow-xl space-y-4"
                >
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
                      transition={{ ...springFor(reduceMotion, SPRING), delay: idx * 0.22 }}
                      className={`flex items-center justify-between rounded-xl border px-4 py-3 text-[12.5px] font-medium ${
                        item.accent
                          ? 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--text)]'
                          : 'border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--text)]'
                      }`}
                    >
                      <span>{item.label}</span>
                      {item.accent ? (
                        <CalendarCheck size={15} className="text-[var(--accent-primary)]" />
                      ) : (
                        <Check size={14} className="text-[var(--accent-primary)]" />
                      )}
                    </motion.div>
                  ))}
                </motion.div>
              ) : null}

              {activeScene.id === 'review_popup' ? (
                <motion.div
                  key="stage-review"
                  initial={reduceMotion ? false : { opacity: 0, scale: 0.95, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -12 }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="w-full max-w-md space-y-3"
                >
                  <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 shadow-2xl">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--accent-primary)]">
                      <ShieldCheck size={13} />
                      {t('Automatisk sendt efter udført opgave', 'Sent automatically when work finishes')}
                    </div>
                    <h4 className="mt-2 text-[15px] font-semibold text-[var(--text)]">
                      {t('Hvordan var arbejdet & kommunikationen?', 'How was the work & communication?')}
                    </h4>
                    <div className="mt-3 flex items-center gap-1.5 text-[var(--accent-primary)]">
                      {[0, 1, 2, 3, 4].map((star) => (
                        <motion.span
                          key={star}
                          initial={reduceMotion ? false : { scale: 0.5, opacity: 0 }}
                          animate={{ scale: 1, opacity: 1 }}
                          transition={{ ...springFor(reduceMotion, SPRING), delay: star * 0.1 }}
                        >
                          <Star size={20} className="fill-current" />
                        </motion.span>
                      ))}
                    </div>
                    <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3 text-[12px] text-[var(--text-secondary)]">
                      {t(
                        '“Super hurtigt svar, fair pris og virkelig flot arbejde fra start til slut!”',
                        '“Super quick response, clear quote, and top-quality work from start to finish!”',
                      )}
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-[12px] font-semibold text-[var(--accent-primary)]">
                      <span className="inline-flex items-center gap-1.5">
                        <Copy size={13} />
                        {t('Tekst kopieret ✓ -> Åbner Google', 'Text copied ✓ -> Opening Google Reviews')}
                      </span>
                      <ExternalLink size={13} />
                    </div>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
