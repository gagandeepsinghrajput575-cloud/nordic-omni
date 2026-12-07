'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Compass,
  ExternalLink,
  Pause,
  Play,
  Sparkles,
  X,
} from 'lucide-react';
import {
  EASE_EXIT,
  SPRING,
  SPRING_SOFT,
  springFor,
  staggerFor,
} from '@/lib/motion/springs';
import {
  GLASS_SUBTLE_STYLE,
  GLASS_SURFACE_STYLE,
  KineticHeadline,
  MagnifyingText,
} from '@/components/portal/TheaterPrimitives';
import {
  CustomerJourneyVideoStage,
  type JourneySceneId,
} from '@/components/portal/CustomerJourneyVideoStage';

interface SceneBeat {
  step: string;
  label: string;
}

interface JourneyScene {
  id: JourneySceneId;
  shortLabel: string;
  act: string;
  headline: string;
  story: string;
  beats: SceneBeat[];
  highlight: string;
  beatDurationMs: number;
}

export interface CustomerJourneyTheaterProps {
  tenantName: string;
  tenantSlug: string;
  isDanish: boolean;
  onClose: () => void;
  onTryLiveDemo: () => void;
  onSwitchToOwner: () => void;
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
        shortLabel: t('1. Google 24/7', '1. Google 24/7'),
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
        beatDurationMs: 4200,
      },
      {
        id: 'pickup',
        shortLabel: t('2. 0,8s Svar', '2. 0.8s Call'),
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
        beatDurationMs: 4200,
      },
      {
        id: 'sms_projects',
        shortLabel: t('3. SMS Projekter', '3. SMS Proof'),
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
        beatDurationMs: 4400,
      },
      {
        id: 'quote_priority',
        shortLabel: t('4. VIP Tilbud', '4. VIP Quote'),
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
        beatDurationMs: 4400,
      },
      {
        id: 'lead_to_booked',
        shortLabel: t('5. Booket', '5. Booked'),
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
        beatDurationMs: 4200,
      },
      {
        id: 'review_popup',
        shortLabel: t('6. 5★ Anmeldelse', '6. 5★ Review'),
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
        beatDurationMs: 4500,
      },
    ],
    [tenantName, t],
  );

  const [index, setIndex] = useState(0);
  const [activeBeat, setActiveBeat] = useState<0 | 1 | 2>(0);
  const [direction, setDirection] = useState<-1 | 1>(1);
  const [playing, setPlaying] = useState(true);
  const activeScene = scenes[index] ?? scenes[0];

  const jumpToScene = useCallback(
    (targetIdx: number, targetBeat: 0 | 1 | 2 = 0, pauseAutoPlay = true) => {
      const clamped = Math.max(0, Math.min(scenes.length - 1, targetIdx));
      if (clamped !== index) {
        setDirection(clamped < index ? -1 : 1);
        setIndex(clamped);
      } else if (targetBeat !== activeBeat) {
        setDirection(targetBeat < activeBeat ? -1 : 1);
      }
      setActiveBeat(targetBeat);
      if (pauseAutoPlay) setPlaying(false);
    },
    [index, activeBeat, scenes.length],
  );

  // Comfortable reading pace: advance beat 0 -> 1 -> 2, then move to next act
  useEffect(() => {
    if (!playing || reduceMotion) return;
    const timer = window.setTimeout(() => {
      if (activeBeat < 2) {
        setDirection(1);
        setActiveBeat((b) => (b + 1) as 0 | 1 | 2);
      } else {
        setDirection(1);
        setActiveBeat(0);
        setIndex((curr) => (curr + 1 < scenes.length ? curr + 1 : 0));
      }
    }, activeScene.beatDurationMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [index, activeBeat, playing, reduceMotion, scenes.length, activeScene.beatDurationMs]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
      if (e.key === 'ArrowRight') {
        if (activeBeat < 2) {
          jumpToScene(index, (activeBeat + 1) as 0 | 1 | 2, true);
        } else {
          jumpToScene(Math.min(scenes.length - 1, index + 1), 0, true);
        }
      }
      if (e.key === 'ArrowLeft') {
        if (activeBeat > 0) {
          jumpToScene(index, (activeBeat - 1) as 0 | 1 | 2, true);
        } else {
          jumpToScene(Math.max(0, index - 1), 2, true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, scenes.length, index, activeBeat, jumpToScene]);

  const progressPct = ((index + 1) / scenes.length) * 100;

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={reduceMotion ? undefined : { opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-2 backdrop-blur-md sm:p-6"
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
        className="relative flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[var(--line)] sm:max-h-[92vh] sm:rounded-3xl"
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

        {/* Step-by-Step Feature Jump Bar + High-Visibility Viewing Guide */}
        <div className="flex flex-col gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-raised)]/45 px-4 py-3 sm:px-5">
          <div className="flex snap-x snap-mandatory items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {scenes.map((scene, idx) => {
              const isCurrent = idx === index;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => jumpToScene(idx, 0, true)}
                  className={`min-h-[36px] shrink-0 snap-start rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-all ${
                    isCurrent
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)] shadow-sm'
                      : 'border-[var(--border-subtle)] bg-[var(--panel)]/70 text-[var(--text-muted)] hover:border-[var(--accent-line)] hover:text-[var(--text)]'
                  }`}
                >
                  {scene.shortLabel}
                </button>
              );
            })}
          </div>
          <div
            style={GLASS_SUBTLE_STYLE}
            className="flex items-start gap-2.5 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3.5 py-2.5 shadow-sm"
          >
            <Compass size={15} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
            <p className="text-[12px] leading-snug text-[var(--text)] sm:text-[12.5px]">
              <span className="font-semibold text-[var(--accent-primary)]">
                {t('Nem visning:', 'Easy viewing:')}{' '}
              </span>
              {t(
                'Klik på en funktion ovenfor eller et trin (01–03) herunder for at hoppe frem eller tilbage — videoen glider direkte til øjeblikket og pauser, så du kan læse i ro.',
                'Click any feature tab above or step (01–03) below to jump forward or back — the video glides to that moment and stays paused so you can read comfortably.',
              )}
            </p>
          </div>
        </div>

        {/* Main 2-column cinematic body */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto overscroll-contain lg:grid-cols-[1.05fr_1.15fr]">
          {/* Left: Storyline, Kinetic Typography & Numbered Micro-Beats */}
          <div className="flex flex-col justify-between border-b border-[var(--border-subtle)] p-4 sm:p-6 lg:border-b-0 lg:border-r lg:p-8">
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
                  disableMagnify
                  className="display text-[24px] font-semibold leading-[1.15] tracking-[-0.025em] text-[var(--text)] sm:text-[28px]"
                />

                <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
                  <MagnifyingText text={activeScene.story} disableMagnify />
                </p>

                {/* Clickable numbered step-by-step micro-beats */}
                <motion.ol
                  initial={reduceMotion ? false : 'hidden'}
                  animate="show"
                  variants={{
                    hidden: {},
                    show: { transition: staggerFor(reduceMotion, 0.09, 0.08) },
                  }}
                  className="space-y-2 pt-1"
                >
                  {activeScene.beats.map((beatItem, beatIdx) => {
                    const isBeatActive = beatIdx === activeBeat;
                    return (
                      <motion.li
                        key={`${activeScene.id}-${beatItem.step}`}
                        variants={{
                          hidden: reduceMotion ? { opacity: 1 } : { opacity: 0, x: -10 },
                          show: {
                            opacity: 1,
                            x: 0,
                            transition: springFor(reduceMotion, SPRING),
                          },
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => jumpToScene(index, beatIdx as 0 | 1 | 2, true)}
                          className="w-full text-left"
                        >
                          <div
                            style={GLASS_SUBTLE_STYLE}
                            className={`rounded-xl border px-3.5 py-2.5 transition-all ${
                              isBeatActive
                                ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] shadow-sm'
                                : 'border-[var(--border-subtle)] hover:border-[var(--accent-line)]'
                            }`}
                          >
                            <div className="flex items-start gap-3">
                              <span
                                className={`mt-0.5 inline-flex h-5 min-w-[24px] items-center justify-center rounded-md border px-1 font-mono text-[10.5px] font-bold ${
                                  isBeatActive
                                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                                    : 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                                }`}
                              >
                                {beatItem.step}
                              </span>
                              <span className="text-[12.5px] leading-snug text-[var(--text-secondary)]">
                                <MagnifyingText text={beatItem.label} disableMagnify />
                              </span>
                            </div>
                          </div>
                        </button>
                      </motion.li>
                    );
                  })}
                </motion.ol>

                <div
                  style={GLASS_SUBTLE_STYLE}
                  className="rounded-2xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3.5"
                >
                  <div className="flex items-start gap-2.5 text-[13px] font-medium text-[var(--text)]">
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                    <MagnifyingText text={activeScene.highlight} disableMagnify />
                  </div>
                </div>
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
                      onClick={() => jumpToScene(idx, 0, true)}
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
                    onClick={() => setPlaying((p) => !p)}
                    aria-label={playing ? t('Pause', 'Pause') : t('Fortsæt afspilning', 'Resume auto-play')}
                    title={playing ? t('Pause', 'Pause') : t('Fortsæt afspilning', 'Resume auto-play')}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] sm:h-9 sm:w-9"
                  >
                    {playing ? <Pause size={15} /> : <Play size={15} />}
                  </button>
                  <button
                    type="button"
                    disabled={index === 0 && activeBeat === 0}
                    onClick={() => {
                      if (activeBeat > 0) {
                        jumpToScene(index, (activeBeat - 1) as 0 | 1 | 2, true);
                      } else {
                        jumpToScene(Math.max(0, index - 1), 2, true);
                      }
                    }}
                    className="inline-flex h-10 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 px-3.5 text-[12px] font-medium text-[var(--text)] disabled:opacity-40 sm:h-9 sm:px-3"
                  >
                    <ArrowLeft size={13} />
                    {t('Tilbage', 'Back')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeBeat < 2) {
                        jumpToScene(index, (activeBeat + 1) as 0 | 1 | 2, true);
                      } else {
                        jumpToScene(index + 1 < scenes.length ? index + 1 : 0, 0, true);
                      }
                    }}
                    className="btn btn-accent h-10 rounded-xl px-4 text-[12px] sm:h-9 sm:px-3.5"
                  >
                    {index === scenes.length - 1 && activeBeat === 2
                      ? t('Start forfra', 'Replay')
                      : t('Næste', 'Next')}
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

          {/* Right: Multi-Beat Glassy Animated Video Stage */}
          <CustomerJourneyVideoStage
            sceneId={activeScene.id}
            sceneIndex={index}
            totalScenes={scenes.length}
            beat={activeBeat}
            direction={direction}
            playing={playing}
            tenantName={tenantName}
            tenantSlug={tenantSlug}
            isDanish={isDanish}
          />
        </div>
      </motion.div>
    </motion.div>
  );
}
