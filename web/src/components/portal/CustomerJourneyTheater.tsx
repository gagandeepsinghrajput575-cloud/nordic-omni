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
  benefits: string[];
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
          'Kunden ser at du har **åbent dag og nat**',
          'They see you are **open day and night**',
        ),
        story: t(
          `En person har brug for hjælp lige nu. De finder ${tenantName} på Google eller din hjemmeside, ser at I har åbent 24/7, og kan skrive eller ringe med ét tryk.`,
          `Someone needs help right now. They find ${tenantName} on Google or your website, see you are open 24/7, and can text or call you in one tap.`,
        ),
        beats: [
          {
            step: '01',
            label: t(
              'De søger på **Google** eller åbner din hjemmeside.',
              'They search on **Google** or open your website.',
            ),
          },
          {
            step: '02',
            label: t(
              'De ser **Åben 24/7** i stedet for "Lukket til i morgen".',
              'They see **Open 24/7** instead of "Closed until tomorrow".',
            ),
          },
          {
            step: '03',
            label: t(
              'De trykker **Send SMS** eller **Ring nu** med det samme.',
              'They tap **Message (SMS)** or **Call Now** right away.',
            ),
          },
        ],
        benefits: [
          t('De møder aldrig en lukket dør — heller ikke kl. 21 om aftenen.', 'They never hit a "Sorry, we are closed" wall — even at 9 PM.'),
          t('De føler sig hjulpet med det samme i stedet for at ringe til naboen.', 'They feel helped right away instead of calling your competitor.'),
        ],
        highlight: t(
          'Fra Google-søgning til **direkte kontakt** på 2 sekunder.',
          'From Google search to **talking to you** in 2 seconds.',
        ),
        beatDurationMs: 9000,
      },
      {
        id: 'pickup',
        shortLabel: t('2. 0,8s Svar', '2. 0.8s Call'),
        act: t('Akt 2 · Mobilopkald & Svar', 'Act 2 · Mobile Call Pickup'),
        headline: t(
          'Telefonen tages på **første ring — nul ventetid**',
          'Picked up on the **first ring — zero waiting**',
        ),
        story: t(
          'De trykker "Ring nu" på mobilen. Din venlige AI-hjælper svarer på under ét sekund og snakker præcis som et rigtigt menneske.',
          'They tap Call Now on their phone. Your friendly helper picks up in under a second and talks just like a real person.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              'Svarer på **0,8 sekunder** — ingen kedelig ventemusik.',
              'Answers in **0.8 seconds** — no boring hold music.',
            ),
          },
          {
            step: '02',
            label: t(
              'Forklarer **priser, tider og område** i et helt roligt sprog.',
              'Explains **prices, hours, and area** in plain, friendly words.',
            ),
          },
          {
            step: '03',
            label: t(
              'Hvis kunden **afbryder med et nyt spørgsmål**, lytter den straks.',
              'If they **interrupt with a new question**, it listens right away.',
            ),
          },
        ],
        benefits: [
          t('Ingen ventetid og ingen telefonsvarer, som folk bare lægger på.', 'Zero hold time and no voicemail box that people hang up on.'),
          t('Det føles varmt og menneskeligt — som at tale med din bedste medarbejder.', 'Feels warm and human — like talking to your best office helper.'),
        ],
        highlight: t(
          'Hvert eneste opkald bliver **taget pænt og hurtigt**.',
          'Every single caller gets **warm, instant help**.',
        ),
        beatDurationMs: 9000,
      },
      {
        id: 'sms_projects',
        shortLabel: t('3. SMS Projekter', '3. SMS Proof'),
        act: t('Akt 3 · SMS med tidligere projekter', 'Act 3 · Permission + Past Projects'),
        headline: t(
          'Spørger pænt om lov og **sender ægte billeder på SMS**',
          'Asks nicely, then **texts real photos of your work**',
        ),
        story: t(
          'Midt i snakken spørger AI’en høfligt: "Må jeg sende billeder af vores tidligere arbejde til din mobil?" Kunden siger ja og ser beviset med det samme.',
          'Mid-call, your helper politely asks: "Can I text you photos of our past work?" The customer says yes and sees real proof right on their phone.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              'Spørger **pænt om lov** først — aldrig påtrængende.',
              'Asks **politely for permission** first — never pushy.',
            ),
          },
          {
            step: '02',
            label: t(
              'Sender **ægte billeder** af færdige opgaver direkte på SMS.',
              'Texts **real photos** of finished jobs straight to their phone.',
            ),
          },
          {
            step: '03',
            label: t(
              'Lægger **garanti og anmeldelser** med i samme besked.',
              'Includes **warranty and 5-star proof** in the same thread.',
            ),
          },
        ],
        benefits: [
          t('Kunden ser med egne øjne, at I laver flot arbejde.', 'Customers see with their own eyes that you do great work.'),
          t('De stoler på dit firma, allerede inden I mødes.', 'They trust your brand before you even shake hands.'),
        ],
        highlight: t(
          'Bygger **ægte tillid** på få sekunder direkte på deres mobil.',
          'Builds **instant trust** right inside their text messages.',
        ),
        beatDurationMs: 9000,
      },
      {
        id: 'quote_priority',
        shortLabel: t('4. VIP Tilbud', '4. VIP Quote'),
        act: t('Akt 4 · Hurtigt tilbud & VIP-prioritet', 'Act 4 · Fast Quote & Priority'),
        headline: t(
          'Hurtigt klart tilbud + **ejeren sætter dem forrest i køen**',
          'Clear fast quote + **owner puts them on priority**',
        ),
        story: t(
          'Efter et par enkle spørgsmål får kunden en helt klar pris — og en personlig besked om, at ejeren har sat dem som prioritet.',
          'After a couple of easy questions, they get a clear price breakdown — plus a personal note that the owner put them on priority.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              'Viser **materialer og arbejde** helt enkelt og overskueligt.',
              'Shows **materials and labor** clearly with no confusing jargon.',
            ),
          },
          {
            step: '02',
            label: t(
              'Viser **den fulde pris inkl. moms** — nul skjulte gebyrer.',
              'Shows the **full price with VAT** — zero surprise fees.',
            ),
          },
          {
            step: '03',
            label: t(
              'Tilføjer en varm hilsen: **"Ejeren har sat dig på prioritet"**.',
              'Adds a warm note: **"Our owner put you on priority"**.',
            ),
          },
        ],
        benefits: [
          t('De slipper for at vente i dagevis bare for at få en pris.', 'No waiting days just to find out what the job will cost.'),
          t('De føler sig som en VIP-kunde — ikke bare et nummer i rækken.', 'They feel like a VIP — never just another number in line.'),
        ],
        highlight: t(
          'Fuld **gennemsigtighed i prisen** + en varm VIP-følelse.',
          'Crystal-clear **honest pricing** + VIP personal care.',
        ),
        beatDurationMs: 9000,
      },
      {
        id: 'lead_to_booked',
        shortLabel: t('5. Booket', '5. Booked'),
        act: t('Akt 5 · Fra henvendelse til kalender', 'Act 5 · Lead Closed to Booked'),
        headline: t(
          'Fra første besked til **booket tid & færdigt arbejde**',
          'From first message to **booked visit to job done**',
        ),
        story: t(
          'Kunden vælger en tid der passer dem, aftalen låses i din kalender, og dit hold møder op og klarer opgaven til tiden.',
          'The customer picks a time that works, it locks straight onto your calendar, and your team shows up and gets the job done.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              '**Ny kunde** gemmes automatisk med alle detaljer.',
              '**New lead** is saved automatically with every detail.',
            ),
          },
          {
            step: '02',
            label: t(
              '**Tid booket** i kalenderen — ingen frem-og-tilbage opkald.',
              '**Visit booked** on your calendar — no back-and-forth phone tag.',
            ),
          },
          {
            step: '03',
            label: t(
              '**Opgaven er udført** pænt og til tiden.',
              '**Work is finished** cleanly and right on schedule.',
            ),
          },
        ],
        benefits: [
          t('Det tager sekunder at booke en tid i stedet for fem opkald.', 'Booking takes seconds instead of five missed phone calls.'),
          t('Ingen glemte aftaler eller beskeder der bliver væk.', 'Zero forgotten promises or lost customer notes.'),
        ],
        highlight: t(
          'En **tryg og nem oplevelse** fra første klik til færdig opgave.',
          'A **smooth, stress-free ride** from hello to finished work.',
        ),
        beatDurationMs: 9000,
      },
      {
        id: 'review_popup',
        shortLabel: t('6. 5★ Anmeldelse', '6. 5★ Review'),
        act: t('Akt 6 · Øjeblikkelig Google-anmeldelse', 'Act 6 · Instant Polite Review'),
        headline: t(
          'Venlig popup der **kopierer teksten & åbner Google**',
          'Polite popup that **copies their words & opens Google**',
        ),
        story: t(
          'Lige når opgaven er færdig, får kunden en sød besked. De vælger stjerner, skriver én linje, og så kopieres den automatisk over i Google.',
          'Right when the job finishes, your app sends a polite message. They pick their stars, write one short line, and it copies automatically into Google.',
        ),
        beats: [
          {
            step: '01',
            label: t(
              'Sendes automatisk **lige når arbejdet er færdigt**.',
              'Sent automatically **right when the work is done**.',
            ),
          },
          {
            step: '02',
            label: t(
              'Kunden skriver 1 kort sætning — **kopieres automatisk**.',
              'They write 1 short line — **copied automatically for them**.',
            ),
          },
          {
            step: '03',
            label: t(
              '**Google-anmeldelser åbner**, så de bare trykker Indsæt.',
              '**Google Reviews opens** so they just hit Paste and Post.',
            ),
          },
        ],
        benefits: [
          t('Det tager kun 10 sekunder for kunden — intet besvær.', 'Takes the customer only 10 seconds — zero hassle.'),
          t('Dit firma får mange flere ægte 5-stjernede Google-anmeldelser.', 'Your brand collects more real 5-star Google reviews effortlessly.'),
        ],
        highlight: t(
          'Flere **5-stjernede anmeldelser** lige mens kunden er gladest.',
          'More **5-star Google reviews** right while they are happiest.',
        ),
        beatDurationMs: 9000,
      },
    ],
    [tenantName, t],
  );

  const [index, setIndex] = useState(0);
  const [activeBeat, setActiveBeat] = useState<0 | 1 | 2>(0);
  const [direction, setDirection] = useState<-1 | 1>(1);
  const [playing, setPlaying] = useState(true);
  const [pausedByClick, setPausedByClick] = useState(false);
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
      if (pauseAutoPlay) {
        setPlaying(false);
        setPausedByClick(true);
      }
    },
    [index, activeBeat, scenes.length],
  );

  // Auto-resume playing after 20 seconds when the user clicked a specific step/tab
  useEffect(() => {
    if (playing || !pausedByClick || reduceMotion) return;
    const resumeTimer = window.setTimeout(() => {
      setPlaying(true);
      setPausedByClick(false);
    }, 20000);
    return () => window.clearTimeout(resumeTimer);
  }, [playing, pausedByClick, index, activeBeat, reduceMotion]);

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
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[var(--accent-primary)]">
                    {t('Hvorfor kunderne elsker det', 'Why customers love this')}
                  </p>
                  <ul className="space-y-1.5">
                    {activeScene.benefits.map((benefit) => (
                      <li key={benefit} className="flex items-start gap-2 text-[12.5px] leading-snug text-[var(--text)]">
                        <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                        <span>{benefit}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-2.5 border-t border-[var(--accent-line)]/50 pt-2 text-[12.5px] font-semibold text-[var(--text)]">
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
                    onClick={() => {
                      setPausedByClick(false);
                      setPlaying((p) => !p);
                    }}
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
