'use client';

import { usePhoneLayout } from './usePhoneLayout';
import { Component, Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useFocusTrap } from '@/components/ui/overlay';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Pause,
  Play,
  X,
} from 'lucide-react';
import {
  SPRING_SOFT,
  springFor,
} from '@/lib/motion/springs';
import { buttonClass } from '@/components/ui/form';
import {
  KineticHeadline,
  MagnifyingText,
} from '@/components/portal/TheaterPrimitives';
import {
  CustomerJourneyVideoStage,
  type JourneySceneId,
} from '@/components/portal/CustomerJourneyVideoStage';

// Keep navigation and the current explanation available if a visual fails.
export class SceneBoundary extends Component<{
  position: number;
  children: ReactNode;
  description: string;
  retry: string;
  pause: () => void;
}> {
  state = { failed: false, position: this.props.position };
  static getDerivedStateFromError() { return { failed: true }; }
  static getDerivedStateFromProps(props: { position: number }, state: { position: number }) {
    return props.position === state.position ? null : { position: props.position, failed: false };
  }
  componentDidCatch(error: Error) {
    this.props.pause();
    console.error('Customer guide visual failed at step', this.props.position + 1, error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div role="status" className="rounded-xl bg-[var(--panel)] p-5">
      <p>{this.props.description}</p>
      <button type="button" className="mt-3 min-h-11 underline" onClick={() => this.setState({ failed: false })}>
        {this.props.retry}
      </button>
    </div>;
  }
}

export interface TheaterBoundaryLabels {
  title: string;
  description: string;
  retry: string;
  next: string;
  close: string;
}

// The last line of defence for the whole theater body: a failed animation or
// stage render must never reach the page-level error boundary.
export class TheaterBoundary extends Component<{
  position: number;
  children: ReactNode;
  labels: TheaterBoundaryLabels;
  onClose: () => void;
  onNext: () => void;
}> {
  state = { failed: false, position: this.props.position, generation: 0 };
  static getDerivedStateFromError() { return { failed: true }; }
  static getDerivedStateFromProps(props: { position: number }, state: { position: number }) {
    return props.position === state.position ? null : { position: props.position, failed: false };
  }
  componentDidCatch(error: Error) {
    console.error('Customer guide failed at step', this.props.position + 1, error);
  }
  private retry = () => this.setState((state: { generation: number }) => ({ failed: false, generation: state.generation + 1 }));
  render() {
    if (this.state.failed) {
      const { labels } = this.props;
      return <div role="alert" className="m-4 w-full max-w-md self-center justify-self-center rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 text-[var(--text)]">
        <h2 className="text-lg font-semibold">{labels.title}</h2>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{labels.description}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={this.retry} className={buttonClass('primary', 'sm', '!min-h-11')}>{labels.retry}</button>
          <button type="button" onClick={this.props.onNext} className={buttonClass('secondary', 'sm', '!min-h-11')}>{labels.next}</button>
          <button type="button" onClick={this.props.onClose} className={buttonClass('secondary', 'sm', '!min-h-11')}>{labels.close}</button>
        </div>
      </div>;
    }
    return <div className="contents" data-theater-boundary="">
      <Fragment key={this.state.generation}>{this.props.children}</Fragment>
    </div>;
  }
}

export function sceneAt(scenes: JourneyScene[], index: number) {
  return scenes[index] ?? scenes[0];
}

export function beatAt(scene: JourneyScene, beat: number) {
  return scene?.beats?.[beat] ?? scene?.beats?.[0] ?? { step: '01', label: '' };
}

export function phoneRowAt(rows: string[][] | undefined, chapter: number, row: number, fallback: string) {
  return rows?.[chapter]?.[row] ?? rows?.[0]?.[row] ?? fallback;
}


interface SceneBeat {
  step: string;
  label: string;
}

interface JourneyScene {
  id: JourneySceneId;
  shortLabel: string;
  headline: string;
  beats: SceneBeat[];
  benefits: string[];
  beatDurationMs: number;
}

export interface CustomerJourneyTheaterProps {
  tenantName: string;
  tenantSlug: string;
  isDanish: boolean;
  onClose: () => void;
  onTryLiveDemo?: () => void;
  demoActionLabel?: string;
  onSwitchToOwner: () => void;
}

export function CustomerJourneyTheater({
  tenantName,
  tenantSlug,
  isDanish,
  onClose,
  onTryLiveDemo,
  demoActionLabel,
  onSwitchToOwner,
}: CustomerJourneyTheaterProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const t = useCallback((da: string, en: string) => (isDanish ? da : en), [isDanish]);

  const scenes = useMemo<JourneyScene[]>(
    () => [
      {
        id: 'discovery',
        shortLabel: t('Find virksomheden', 'Find the business'),
        headline: t('En kunde finder dig **efter lukketid**', 'A customer finds you **after hours**'),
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
        beatDurationMs: 9000,
      },
      {
        id: 'pickup',
        shortLabel: t('Telefonopkald', 'Phone call'),
        headline: t('**Receptionisten** tager opkaldet', 'The **receptionist** picks up'),
        beats: [
          {
            step: '01',
            label: t(
              'Kunden trykker på **Ring nu**.',
              'The customer taps **Call now**.',
            ),
          },
          {
            step: '02',
            label: t(
              '**AI-receptionisten** svarer og præsenterer sig.',
              'The **AI receptionist** answers and introduces itself.',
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
        beatDurationMs: 9000,
      },
      {
        id: 'sms_projects',
        shortLabel: t('Projektbilleder', 'Project photos'),
        headline: t('Kunden får **billeder på SMS**', 'The customer gets **photos by text**'),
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
              'Kunden siger **ja tak** til at modtage billeder.',
              'The customer **agrees** to receive photos by text.',
            ),
          },
          {
            step: '03',
            label: t(
              'Kunden får **projektbilleder** på SMS.',
              'The customer receives **project photos** by text.',
            ),
          },
        ],
        benefits: [
          t('Kunden ser med egne øjne, at I laver flot arbejde.', 'Customers see with their own eyes that you do great work.'),
          t('De stoler på dit firma, allerede inden I mødes.', 'They trust your brand before you even shake hands.'),
        ],
        beatDurationMs: 9000,
      },
      {
        id: 'quote_priority',
        shortLabel: t('Tilbud', 'Quote'),
        headline: t('Kunden ser **hvad prisen dækker**', 'The customer sees **what’s included**'),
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
        beatDurationMs: 9000,
      },
      {
        id: 'lead_to_booked',
        shortLabel: t('Booking', 'Booking'),
        headline: t('Fra aftale til **udført arbejde**', 'From booking to **job done**'),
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
              '**Besøgsønske** sendt til ejeren — du bekræfter tiden.',
              '**Visit request** sent to the owner — you confirm the time.',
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
        beatDurationMs: 9000,
      },
      {
        id: 'review_popup',
        shortLabel: t('Anmeldelse', 'Review'),
        headline: t('Kunden deler **sin oplevelse**', 'The customer **leaves a review**'),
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
          t('Kunden kan læse teksten igennem, før den deles.', 'The customer can review the text before posting.'),
          t('Dit firma får mange flere ægte 5-stjernede Google-anmeldelser.', 'Your brand collects more real 5-star Google reviews effortlessly.'),
        ],
        beatDurationMs: 9000,
      },
    ],
    [tenantName, t],
  );

  const [index, setIndex] = useState(0);
  const [activeBeat, setActiveBeat] = useState<0 | 1 | 2>(0);
  const [direction, setDirection] = useState<-1 | 1>(1);
  const [playing, setPlaying] = useState(false);
  const phone = usePhoneLayout();
  const safeIndex = Math.min(Math.max(index, 0), Math.max(scenes.length - 1, 0));
  const activeScene = sceneAt(scenes, safeIndex);
  const activeBeats = activeScene?.beats?.length ? activeScene.beats : [{ step: '01', label: '' }];
  const activeBeatRow = beatAt(activeScene, activeBeat);
  const activeBenefit = activeScene?.benefits?.[0];
  const phoneScenes = [
    [t('Efter lukketid','After hours'), t('Kunden finder dig på Google.', 'A customer finds you on Google.'), t('Kunden ser, at receptionisten kan svare nu.', 'They see the receptionist can answer now.'), t('Kunden vælger at ringe.', 'They choose to call.')],
    [t('Det første opkald','The first call'), t('Kunden ringer fra profilen.', 'The customer calls from your profile.'), t('Receptionisten præsenterer sig.', 'The receptionist introduces itself.'), t('Kunden spørger ind til weekenden.', 'The caller asks about weekends.')],
    [t('Opfølgning på SMS','Follow-up by text'), t('Receptionisten spørger om lov først.', 'The receptionist asks permission first.'), t('Kunden siger ja til en SMS.', 'The customer agrees to a text.'), t('Kunden får et projekteksempel.', 'The customer receives a project example.')],
    [t('Prisoverslag','Cost estimate'), t('Skift opgave for at se et andet overslag.', 'Choose a project to compare estimates.'), t('Kunden ser den samlede pris inkl. moms.', 'The customer sees the total including VAT.'), t('Du gennemgår udkastet før afsendelse.', 'You review the draft before sending.')],
    [t('Fra kontakt til besøg','From enquiry to visit'), t('Henvendelsen lander i din indbakke.', 'The enquiry reaches your inbox.'), t('Du aftaler en tid med kunden.', 'You agree on a time with the customer.'), t('Du markerer opgaven som udført.', 'You mark the job complete.')],
    [t('Kundens anmeldelse','Customer review'), t('Kunden bliver bedt om feedback.', 'The customer is invited to leave feedback.'), t('Kunden vælger selv stjerner og tekst.', 'They choose a rating and write a review.'), t('Kunden gennemgår teksten før deling.', 'They review the text before posting.')],
  ];
  const phoneTitle = phoneRowAt(phoneScenes, safeIndex, 0, activeScene?.shortLabel ?? '');
  const phoneCaption = (row: number, fallback: string) => phoneRowAt(phoneScenes, safeIndex, row, fallback);
  const position = safeIndex * 3 + activeBeat;
  const count = Math.max(scenes.length * 3, 1);
  const dialogRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, true, onClose);

  const move = useCallback((target: number, auto = false) => {
    if (!Number.isFinite(target)) return;
    const next = ((Math.trunc(target) % count) + count) % count;
    const nextIndex = Math.min(Math.floor(next / 3), Math.max(scenes.length - 1, 0));
    if (!auto) setPlaying(false);
    setDirection(next < position ? -1 : 1);
    setIndex(nextIndex);
    setActiveBeat((next % 3) as 0 | 1 | 2);
    if (nextIndex !== index) {
      scrollRef.current?.scrollTo(0, 0);
    } else if (scrollRef.current && stageRef.current) {
      const scroller = scrollRef.current;
      const offset = stageRef.current.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      if (window.matchMedia?.('(max-width: 639px)')?.matches) scroller.scrollTo(0, 0);
      else if (offset < 0) scroller.scrollBy(0, offset);
    }
  }, [count, index, position, scenes.length]);

  useEffect(() => {
    if (!playing) return;
    const pause = () => setPlaying(false);
    const observer = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(entries => {
          const entry = entries[0];
          if (entry && !entry.isIntersecting) pause();
        })
      : null;
    if (observer && stageRef.current) observer.observe(stageRef.current);
    document.addEventListener('visibilitychange', pause);
    const beatDuration = Number.isFinite(activeScene?.beatDurationMs) ? activeScene.beatDurationMs : 9000;
    const timer = window.setTimeout(() => {
      if (position === count - 1) pause();
      else move(position + 1, true);
    }, beatDuration);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', pause);
      window.clearTimeout(timer);
    };
  }, [playing, position, count, move, activeScene?.beatDurationMs]);

  return (
    <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true"
      aria-label={t('Kundeoplevelse', 'Customer Journey')}
      onKeyDown={event => {
        if (event.target instanceof HTMLSelectElement) return;
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          move(position + (event.key === 'ArrowRight' ? 1 : -1));
        } else if (event.key === ' ' && event.target === event.currentTarget) {
          event.preventDefault();
          setPlaying(value => !value);
        }
      }}
      className="fixed inset-0 z-[80] grid place-items-center bg-black/60 sm:p-5">
      <TheaterBoundary position={position} onClose={onClose} onNext={() => move(position + 1)}
        labels={{
          title: t('Guiden kunne ikke vises', 'The guide could not be shown'),
          description: t('Du kan prøve igen, gå videre eller lukke guiden. Resten af siden virker stadig.', 'You can retry, go to the next step, or close the guide. The rest of the page still works.'),
          retry: t('Prøv igen', 'Retry'),
          next: t('Næste', 'Next'),
          close: t('Luk', 'Close'),
        }}>
      <motion.div initial={reduceMotion ? false : {opacity: 0, y: 12}} animate={{opacity: 1, y: 0}}
        transition={springFor(reduceMotion, SPRING_SOFT)}
        className="theater-surface flex h-dvh min-h-0 w-full max-w-5xl flex-col overflow-hidden bg-[var(--panel)] pt-[env(safe-area-inset-top)] text-[var(--text)] sm:h-auto sm:max-h-[92dvh] sm:rounded-3xl">
        <header className="flex shrink-0 items-center gap-3 px-4 py-2 sm:px-6">
          <label className="relative flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg focus-within:ring-2">
            <span className="text-sm font-semibold tabular-nums text-[var(--accent-primary)]">{safeIndex+1} / {scenes.length}</span>
            <span className="truncate text-sm font-semibold">{activeScene?.shortLabel ?? ''}</span>
            <ChevronDown size={16} className="shrink-0"/>
            <select className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
              aria-label={t('Vælg kapitel', 'Choose chapter')} value={safeIndex}
              onClick={() => setPlaying(false)} onChange={e => move((Number(e.target.value) || 0)*3)}>
              {scenes.map((scene,i) => <option key={scene.id} value={i}>{i+1}. {scene.shortLabel}</option>)}
            </select>
          </label>
          <button type="button" onClick={onClose} aria-label={t('Luk','Close')} className="grid size-11 shrink-0 place-items-center rounded-full bg-[var(--surface-raised)]"><X size={18}/></button>
        </header>
        <div aria-hidden className="flex shrink-0 gap-1 px-4 sm:px-6">
          {scenes.map((scene,i) => <div key={scene.id} className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--line)]">
            <div className="h-full bg-[var(--accent-primary)] motion-safe:transition-[width]" style={{width: i < safeIndex ? '100%' : i === safeIndex ? (Math.min(activeBeat+1, activeBeats.length)*100/activeBeats.length)+'%' : '0%'}}/>
          </div>)}
        </div>
        <div ref={scrollRef} onPointerDown={() => setPlaying(false)} onWheel={() => setPlaying(false)}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain sm:flex-auto">
          <div className={phone ? 'phone-story' : 'grid grid-cols-1 gap-4 p-6 lg:grid-cols-[0.9fr_1.1fr] lg:gap-8'}>
            <div aria-live={playing ? 'off' : 'polite'} className="min-w-0 lg:self-end">
              <p className="mb-1 truncate text-sm text-[var(--text-secondary)]">Demo · {tenantName}</p>
              {phone ? <h2 className="display text-2xl font-semibold leading-tight tracking-tight">{phoneTitle}</h2> : <KineticHeadline text={activeScene?.headline ?? ''} as="h2" disableMagnify className="display text-2xl font-semibold leading-tight tracking-tight sm:text-3xl"/>}
            </div>
            <p aria-live={playing ? 'off' : 'polite'} className="-mt-2 text-sm leading-5 text-[var(--text-secondary)] sm:hidden">
              {phoneCaption(activeBeat + 1, activeBeatRow.label.replaceAll('**', ''))}
            </p>
            <div data-story-stage="" ref={stageRef} className="min-w-0 overflow-hidden rounded-2xl lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-center">
              <SceneBoundary position={position} pause={() => setPlaying(false)}
                description={activeBeatRow.label.replaceAll('**', '')}
                retry={t('Prøv at vise scenen igen', 'Retry scene')}>
              <CustomerJourneyVideoStage sceneId={activeScene?.id ?? 'discovery'}
                beat={activeBeat} direction={direction} playing={playing} tenantName={tenantName} tenantSlug={tenantSlug} isDanish={isDanish}/>
              </SceneBoundary>
            </div>
            <div>
              <ol className="sm:space-y-1 max-sm:flex max-sm:justify-center max-sm:gap-2">
                {activeBeats.map((item,i) => (
                  <li key={`${item.step}-${i}`}>
                    <button type="button" aria-label={phone ? phoneCaption(i+1, item.label.replaceAll('**', '')) : item.label.replaceAll('**', '')} onClick={() => move(safeIndex*3+i)} aria-current={activeBeat===i ? 'step' : undefined}
                      className="flex min-h-11 min-w-11 w-full items-center max-sm:justify-center gap-3 rounded-xl px-3 py-2 text-left text-sm leading-5 text-[var(--text-secondary)] aria-[current=step]:bg-[var(--accent-soft)] aria-[current=step]:text-[var(--text)]">
                      <span className="font-mono text-xs font-semibold text-[var(--accent-primary)]">{item.step}</span>
                      <span className="max-sm:hidden"><MagnifyingText text={item.label} disableMagnify/></span>
                    </button>
                  </li>
                ))}
              </ol>
              {activeBenefit ? <p className="mt-4 hidden sm:flex gap-2 border-t border-[var(--line)] pt-4 text-sm"><CheckCircle2 size={16} className="mt-0.5 shrink-0 text-[var(--accent-primary)]"/>{activeBenefit}</p> : null}
              <div className="flex flex-wrap items-center justify-between gap-1">
              {phone && onTryLiveDemo && <button type="button" className="min-h-11 text-sm font-semibold text-[var(--accent-primary)]" onClick={onTryLiveDemo}>{t('Prøv selv','Try it live')}</button>}
              <button type="button" className="min-h-11 text-sm underline underline-offset-4" onClick={onSwitchToOwner}>{t('Se ejer-guiden','Switch to owner guide')}</button></div>
            </div>
          </div>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] sm:px-6">
          {!phone && onTryLiveDemo && <button type="button" onClick={onTryLiveDemo} className="flex min-h-11 items-center gap-2 text-sm font-medium">
            {demoActionLabel ?? t('Prøv receptionisten','Try the receptionist')}<ExternalLink size={15}/>
          </button>}
          <div className="ml-auto flex items-center gap-2 max-sm:w-full">
            <button type="button" className="grid size-11 place-items-center rounded-xl bg-[var(--surface-raised)]" onClick={() => {
                if (!playing) {
                  scrollRef.current?.scrollTo(0, 0);
                  if (position === count - 1) move(0);
                }
                setPlaying(!playing);
              }}
              aria-label={playing ? t('Pause','Pause') : t('Afspil automatisk','Play automatically')}>
              {playing ? <Pause size={18}/> : <Play size={18}/>}
            </button>
            <button type="button" disabled={position===0} onClick={() => move(position-1)}
              className={buttonClass('secondary','sm','!min-h-11 max-sm:flex-1')}><ArrowLeft size={15}/>{t('Tilbage','Back')}</button>
            <button type="button" onClick={() => move(position+1)} className={buttonClass('primary','sm','guide-next !min-h-12 px-5 text-sm font-semibold max-sm:flex-[1.6]')}>
              {position===count-1 ? t('Start forfra','Replay') : t('Næste','Next')}<ArrowRight size={15}/>
            </button>
          </div>
        </footer>
      </motion.div>
      </TheaterBoundary>
    </div>
  );
}
