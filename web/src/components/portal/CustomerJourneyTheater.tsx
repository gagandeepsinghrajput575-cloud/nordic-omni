'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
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
  OpticalLensCard,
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
  act: string;
  headline: string;
  story: string;
  beats: SceneBeat[];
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
  const activeScene = scenes[index] ?? scenes[0];

  useEffect(() => {
    if (!playing || reduceMotion) return;
    const nextTimer = window.setTimeout(() => {
      setIndex((curr) => (curr + 1 < scenes.length ? curr + 1 : 0));
    }, activeScene.durationMs);
    return () => {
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

          {/* Right: Multi-Beat Glassy Animated Video Stage */}
          <CustomerJourneyVideoStage
            sceneId={activeScene.id}
            sceneIndex={index}
            totalScenes={scenes.length}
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
