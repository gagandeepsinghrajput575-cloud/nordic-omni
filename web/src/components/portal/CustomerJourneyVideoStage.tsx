'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  CalendarCheck,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  MapPin,
  MessageSquare,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  EASE_EXIT,
  SPRING,
  SPRING_CURSOR,
  SPRING_SNAP,
  SPRING_SOFT,
  springFor,
} from '@/lib/motion/springs';
import {
  GLASS_CARD_STYLE,
  GLASS_SUBTLE_STYLE,
  MagnifyingText,
  OpticalLensCard,
} from '@/components/portal/TheaterPrimitives';

export type JourneySceneId =
  | 'discovery'
  | 'pickup'
  | 'sms_projects'
  | 'quote_priority'
  | 'lead_to_booked'
  | 'review_popup';

interface CursorWaypoint {
  x: number;
  y: number;
  tag?: string;
}

interface StageChoreography {
  waypoints: [CursorWaypoint, CursorWaypoint, CursorWaypoint];
  captions: [string, string, string];
}

function VideoStageCursor({
  waypoint,
  clicking,
  reduceMotion,
}: {
  waypoint: CursorWaypoint;
  clicking: boolean;
  reduceMotion: boolean;
}) {
  if (reduceMotion) return null;

  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute z-30"
      animate={{
        left: `${waypoint.x}%`,
        top: `${waypoint.y}%`,
        rotate: clicking ? -10 : 0,
      }}
      transition={SPRING_CURSOR}
    >
      <div className="relative">
        {/* Soft glowing copper aura */}
        <motion.span
          animate={{
            scale: clicking ? 1.55 : 1.05,
            opacity: clicking ? 0.65 : 0.28,
          }}
          transition={SPRING_SNAP}
          className="absolute -left-3 -top-3 h-10 w-10 rounded-full bg-[var(--accent-primary)] blur-md"
        />

        {/* Crisp pointer with squash-and-stretch pop */}
        <motion.svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          animate={
            clicking
              ? { scaleX: 0.82, scaleY: 0.86 }
              : { scaleX: 1, scaleY: 1 }
          }
          transition={SPRING_SNAP}
          className="relative drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)]"
        >
          <path
            d="M4 3L20 11.2L12.8 13.8L10.2 21L4 3Z"
            fill="currentColor"
            className="text-[var(--text)]"
            stroke="var(--panel)"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
        </motion.svg>

        {/* Double-ring click shockwave + poppy action pill */}
        {clicking ? (
          <>
            <motion.span
              initial={{ scale: 0.35, opacity: 0.95 }}
              animate={{ scale: 2.35, opacity: 0 }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className="absolute -left-2.5 -top-2.5 h-8 w-8 rounded-full border-2 border-[var(--accent-primary)]"
            />
            <motion.span
              initial={{ scale: 0.35, opacity: 0.7 }}
              animate={{ scale: 3.1, opacity: 0 }}
              transition={{ duration: 0.65, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="absolute -left-2.5 -top-2.5 h-8 w-8 rounded-full border border-[var(--accent-primary)]"
            />
            {waypoint.tag ? (
              <motion.span
                initial={{ opacity: 0, y: 6, scale: 0.85 }}
                animate={{ opacity: 1, y: -10, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={SPRING_SNAP}
                className="absolute left-6 top-0 whitespace-nowrap rounded-full border border-[var(--accent-line)] bg-[var(--accent-primary)] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[var(--accent-contrast)] shadow-lg"
              >
                {waypoint.tag}
              </motion.span>
            ) : null}
          </>
        ) : null}
      </div>
    </motion.div>
  );
}

export function CustomerJourneyVideoStage({
  sceneId,
  sceneIndex,
  totalScenes,
  beat,
  direction,
  playing,
  tenantName,
  tenantSlug,
  isDanish,
}: {
  sceneId: JourneySceneId;
  sceneIndex: number;
  totalScenes: number;
  beat: 0 | 1 | 2;
  direction: -1 | 1;
  playing: boolean;
  tenantName: string;
  tenantSlug: string;
  isDanish: boolean;
}) {
  const reduceMotion = Boolean(useReducedMotion());
  const t = useCallback((da: string, en: string) => (isDanish ? da : en), [isDanish]);

  const [clicking, setClicking] = useState(false);
  const [quoteDemoMode, setQuoteDemoMode] = useState<'bathroom' | 'roofing' | 'custom'>('bathroom');

  const quoteDemoPreset = useMemo(() => {
    if (quoteDemoMode === 'roofing') {
      return {
        label: t('Tagrens & maling', 'Roofing / Cleaning'),
        asked: t('140 m² tag · 2 etager · Byggeår 1986', '140 m² roof · 2 floors · Built 1986'),
        materials: '9.200 DKK',
        labor: '14.800 DKK',
        total: '24.000 DKK',
      };
    }
    if (quoteDemoMode === 'custom') {
      return {
        label: t('Brugerdefineret: Solceller', 'Custom: Solar Panels'),
        asked: t('35 m² tag · 35° hældning · 8 kW · Ingen skygge', '35 m² roof · 35° angle · 8 kW · No shade'),
        materials: '48.000 DKK',
        labor: '22.000 DKK',
        total: '70.000 DKK',
      };
    }
    return {
      label: t('Badeværelse', 'Bathroom'),
      asked: t('12 m² · Samme VVS · Standard', '12 m² · Fixed plumbing · Standard'),
      materials: '18.400 DKK',
      labor: '24.600 DKK',
      total: '43.000 DKK',
    };
  }, [quoteDemoMode, t]);

  // Trigger a crisp cursor click pulse whenever scene or beat changes
  useEffect(() => {
    setClicking(false);
    if (reduceMotion) return;

    const clickIn = window.setTimeout(() => setClicking(true), 420);
    const clickOut = window.setTimeout(() => setClicking(false), 1050);

    return () => {
      window.clearTimeout(clickIn);
      window.clearTimeout(clickOut);
    };
  }, [sceneId, beat, reduceMotion]);

  const stageVariants = useMemo(
    () => ({
      enter: (dir: -1 | 1) =>
        reduceMotion
          ? { opacity: 1 }
          : { opacity: 0, x: dir * 38, scale: 0.95 },
      center: { opacity: 1, x: 0, scale: 1 },
      exit: (dir: -1 | 1) =>
        reduceMotion
          ? { opacity: 1 }
          : { opacity: 0, x: dir * -38, scale: 0.96, transition: EASE_EXIT },
    }),
    [reduceMotion],
  );

  const choreography = useMemo<Record<JourneySceneId, StageChoreography>>(
    () => ({
      discovery: {
        waypoints: [
          { x: 78, y: 27, tag: '24/7' },
          { x: 72, y: 51, tag: t('SMS', 'SMS') },
          { x: 78, y: 78, tag: t('Live', 'Live') },
        ],
        captions: [
          t('Finder dig på Google · **Åben 24/7**', 'Found on Google · **Open 24/7**'),
          t('Trykker **Send SMS** direkte fra profilen', 'Taps **Message (SMS)** right from profile'),
          t('Direkte besked åbner på **2 sekunder**', 'Direct message opens in **2 seconds**'),
        ],
      },
      pickup: {
        waypoints: [
          { x: 52, y: 30, tag: t('SMS', 'SMS') },
          { x: 50, y: 60, tag: '0.8s' },
          { x: 64, y: 75, tag: t('Live AI', 'Live AI') },
        ],
        captions: [
          t('Kunden trykker **Ring nu** fra mobilen', 'Customer taps **Call Now** from mobile'),
          t('AI tager telefonen på **0,8 sekunder**', 'AI picks up in **0.8 seconds**'),
          t('Håndterer **afbrydelser** naturligt', 'Handles **natural interruptions** live'),
        ],
      },
      sms_projects: {
        waypoints: [
          { x: 46, y: 31, tag: t('Spørger', 'Asks') },
          { x: 76, y: 49, tag: t('Ja tak!', 'Yes!') },
          { x: 34, y: 73, tag: t('Sendt ✓', 'Sent ✓') },
        ],
        captions: [
          t('Spørger høfligt: **“Må jeg sende eksempler?”**', 'Asks politely: **“May I text past work?”**'),
          t('Kunden svarer **“Ja tak!”** med det samme', 'Customer replies **“Yes please!”**'),
          t('**Projektbilleder & garanti** lander på SMS', '**Project photos & warranty** land on SMS'),
        ],
      },
      quote_priority: {
        waypoints: [
          { x: 76, y: 26, tag: 'VIP' },
          { x: 72, y: 54, tag: '43.000' },
          { x: 56, y: 76, tag: t('Prioritet', 'Priority') },
        ],
        captions: [
          t('Gennemgår **materialer & arbejdstid**', 'Breaks down **materials & labor**'),
          t('**Samlet pris inkl. moms** vises klart', '**VAT-inclusive total** shown clearly'),
          t('**Ejeren har sat dig i prioritet**', '**Owner put you on priority**'),
        ],
      },
      lead_to_booked: {
        waypoints: [
          { x: 74, y: 26, tag: '01' },
          { x: 74, y: 52, tag: t('Booket', 'Booked') },
          { x: 74, y: 76, tag: t('Udført ✓', 'Done ✓') },
        ],
        captions: [
          t('**Ny kunde** gemmes automatisk', '**New lead** saved automatically'),
          t('Tid **låses i kalenderen** · Tirsdag 09:00', 'Slot **locked on calendar** · Tue 09:00'),
          t('**Opgave udført** — klar til anmeldelse', '**Work completed** — ready for review'),
        ],
      },
      review_popup: {
        waypoints: [
          { x: 55, y: 44, tag: '5★' },
          { x: 50, y: 61, tag: t('Skrevet', 'Typed') },
          { x: 64, y: 78, tag: t('Kopieret ✓', 'Copied ✓') },
        ],
        captions: [
          t('Venlig **anmeldelses-popup** lander straks', 'Polite **review popup** arrives instantly'),
          t('**5 stjerner** + én ærlig sætning', '**5 stars** + one honest sentence'),
          t('**Kopieret automatisk** → Google åbner', '**Auto-copied** → Google Reviews opens'),
        ],
      },
    }),
    [t],
  );

  const activeChoreo = choreography[sceneId];
  const currentWaypoint = activeChoreo.waypoints[beat];
  const currentCaption = activeChoreo.captions[beat];

  const elapsedSeconds = sceneIndex * 27 + beat * 9 + 1;
  const totalSeconds = totalScenes * 27;
  const fmtSec = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  return (
    <div
      className="relative flex min-h-[340px] flex-col justify-between overflow-hidden p-3.5 sm:min-h-[420px] sm:p-6"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--bg-raised) 74%, transparent)',
        backgroundImage:
          'radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--accent-primary) 16%, transparent), transparent 62%), radial-gradient(circle at 90% 100%, color-mix(in srgb, var(--accent-primary) 9%, transparent), transparent 55%)',
      }}
    >
      {/* Top Frosted Video HUD */}
      <div
        style={GLASS_SUBTLE_STYLE}
        className="relative z-20 flex items-center justify-between rounded-full border border-[var(--border-subtle)] px-3.5 py-1.5 text-[11px]"
      >
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2">
            {playing && !reduceMotion ? (
              <motion.span
                animate={{ scale: [1, 1.9, 1], opacity: [0.8, 0, 0.8] }}
                transition={{ duration: 1.6, repeat: Infinity }}
                className="absolute inset-0 rounded-full bg-[var(--accent-primary)]"
              />
            ) : null}
            <span className="relative h-2 w-2 rounded-full bg-[var(--accent-primary)]" />
          </span>
          <span className="font-mono font-semibold uppercase tracking-wider text-[var(--text)]">
            {t('Video-simulering', 'Motion Preview')} · 0{sceneIndex + 1}/0{totalScenes}
          </span>
        </div>

        {/* 3-Beat Micro-Step Indicator + Timecode */}
        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1" aria-hidden>
            {[0, 1, 2].map((b) => (
              <motion.span
                key={b}
                animate={{
                  width: beat === b ? 16 : 6,
                  opacity: beat >= b ? 1 : 0.35,
                }}
                transition={SPRING_SNAP}
                className="h-1.5 rounded-full bg-[var(--accent-primary)]"
              />
            ))}
          </div>
          <span className="font-mono text-[10.5px] text-[var(--text-muted)]">
            {fmtSec(elapsedSeconds)} / {fmtSec(totalSeconds)}
          </span>
        </div>
      </div>

      {/* Center Interactive Stage Viewport */}
      <div className="relative my-4 flex flex-1 items-center justify-center">
        <VideoStageCursor
          waypoint={currentWaypoint}
          clicking={clicking}
          reduceMotion={reduceMotion}
        />

        <>
          {sceneId === 'discovery' ? (
            <motion.div
              key="stage-discovery"
              custom={direction}
              variants={stageVariants}
              initial="enter"
              animate={{ opacity: 1, x: 0, scale: beat === 1 ? 1.015 : 1 }}
              exit="exit"
              transition={springFor(reduceMotion, SPRING)}
              className="relative w-full max-w-md space-y-3"
            >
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
                      <MagnifyingText text={tenantName} magnifyScale={1.1} />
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
                  <motion.span
                    animate={beat === 0 && !reduceMotion ? { scale: [1, 1.07, 1] } : { scale: 1 }}
                    transition={{ type: 'tween', duration: reduceMotion ? 0 : 0.3, ease: 'easeInOut' }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent-primary)]"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--studio-mint)]" />
                    {t('Åben 24/7', 'Open 24/7')}
                  </motion.span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <div className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 py-2 text-[12px] font-medium text-[var(--text)]">
                    <Phone size={13} className="text-[var(--accent-primary)]" />
                    {t('Ring nu', 'Call now')}
                  </div>
                  <motion.div
                    animate={
                      beat === 1 && clicking && !reduceMotion
                        ? { scale: 0.92 }
                        : beat >= 1
                          ? { scale: 1.03 }
                          : { scale: 1 }
                    }
                    transition={SPRING_SNAP}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--accent-primary)] bg-[var(--accent-soft)] py-2 text-[12px] font-semibold text-[var(--accent-primary)] shadow-sm"
                  >
                    <MessageSquare size={13} />
                    {t('Send SMS / Besked', 'Message (SMS)')}
                  </motion.div>
                </div>
              </OpticalLensCard>

              {/* Beat 2: Instant SMS Drawer + Website 24/7 Bar */}
              <motion.div
                initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={springFor(reduceMotion, SPRING)}
              >
                <OpticalLensCard
                  style={GLASS_CARD_STYLE}
                  className="rounded-2xl border border-[var(--line)] px-4 py-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Globe size={16} className="text-[var(--accent-primary)]" />
                      <div>
                        <p className="text-[12.5px] font-medium text-[var(--text)]">
                          {tenantSlug}.dk
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          <MagnifyingText
                            text={
                              beat >= 2
                                ? t('**Direkte SMS åbnet** · AI klar 24/7', '**Direct SMS opened** · AI ready 24/7')
                                : t('AI svarer på sekunder — dag & nat', 'AI answers in seconds — day & night')
                            }
                            magnifyScale={1.08}
                          />
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)]">
                      {beat >= 2 ? t('Aktiv', 'Active') : '24/7'}
                    </span>
                  </div>
                </OpticalLensCard>
              </motion.div>
            </motion.div>
          ) : null}

          {sceneId === 'pickup' ? (
            <motion.div
              key="stage-pickup"
              custom={direction}
              variants={stageVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={springFor(reduceMotion, SPRING)}
              className="w-full max-w-[325px]"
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
                    magnifyScale={1.09}
                  />
                </div>

                <motion.div
                  animate={beat >= 1 ? { scale: 1.02 } : { scale: 0.98 }}
                  transition={springFor(reduceMotion, SPRING)}
                  className="mt-3.5 flex flex-col items-center rounded-2xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-4 text-center"
                >
                  <motion.span
                    animate={
                      beat === 0 && !reduceMotion
                        ? { rotate: [-8, 8, -8, 8, 0] }
                        : { rotate: 0 }
                    }
                    transition={{ duration: 0.6, repeat: beat === 0 ? Infinity : 0 }}
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--panel)] text-[var(--accent-primary)] shadow-md"
                  >
                    <Phone size={19} />
                  </motion.span>
                  <p className="mt-2.5 text-[14px] font-semibold text-[var(--text)]">{tenantName}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-[var(--accent-primary)]">
                    {beat === 0
                      ? t('Ringer op...', 'Incoming Call...')
                      : t('Forbundet på 0,8 sek · Live AI', 'Picked up in 0.8s · Live AI')}
                  </p>

                  {/* Animated voice waveform */}
                  <div className="mt-3 flex h-6 items-center gap-1" aria-hidden>
                    {[0, 1, 2, 3, 4, 5, 6, 7].map((bar) => (
                      <motion.span
                        key={bar}
                        className="w-1 rounded-full bg-[var(--accent-primary)]"
                        style={{ height: 18 }}
                        animate={
                          reduceMotion
                            ? undefined
                            : { scaleY: beat >= 1 ? [0.25, 1, 0.35] : [0.2, 0.45, 0.2] }
                        }
                        transition={{ duration: 0.7, repeat: Infinity, delay: bar * 0.08 }}
                      />
                    ))}
                  </div>

                  {/* Beat 2: Live natural interruption bubble */}
                  {beat >= 2 ? (
                    <motion.div
                      initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={springFor(reduceMotion, SPRING_SOFT)}
                      className="mt-3 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--panel)]/90 px-3 py-2 text-left text-[11px] text-[var(--text)]"
                    >
                      <span className="font-semibold text-[var(--accent-primary)]">
                        {t('Kunde afbryder:', 'Caller interrupts:')}{' '}
                      </span>
                      <MagnifyingText
                        text={t('“Hvad med weekenden?” → AI svarer **straks**', '“What about weekends?” → AI **pivots live**')}
                        magnifyScale={1.08}
                      />
                    </motion.div>
                  ) : null}
                </motion.div>
              </OpticalLensCard>
            </motion.div>
          ) : null}

          {sceneId === 'sms_projects' ? (
            <motion.div
              key="stage-sms-projects"
              custom={direction}
              variants={stageVariants}
              initial="enter"
              animate="center"
              exit="exit"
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
                      magnifyScale={1.09}
                    />
                  </div>
                  {beat >= 1 ? (
                    <motion.div
                      initial={reduceMotion ? false : { opacity: 0, x: 16, scale: 0.94 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      transition={springFor(reduceMotion, SPRING)}
                      className="ml-auto w-fit rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text)]"
                    >
                      {t('“Ja tak, send dem endelig!”', '“Yes please, send them over!”')}
                    </motion.div>
                  ) : null}
                </div>
              </OpticalLensCard>

              {beat >= 2 ? (
                <motion.div
                  initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={springFor(reduceMotion, SPRING)}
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
                        magnifyScale={1.09}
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
                        magnifyScale={1.09}
                      />
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{t('Sendt til mobil ✓', 'Delivered to SMS ✓')}</p>
                  </OpticalLensCard>
                </motion.div>
              ) : null}
            </motion.div>
          ) : null}

          {sceneId === 'quote_priority' ? (
            <motion.div
              key="stage-quote"
              custom={direction}
              variants={stageVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={springFor(reduceMotion, SPRING)}
              className="w-full max-w-md space-y-3"
            >
              <OpticalLensCard
                style={GLASS_CARD_STYLE}
                className="rounded-2xl border border-[var(--line)] p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <div className="flex items-center gap-2">
                    <FileText size={16} className="text-[var(--accent-primary)]" />
                    <span className="text-[13.5px] font-semibold text-[var(--text)]">
                      {t('Detaljeret hurtigt tilbud', 'Detailed Fast Quote')}
                    </span>
                  </div>
                  <motion.span
                    animate={beat >= 2 && !reduceMotion ? { scale: [1, 1.1, 1] } : { scale: 1 }}
                    transition={{ type: 'tween', duration: reduceMotion ? 0 : 0.3, ease: 'easeInOut' }}
                    className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent-primary)]"
                  >
                    {t('VIP-prioritet', 'Priority Slot')}
                  </motion.span>
                </div>

                {/* Interactive Project-Type Switcher inside Demo (shared layoutId pill) */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['bathroom', t('Badeværelse', 'Bathroom')],
                      ['roofing', t('Tag', 'Roofing')],
                      ['custom', t('+ Solceller (lært)', '+ Custom: Solar')],
                    ] as const
                  ).map(([key, pillLabel]) => {
                    const active = quoteDemoMode === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setQuoteDemoMode(key)}
                        className={`relative rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium transition-colors ${
                          active
                            ? 'border-[var(--accent-primary)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {active && !reduceMotion ? (
                          <motion.span
                            layoutId="demo-quote-pill"
                            transition={SPRING_SNAP}
                            className="absolute inset-0 rounded-full bg-[var(--accent-soft)]"
                          />
                        ) : null}
                        <span className="relative z-10">{pillLabel}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Smoothly transitioning Project-Aware Measurements & Figures */}
                <AnimatePresence mode="wait">
                  <motion.div
                    key={quoteDemoMode}
                    initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, y: -4, transition: EASE_EXIT }}
                    transition={springFor(reduceMotion, SPRING_SOFT)}
                  >
                    <div className="mt-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/75 px-3 py-2 text-[11.5px]">
                      <span className="font-semibold text-[var(--accent-primary)]">
                        {t('Spurgte mål', 'Asked measurements')} ({quoteDemoPreset.label}):{' '}
                      </span>
                      <span className="text-[var(--text)]">{quoteDemoPreset.asked}</span>
                    </div>

                    <div className="mt-3 space-y-2 text-[12px] text-[var(--text-secondary)]">
                      <div className="flex justify-between">
                        <span>{t('Materialer & klargøring', 'Materials & prep')}</span>
                        <span className="font-mono font-medium text-[var(--text)]">{quoteDemoPreset.materials}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{t('Udførelse & arbejdstid', 'Craftsmanship & labor')}</span>
                        <span className="font-mono font-medium text-[var(--text)]">{quoteDemoPreset.labor}</span>
                      </div>
                      <motion.div
                        animate={beat >= 1 ? { opacity: 1, scale: 1 } : { opacity: 0.45, scale: 0.98 }}
                        transition={springFor(reduceMotion, SPRING_SNAP)}
                        className="flex justify-between border-t border-[var(--border-subtle)] pt-2 text-[13px] font-semibold text-[var(--text)]"
                      >
                        <span>{t('Samlet overslag inkl. moms', 'Total estimate incl. VAT')}</span>
                        <span className="font-mono text-[var(--accent-primary)]">{quoteDemoPreset.total}</span>
                      </motion.div>
                    </div>
                  </motion.div>
                </AnimatePresence>

                {beat >= 2 ? (
                  <motion.div
                    initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={springFor(reduceMotion, SPRING)}
                    className="mt-4 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3 text-[12px] text-[var(--text)]"
                  >
                    <span className="block font-semibold text-[var(--accent-primary)]">
                      {t('Personlig VIP-besked:', 'AI Personal Note:')}
                    </span>
                    <MagnifyingText
                      text={t(
                        '“Vores ejer har **sat dig på prioritet** og fået dette arrangeret hurtigt til dig.”',
                        '“Our owner **put you on priority** and had this arranged quickly for you.”',
                      )}
                      magnifyScale={1.09}
                    />
                  </motion.div>
                ) : null}
              </OpticalLensCard>
            </motion.div>
          ) : null}

          {sceneId === 'lead_to_booked' ? (
            <motion.div
              key="stage-booked"
              custom={direction}
              variants={stageVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={springFor(reduceMotion, SPRING)}
              className="w-full max-w-md"
            >
              <OpticalLensCard
                style={GLASS_CARD_STYLE}
                className="rounded-2xl border border-[var(--line)] p-5"
              >
                <div className="space-y-2.5">
                  {[
                    { label: t('1. Ny kunde (Google / SMS)', '1. New Lead (Google / SMS)'), minBeat: 0 },
                    { label: t('2. Hurtigt detaljeret tilbud sendt', '2. Fast Detailed Quote Sent'), minBeat: 0 },
                    { label: t('3. Tid booket · Tirsdag kl. 09:00', '3. Booked · Tuesday 09:00'), minBeat: 1 },
                    { label: t('4. Opgave udført ✓', '4. Work Completed ✓'), minBeat: 2, accent: true },
                  ].map((item) => {
                    const active = beat >= item.minBeat;
                    return (
                      <motion.div
                        key={item.label}
                        animate={{
                          opacity: active ? 1 : 0.4,
                          x: active ? 0 : -6,
                          scale: item.accent && beat === 2 ? 1.02 : 1,
                        }}
                        transition={springFor(reduceMotion, SPRING)}
                        className={`flex items-center justify-between rounded-xl border px-4 py-3 text-[12.5px] font-medium ${
                          item.accent && active
                            ? 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--text)]'
                            : 'border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 text-[var(--text)]'
                        }`}
                      >
                        <MagnifyingText text={item.label} magnifyScale={1.08} />
                        {item.accent ? (
                          <CalendarCheck size={15} className="text-[var(--accent-primary)]" />
                        ) : (
                          <Check size={14} className="text-[var(--accent-primary)]" />
                        )}
                      </motion.div>
                    );
                  })}
                </div>
              </OpticalLensCard>
            </motion.div>
          ) : null}

          {sceneId === 'review_popup' ? (
            <motion.div
              key="stage-review"
              custom={direction}
              variants={stageVariants}
              initial="enter"
              animate="center"
              exit="exit"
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
                    magnifyScale={1.09}
                  />
                </h4>
                <div className="mt-3 flex items-center gap-1.5 text-[var(--accent-primary)]">
                  {[0, 1, 2, 3, 4].map((star) => (
                    <motion.span
                      key={star}
                      initial={reduceMotion ? false : { scale: 0.4, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ ...springFor(reduceMotion, SPRING_SNAP), delay: star * 0.08 }}
                    >
                      <Star size={20} className="fill-current" />
                    </motion.span>
                  ))}
                </div>
                <motion.div
                  animate={{ opacity: beat >= 1 ? 1 : 0.45 }}
                  transition={springFor(reduceMotion, SPRING_SOFT)}
                  className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 p-3 text-[12px] text-[var(--text-secondary)]"
                >
                  <MagnifyingText
                    text={t(
                      '“Super hurtigt svar, fair pris og virkelig flot arbejde fra start til slut!”',
                      '“Super quick response, clear quote, and top-quality work from start to finish!”',
                    )}
                    magnifyScale={1.09}
                  />
                </motion.div>
                <motion.div
                  animate={
                    beat >= 2 && clicking && !reduceMotion
                      ? { scale: 0.94 }
                      : beat >= 2
                        ? { scale: 1.02 }
                        : { scale: 1 }
                  }
                  transition={SPRING_SNAP}
                  className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-[12px] font-semibold text-[var(--accent-primary)]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Copy size={13} />
                    {beat >= 2
                      ? t('Tekst kopieret ✓ -> Åbner Google', 'Text copied ✓ -> Opening Google Reviews')
                      : t('Kopier & del på Google', 'Copy & open Google Reviews')}
                  </span>
                  <ExternalLink size={13} />
                </motion.div>
              </OpticalLensCard>
            </motion.div>
          ) : null}
        </>
      </div>

      {/* Bottom Floating Glass Caption Pill (Vox / Remotion Style) */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${sceneId}-${beat}`}
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? undefined : { opacity: 0, y: -6, transition: EASE_EXIT }}
          transition={springFor(reduceMotion, SPRING_SOFT)}
          style={GLASS_SUBTLE_STYLE}
          className="relative z-20 mx-auto flex w-fit max-w-full items-center gap-2 rounded-full border border-[var(--border-subtle)] px-4 py-2 text-center text-[12px] text-[var(--text-secondary)] shadow-md"
        >
          <Sparkles size={13} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
          <MagnifyingText text={currentCaption} magnifyScale={1.1} />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
