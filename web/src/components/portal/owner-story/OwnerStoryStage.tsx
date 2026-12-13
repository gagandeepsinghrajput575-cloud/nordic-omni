'use client';

import { motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  MessageSquare,
  Mic,
  PhoneCall,
  Rewind,
  RotateCcw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  User,
} from 'lucide-react';
import { SPRING, SPRING_SOFT, springFor } from '@/lib/motion/springs';
import { buttonClass } from '@/components/ui/form';
import { formatDkk } from '@/lib/i18n/format';
import type { OwnerStoryBeat, OwnerStoryCaseData } from '@/components/portal/owner-story/ownerStoryData';

interface OwnerStoryStageProps {
  beat: OwnerStoryBeat;
  beatProgress: number;
  caseData: OwnerStoryCaseData;
  isDanish: boolean;
  reduceMotion: boolean;
  onTryLive: () => void;
  onReplay: () => void;
}

function DeterministicWaveform({ progress, active, reduceMotion }: { progress: number; active: boolean; reduceMotion: boolean }) {
  const bars = 16;
  return (
    <div className="flex h-6 items-center gap-[3px]" aria-hidden>
      {Array.from({ length: bars }).map((_, idx) => {
        const wave = reduceMotion || !active
          ? 0.35 + (idx % 4) * 0.14
          : 0.25 + 0.72 * Math.abs(Math.sin(progress * Math.PI * 5 + idx * 0.65));
        return (
          <span
            key={idx}
            className="h-full w-[3px] origin-center rounded-full bg-[var(--accent-primary)]"
            style={{ transform: `scaleY(${wave.toFixed(3)})` }}
          />
        );
      })}
    </div>
  );
}

function ExampleBadge({ isDanish }: { isDanish: boolean }) {
  return (
    <span className="inline-flex items-center rounded-md border border-[var(--line)] bg-[var(--surface-raised)] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[var(--muted)]">
      {isDanish ? 'Eksempeldata' : 'Example data'}
    </span>
  );
}

function StagedAppChrome({
  tenantName,
  activeTab,
  unreadCount,
  timeLabel,
  showExampleBadge,
  isDanish,
  children,
}: {
  tenantName: string;
  activeTab: 'assistant' | 'leads' | 'today';
  unreadCount?: number;
  timeLabel: string;
  showExampleBadge?: boolean;
  isDanish: boolean;
  children: React.ReactNode;
}) {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const tabs: Array<{ id: 'today' | 'leads' | 'assistant'; label: string; badge?: number }> = [
    { id: 'today', label: t('I dag', 'Today') },
    { id: 'leads', label: t('Kunder & Pipeline', 'Leads'), badge: unreadCount },
    { id: 'assistant', label: t('AI Assistent', 'AI Assistant') },
  ];

  return (
    <div className="w-full overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--bg)]">
      {/* Top workspace chrome — shows manual tabs remain available */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--panel)] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--accent-primary)]" aria-hidden />
          <span className="truncate text-[12.5px] font-medium text-[var(--text)]">{tenantName}</span>
          <span className="hidden font-mono text-[11px] tabular-nums text-[var(--muted)] sm:inline">· {timeLabel}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {showExampleBadge ? <ExampleBadge isDanish={isDanish} /> : null}
          <div className="hidden items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] p-0.5 md:flex" aria-hidden>
            {tabs.map((tab) => (
              <span
                key={tab.id}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium ${
                  activeTab === tab.id
                    ? 'bg-[var(--panel)] text-[var(--text)]'
                    : 'text-[var(--muted)]'
                }`}
              >
                {tab.label}
                {tab.badge ? (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent-soft)] px-1 font-mono text-[10px] tabular-nums text-[var(--accent-primary)]">
                    {tab.badge}
                  </span>
                ) : null}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Stage body */}
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  );
}

export function OwnerStoryStage({
  beat,
  beatProgress,
  caseData,
  isDanish,
  reduceMotion,
  onTryLive,
  onReplay,
}: OwnerStoryStageProps) {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const dkk = (value: number) => `${formatDkk(value, isDanish ? 'da' : 'en')} kr.`;
  const p = reduceMotion ? 1 : beatProgress;

  // Deterministic rewind clock from 15:10 -> 13:15 during Beat 2.1
  const rewindMinutes = Math.round(910 - Math.min(1, p * 1.45) * 115); // 15:10 (910) -> 13:15 (795)
  const rewindClock = `${String(Math.floor(rewindMinutes / 60)).padStart(2, '0')}:${String(rewindMinutes % 60).padStart(2, '0')}`;

  return (
    <motion.div
      key={beat.id}
      initial={reduceMotion ? false : { opacity: 0, x: beat.isRewind ? -14 : 10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={springFor(reduceMotion, SPRING_SOFT)}
      className="mx-auto flex w-full max-w-[820px] flex-col gap-4"
    >
      {/* Beat headline & dual-control pill */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[11.5px] font-medium text-[var(--accent-primary)]">
            {beat.isRewind ? <Rewind size={13} aria-hidden /> : null}
            {beat.stepLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--line)] bg-[var(--surface-raised)] px-2.5 py-1 text-[11.5px] text-[var(--text-secondary)]">
            <SlidersHorizontal size={12} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
            {beat.dualControlCue}
          </span>
        </div>
        <h2 className="text-[20px] font-medium leading-[1.22] tracking-[-0.02em] text-[var(--text)] sm:text-[24px]">
          {beat.headline}
        </h2>
      </div>

      {/* ACT 1: OWNER FIRST */}
      {beat.id === '1.1' ? (
        <StagedAppChrome tenantName={caseData.tenantName} activeTab="assistant" timeLabel="15:10" isDanish={isDanish}>
          <div className="space-y-5 py-2">
            <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5">
              <p className="text-[15px] font-medium leading-relaxed text-[var(--text)] sm:text-[16px]">
                {t(
                  'Kan du tale eller skrive en besked? Så kan du bruge appen.',
                  'If you can talk or write a message, you can use this app.',
                )}
              </p>
              <motion.p
                initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: p > 0.2 ? 1 : 0, y: p > 0.2 ? 0 : 6 }}
                transition={springFor(reduceMotion, SPRING_SOFT)}
                className="text-[14px] leading-relaxed text-[var(--text-secondary)]"
              >
                {t(
                  'Tal eller skriv til din assistent. Spørg om det, du vil vide, så finder den oplysningerne frem for dig.',
                  'Talk or write to your assistant. Ask what you want to know, and it will pull up the details for you.',
                )}
              </motion.p>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-control)] bg-[var(--panel)] px-3.5 py-2.5">
              <span className="text-[13px] text-[var(--muted)]">
                {t('Skriv eller indtal dit spørgsmål…', 'Type or speak your question…')}
              </span>
              <div className="flex items-center gap-2">
                <span className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 text-[12px] font-medium text-[var(--accent-primary)]">
                  <Mic size={14} aria-hidden />
                  {t('Tal', 'Speak')}
                </span>
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--primary-bg)] text-[var(--primary-ink)]">
                  <Send size={14} aria-hidden />
                </span>
              </div>
            </div>
          </div>
        </StagedAppChrome>
      ) : null}

      {beat.id === '1.2' ? (
        <StagedAppChrome
          tenantName={caseData.tenantName}
          activeTab="assistant"
          unreadCount={1}
          timeLabel={t('15:10 · Efter opgaven', '15:10 · After the job')}
          showExampleBadge
          isDanish={isDanish}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--panel)] text-[var(--accent-primary)]">
                  <Mic size={15} aria-hidden />
                </span>
                <span className="text-[12.5px] font-medium text-[var(--text)]">
                  {t('Lytter til din stemme…', 'Listening to your voice…')}
                </span>
              </div>
              <DeterministicWaveform progress={p} active={p < 0.78} reduceMotion={reduceMotion} />
            </div>

            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={springFor(reduceMotion, SPRING_SOFT)}
              className="ml-auto max-w-[88%] rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[14px] font-medium text-[var(--text)]"
            >
              {t('“Hvem ringede, mens jeg var på opgaven?”', '“Who called while I was on the job?”')}
            </motion.div>

            <motion.div
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: p > 0.45 ? 1 : 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.25 }}
              className="flex items-center gap-2 border-l-2 border-[var(--accent-primary)] pl-3.5 text-[13px] text-[var(--text-secondary)]"
            >
              <Clock size={14} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
              <span>{t('Finder opkald fra i dag…', 'Pulling up today’s calls…')}</span>
            </motion.div>
          </div>
        </StagedAppChrome>
      ) : null}

      {beat.id === '1.3' ? (
        <StagedAppChrome
          tenantName={caseData.tenantName}
          activeTab="assistant"
          unreadCount={1}
          timeLabel="15:10"
          showExampleBadge
          isDanish={isDanish}
        >
          <div className="space-y-3.5">
            <div className="ml-auto max-w-[85%] rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[13px] text-[var(--text)]">
              {t('Hvem ringede, mens jeg var på opgaven?', 'Who called while I was on the job?')}
            </div>

            <div className="space-y-3 border-l-2 border-[var(--accent-primary)] pl-4">
              <p className="text-[13.5px] text-[var(--text)]">
                {t('Du fik 1 nyt opkald kl. 13:15, mens du var på opgaven:', 'You had 1 new call at 13:15 while you were on site:')}
              </p>

              <motion.div
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={springFor(reduceMotion, SPRING)}
                className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <User size={15} className="text-[var(--accent-primary)]" aria-hidden />
                    <span className="text-[14px] font-medium text-[var(--text)]">{caseData.callerName}</span>
                    <span className="font-mono text-[12px] tabular-nums text-[var(--muted)]">{caseData.callerPhone}</span>
                  </div>
                  <span className="rounded-md border border-[var(--success-line)] bg-[var(--success-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--success)]">
                    {t('Besvaret af AI-receptionist', 'Answered by AI receptionist')}
                  </span>
                </div>
                <p className="mt-2 text-[13px] text-[var(--text)]">{caseData.scopeShort}</p>
                <p className="mt-1 flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                  <MapPin size={13} className="shrink-0 text-[var(--muted)]" aria-hidden />
                  {caseData.address}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5 text-[12px]">
                  <span className="text-[var(--muted)]">{t('Åbn manuelt i Kunder & Pipeline', 'Open manually in Leads')}</span>
                  <span className="font-medium text-[var(--accent-primary)]">{t('Eller spørg videre her i chatten →', 'Or keep asking in chat →')}</span>
                </div>
              </motion.div>
            </div>
          </div>
        </StagedAppChrome>
      ) : null}

      {/* ACT 2: BRIEF REWIND TO HOMEOWNER CALL */}
      {beat.id === '2.1' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 py-2.5">
            <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[var(--accent-primary)]">
              <Rewind size={15} aria-hidden />
              {t('Spoler tilbage · 2 timer tidligere', 'Rewinding · 2 hours earlier')}
            </span>
            <span className="font-mono text-[13px] font-medium tabular-nums text-[var(--text)]">
              Kl. {rewindClock}
            </span>
          </div>

          <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--success-line)] bg-[var(--success-soft)] text-[var(--success)]">
                  <PhoneCall size={16} aria-hidden />
                </span>
                <div>
                  <p className="text-[13.5px] font-medium text-[var(--text)]">
                    {t(`Indgående opkald · ${caseData.tenantName}`, `Incoming call · ${caseData.tenantName}`)}
                  </p>
                  <p className="font-mono text-[11.5px] tabular-nums text-[var(--muted)]">
                    {caseData.callerName} · 13:15
                  </p>
                </div>
              </div>
              <ExampleBadge isDanish={isDanish} />
            </div>

            <div className="mt-4 space-y-3">
              <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] px-4 py-3 text-[13.5px] leading-relaxed text-[var(--text)]">
                <p className="mb-1 text-[11px] font-medium text-[var(--accent-primary)]">
                  {t('Dansk AI-receptionist', 'Danish AI receptionist')}
                </p>
                {t(
                  `“Goddag, du taler med ${caseData.tenantName}. Vores håndværkere er ude på opgave lige nu, men jeg tager gerne imod din henvendelse, så ejeren har alle detaljer.”`,
                  `“Hello, you’ve reached ${caseData.tenantName}. Our team is out on a job right now, and I’d be glad to take down your details for the owner.”`,
                )}
              </div>
              <div className="flex items-center justify-between px-1">
                <span className="text-[12px] text-[var(--text-secondary)]">
                  {t('Svarer roligt — ingen telefonsvarer', 'Answers calmly — no voicemail')}
                </span>
                <DeterministicWaveform progress={p} active reduceMotion={reduceMotion} />
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {beat.id === '2.2' ? (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5">
          <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
            <span className="text-[13px] font-medium text-[var(--text)]">
              {t('Live opkald · Opgave og adresse registreres', 'Live call · Capturing scope and address')}
            </span>
            <ExampleBadge isDanish={isDanish} />
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="space-y-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3.5 text-[13px]">
              <p className="text-[11px] font-medium text-[var(--muted)]">{caseData.callerName}</p>
              <p className="leading-relaxed text-[var(--text)]">
                {t(
                  '“Vi skal have skiftet en gammel træterrasse på ca. 26 m² i lærketræ og lavet en 2-trins trappe til haven. Det er på Birkelundvej 14 i Kongens Lyngby.”',
                  '“We need an old timber deck of about 26 m² replaced in larch plus a 2-step garden stair. It’s at Birkelundvej 14 in Kongens Lyngby.”',
                )}
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3">
                <p className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                  <span>{t('Opgave', 'Job scope')}</span>
                  <Check size={13} className="text-[var(--success)]" aria-hidden />
                </p>
                <p className="mt-1 text-[13px] font-medium text-[var(--text)]">{caseData.scopeShort}</p>
              </div>
              <motion.div
                initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: p > 0.25 ? 1 : 0, y: p > 0.25 ? 0 : 6 }}
                transition={springFor(reduceMotion, SPRING_SOFT)}
                className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3"
              >
                <p className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                  <span>{t('Adresse', 'Address')}</span>
                  <Check size={13} className="text-[var(--success)]" aria-hidden />
                </p>
                <p className="mt-1 text-[13px] font-medium text-[var(--text)]">{caseData.address}</p>
              </motion.div>
            </div>
          </div>
        </div>
      ) : null}

      {beat.id === '2.3' ? (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--accent-primary)]">
              {t('Dit valgte kontrolspørgsmål før kørsel', 'Your practical screening question')}
            </span>
            <ExampleBadge isDanish={isDanish} />
          </div>

          <div className="mt-4 space-y-3 text-[13px]">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3.5">
              <p className="text-[11px] font-medium text-[var(--accent-primary)]">{t('AI-receptionist', 'AI receptionist')}</p>
              <p className="mt-1 leading-relaxed text-[var(--text)]">
                {t(
                  '“Inden ejeren vender tilbage: Er der fri adgang til baghaven for materialer og bortkørsel, og hvornår ønsker I det udført?”',
                  '“Before the owner gets back to you: is there clear access to the backyard for materials and removal, and when would you like it done?”',
                )}
              </p>
            </div>

            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: p > 0.25 ? 1 : 0, y: p > 0.25 ? 0 : 6 }}
              transition={springFor(reduceMotion, SPRING_SOFT)}
              className="rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3.5"
            >
              <p className="text-[11px] font-medium text-[var(--muted)]">{caseData.callerName}</p>
              <p className="mt-1 leading-relaxed text-[var(--text)]">
                {t(
                  '“Ja, der er 2,2 meter fri indkørsel direkte til haven, og vi vil meget gerne have det lavet inden juni.”',
                  '“Yes, there’s a 2.2-metre clear driveway straight into the garden, and we’d like it done before June.”',
                )}
              </p>
            </motion.div>

            <div className="flex items-center gap-2 rounded-lg border border-[var(--success-line)] bg-[var(--success-soft)] px-3 py-2 text-[12px] text-[var(--success)]">
              <ShieldCheck size={14} className="shrink-0" aria-hidden />
              <span>
                {t(
                  'Ingen pris eller aftale lovet — samlet pænt til ejerens overblik',
                  'No price or slot promised — packaged cleanly for the owner',
                )}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* ACT 3: BACK TO OWNER */}
      {beat.id === '3.1' ? (
        <StagedAppChrome
          tenantName={caseData.tenantName}
          activeTab="leads"
          timeLabel={t('Tilbage til kl. 15:10', 'Back to 15:10')}
          showExampleBadge
          isDanish={isDanish}
        >
          <div className="space-y-3.5">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[15px] font-medium text-[var(--text)]">{caseData.callerName}</p>
                  <p className="font-mono text-[12px] tabular-nums text-[var(--muted)]">
                    {caseData.callerPhone} · {caseData.address}
                  </p>
                </div>
                <span className="rounded-md border border-[var(--line)] bg-[var(--surface-raised)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text)]">
                  {t('Ny henvendelse', 'New enquiry')}
                </span>
              </div>

              <p className="mt-3 text-[13px] text-[var(--text-secondary)]">{caseData.scopeShort}</p>

              <motion.div
                initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={springFor(reduceMotion, SPRING)}
                className="mt-3 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3"
              >
                <p className="text-[11px] font-medium text-[var(--accent-primary)]">
                  {t('Nøgledetalje før du kører ud', 'Key decision detail before driving out')}
                </p>
                <p className="mt-1 text-[13px] font-medium text-[var(--text)]">
                  {caseData.screeningDetail} · {caseData.timeline}
                </p>
              </motion.div>

              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3 text-[12px]">
                <div className="flex gap-2">
                  <span className="rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] px-2.5 py-1 text-[var(--text-secondary)]">
                    {t('Ring op selv', 'Call manually')}
                  </span>
                  <span className="rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] px-2.5 py-1 text-[var(--text-secondary)]">
                    {t('Book i kalender', 'Book manually')}
                  </span>
                </div>
                <span className="font-medium text-[var(--accent-primary)]">
                  {t('Eller sig til assistenten, hvad den skal gøre', 'Or tell the assistant what to do')}
                </span>
              </div>
            </div>
          </div>
        </StagedAppChrome>
      ) : null}

      {beat.id === '3.2' ? (
        <StagedAppChrome tenantName={caseData.tenantName} activeTab="assistant" timeLabel="15:11" showExampleBadge isDanish={isDanish}>
          <div className="space-y-3.5">
            <div className="ml-auto max-w-[90%] rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[13.5px] text-[var(--text)]">
              {t(
                '“Lav et kort SMS-udkast til Søren og spørg, om jeg må kigge forbi i morgen kl. 15:30 og måle op.”',
                '“Draft a short SMS to Søren asking if I can stop by tomorrow at 15:30 to take measurements.”',
              )}
            </div>

            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={springFor(reduceMotion, SPRING_SOFT)}
              className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-medium text-[var(--text)]">
                  {t('SMS-udkast til Søren Lindholm', 'SMS draft to Søren Lindholm')}
                </span>
                <span className="rounded-md border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
                  {t('Kladde — ikke sendt', 'Draft — not sent')}
                </span>
              </div>
              <p className="mt-2.5 rounded-lg bg-[var(--surface-raised)] p-3 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                {t(
                  `Hej Søren, tak for dit opkald til ${caseData.tenantName}. Jeg har set detaljerne om træterrassen på Birkelundvej 14. Passer det, at jeg kigger forbi i morgen kl. 15:30 og måler op? Mvh. ${caseData.tenantName}`,
                  `Hi Søren, thanks for calling ${caseData.tenantName}. I reviewed your details for the timber deck at Birkelundvej 14. Would tomorrow at 15:30 work for me to stop by and measure? Best, ${caseData.tenantName}`,
                )}
              </p>
            </motion.div>
          </div>
        </StagedAppChrome>
      ) : null}

      {beat.id === '3.3' ? (
        <StagedAppChrome tenantName={caseData.tenantName} activeTab="assistant" timeLabel="15:12" showExampleBadge isDanish={isDanish}>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4">
              <p className="text-[12px] font-medium text-[var(--muted)]">
                {t('Manuelt (altid muligt)', 'Manual (always available)')}
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                {t(
                  'Du kan altid åbne Kunder & Pipeline, redigere sagen og sende beskeden selv.',
                  'You can always open Leads, edit the record, and send messages yourself.',
                )}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--accent-line)] bg-[var(--panel)] p-4">
              <p className="text-[12px] font-medium text-[var(--accent-primary)]">
                {t('Med assistenten (bare tal eller klik)', 'With the assistant (just speak or tap)')}
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text)]">
                {t(
                  'Assistenten har gjort beskeden klar — du godkender med ét klik eller ved at sige “Godkend”.',
                  'The assistant prepared the message — you approve with one tap or by saying “Approve”.',
                )}
              </p>
              <div className="mt-3 flex items-center gap-2">
                {p > 0.5 ? (
                  <motion.span
                    initial={reduceMotion ? false : { scale: 0.96, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={springFor(reduceMotion, SPRING)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--success-line)] bg-[var(--success-soft)] px-3 py-1.5 text-[12px] font-medium text-[var(--success)]"
                  >
                    <CheckCircle2 size={14} aria-hidden />
                    {t('Godkendt af ejer · Besøg sat til i morgen 15:30', 'Approved by owner · Visit set for tomorrow 15:30')}
                  </motion.span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary-bg)] px-3 py-1.5 text-[12px] font-medium text-[var(--primary-ink)]">
                    <Check size={14} aria-hidden />
                    {t('Godkend og send SMS', 'Approve and send SMS')}
                  </span>
                )}
              </div>
            </div>
          </div>
        </StagedAppChrome>
      ) : null}

      {/* ACT 4: AFTER SITE VISIT -> DICTATE SCOPE -> DRAFT QUOTE */}
      {beat.id === '4.1' ? (
        <StagedAppChrome
          tenantName={caseData.tenantName}
          activeTab="assistant"
          timeLabel={t('Næste dag · 15:55 · Efter besøg', 'Next day · 15:55 · After visit')}
          showExampleBadge
          isDanish={isDanish}
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--panel)] text-[var(--accent-primary)]">
                  <Mic size={15} aria-hidden />
                </span>
                <span className="text-[12.5px] font-medium text-[var(--text)]">
                  {t('Indtaler efter besigtigelsen…', 'Dictating after site visit…')}
                </span>
              </div>
              <DeterministicWaveform progress={p} active reduceMotion={reduceMotion} />
            </div>

            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4 text-[13.5px] leading-relaxed text-[var(--text)]">
              {t(
                '“Lav et tilbuds-udkast til Søren Lindholm. 26 m² lærketerrasse med nyt strøskelet, punktfundamenter og 2-trins trappe. Regn med 32 tømrertimer samt nedrivning og bortkørsel af den gamle terrasse.”',
                '“Create a draft quote for Søren Lindholm. 26 m² larch deck with new sub-frame, point foundations, and a 2-step stair. Include 32 carpenter hours plus demolition and disposal of the old deck.”',
              )}
            </div>

            <div className="flex flex-wrap gap-2 text-[11.5px]">
              {[
                t('26 m² lærketræ', '26 m² larch'),
                t('32 tømrertimer', '32 carpenter hrs'),
                t('Nedrivning + bortkørsel', 'Demolition + disposal'),
              ].map((chip, idx) => (
                <motion.span
                  key={chip}
                  initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: p > 0.2 + idx * 0.18 ? 1 : 0, y: p > 0.2 + idx * 0.18 ? 0 : 4 }}
                  transition={springFor(reduceMotion, SPRING_SOFT)}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--surface-raised)] px-2.5 py-1 text-[var(--text-secondary)]"
                >
                  <Check size={12} className="text-[var(--success)]" aria-hidden />
                  {chip}
                </motion.span>
              ))}
            </div>
          </div>
        </StagedAppChrome>
      ) : null}

      {beat.id === '4.2' || beat.id === '4.3' ? (
        <StagedAppChrome
          tenantName={caseData.tenantName}
          activeTab="assistant"
          timeLabel={beat.id === '4.2' ? '15:56' : '15:57'}
          showExampleBadge
          isDanish={isDanish}
        >
          <div className="space-y-3.5">
            {beat.id === '4.3' ? (
              <div className="ml-auto max-w-[92%] rounded-xl border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 text-[13px] text-[var(--text)]">
                {t(
                  '“Tilføj 4 timer ekstra til tilpasning ved nedløbsrør, og sæt gyldighed til 14 dage.”',
                  '“Add 4 extra hours for fitting around the downpipe, and set validity to 14 days.”',
                )}
              </div>
            ) : null}

            <div className="rounded-xl border border-[var(--line)] bg-[var(--panel)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
                <div className="flex items-center gap-2">
                  <FileText size={15} className="text-[var(--accent-primary)]" aria-hidden />
                  <span className="text-[13.5px] font-medium text-[var(--text)]">
                    {t('Tilbudskladde #1042 · Søren Lindholm', 'Draft quote #1042 · Søren Lindholm')}
                  </span>
                </div>
                {beat.id === '4.3' && p > 0.55 ? (
                  <motion.span
                    initial={reduceMotion ? false : { scale: 1.08, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={springFor(reduceMotion, SPRING)}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--success-line)] bg-[var(--success-soft)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--success)]"
                  >
                    <CheckCircle2 size={13} aria-hidden />
                    {t('Godkendt af ejer', 'Approved by owner')}
                  </motion.span>
                ) : (
                  <span className="rounded-md border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
                    {t('Afventer din godkendelse', 'Awaiting your approval')}
                  </span>
                )}
              </div>

              <div className="mt-3 space-y-2 text-[12.5px]">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[var(--text-secondary)]">
                    {t('Nedrivning & bortkørsel af gammel terrasse', 'Demolition & disposal of old deck')}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-[var(--text)]">{dkk(caseData.disposalFee)}</span>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-[var(--text-secondary)]">
                    {t(`Materialer (${caseData.materialArea} m² lærketræ, strøskelet)`, `Materials (${caseData.materialArea} m² larch, sub-frame)`)}
                  </span>
                  <span className="shrink-0 font-mono tabular-nums text-[var(--text)]">
                    {dkk(caseData.materialArea * caseData.materialRate)}
                  </span>
                </div>
                <div
                  className={`flex items-baseline justify-between gap-3 rounded-lg px-2 py-1 -mx-2 ${
                    beat.id === '4.3' ? 'bg-[var(--accent-soft)]' : ''
                  }`}
                >
                  <span className="text-[var(--text)]">
                    {beat.id === '4.3'
                      ? t(`Arbejdsløn (${caseData.adjustedHours} t × ${caseData.hourlyRate} kr. · +4 t nedløbsrør)`, `Labor (${caseData.adjustedHours} hrs × ${caseData.hourlyRate} DKK · +4 hrs downpipe)`)
                      : t(`Arbejdsløn (${caseData.initialHours} t × ${caseData.hourlyRate} kr.)`, `Labor (${caseData.initialHours} hrs × ${caseData.hourlyRate} DKK)`)}
                  </span>
                  <span className="shrink-0 font-mono font-medium tabular-nums text-[var(--text)]">
                    {dkk((beat.id === '4.3' ? caseData.adjustedHours : caseData.initialHours) * caseData.hourlyRate)}
                  </span>
                </div>
              </div>

              <div className="mt-3 space-y-1 border-t border-[var(--line)] pt-2.5 text-[12.5px]">
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>{t('Subtotal ekskl. moms', 'Subtotal ex. VAT')}</span>
                  <span className="font-mono tabular-nums">
                    {dkk(beat.id === '4.3' ? caseData.adjustedSubtotal : caseData.initialSubtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-[var(--text-secondary)]">
                  <span>{t('25 % moms', '25% VAT')}</span>
                  <span className="font-mono tabular-nums">
                    {dkk(beat.id === '4.3' ? caseData.adjustedVat : caseData.initialVat)}
                  </span>
                </div>
                <div className="flex justify-between pt-1 text-[14px] font-medium text-[var(--text)]">
                  <span>
                    {t('Total inkl. moms', 'Total incl. VAT')}
                    {beat.id === '4.3' ? (
                      <span className="ml-2 font-normal text-[11.5px] text-[var(--muted)]">
                        · {t('Gyldig 14 dage', 'Valid 14 days')}
                      </span>
                    ) : null}
                  </span>
                  <span className="font-mono tabular-nums">
                    {dkk(beat.id === '4.3' ? caseData.adjustedTotal : caseData.initialTotal)}
                  </span>
                </div>
              </div>

              {beat.id === '4.3' ? (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                  <span className="text-[11.5px] text-[var(--muted)]">
                    {t('Illustrative eksempeldata baseret på gemte satser', 'Illustrative example data using saved rates')}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium ${
                      p > 0.55
                        ? 'border border-[var(--success-line)] bg-[var(--success-soft)] text-[var(--success)]'
                        : 'bg-[var(--primary-bg)] text-[var(--primary-ink)]'
                    }`}
                  >
                    <Check size={14} aria-hidden />
                    {p > 0.55
                      ? t('Godkendt og klar til kunden', 'Approved and ready for customer')
                      : t('Godkend og send tilbud', 'Approve and send quote')}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </StagedAppChrome>
      ) : null}

      {/* ACT 5: HANDOFF */}
      {beat.id === '5.1' ? (
        <div className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-[var(--text)]">
              {t('Én samlet sag fra første opkald til godkendt tilbud', 'One single enquiry from first call to approved quote')}
            </span>
            <ExampleBadge isDanish={isDanish} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              {
                title: t('1. Opkald besvaret', '1. Call answered'),
                detail: `${caseData.callerName} · 26 m²`,
              },
              {
                title: t('2. Overblik i chat', '2. Summary in chat'),
                detail: t('2,2 m indkørsel · Inden juni', '2.2 m access · Before June'),
              },
              {
                title: t('3. Tilbud godkendt', '3. Quote approved'),
                detail: `${dkk(caseData.adjustedTotal)} ${t('inkl. moms', 'incl. VAT')}`,
              },
            ].map((item, idx) => (
              <motion.div
                key={item.title}
                initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: reduceMotion ? 0 : idx * 0.08 }}
                className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3.5"
              >
                <p className="text-[12.5px] font-medium text-[var(--text)]">{item.title}</p>
                <p className="mt-1 font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">{item.detail}</p>
              </motion.div>
            ))}
          </div>
        </div>
      ) : null}

      {beat.id === '5.2' ? (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5">
          <ul className="space-y-3 text-[14px] text-[var(--text)]">
            {[
              t('Ingen tunge systemer at lære — bare tal eller skriv til din assistent', 'No complex software to learn — just speak or write to your assistant'),
              t('Du kan altid åbne henvendelser, kalender og tilbud manuelt, når du vil', 'Manual access to enquiries, calendar, and quotes whenever you prefer'),
              t('Du gennemgår og godkender altid SMS’er og tilbud, før kunden ser dem', 'You always review and approve SMS replies and quotes before customers see them'),
            ].map((line, idx) => (
              <motion.li
                key={line}
                initial={reduceMotion ? false : { opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: reduceMotion ? 0 : idx * 0.08 }}
                className="flex items-start gap-2.5"
              >
                <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-[var(--success)]" aria-hidden />
                <span>{line}</span>
              </motion.li>
            ))}
          </ul>
        </div>
      ) : null}

      {beat.id === '5.3' ? (
        <div className="rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 sm:p-6">
          <div className="flex items-center gap-2.5 text-[13px] text-[var(--text-secondary)]">
            <MessageSquare size={16} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
            <span>
              {t(
                `Live-assistenten for ${caseData.tenantName} er klar til dine egne spørgsmål.`,
                `The live assistant for ${caseData.tenantName} is ready for your own questions.`,
              )}
            </span>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onTryLive}
              className={`${buttonClass('primary')} !min-h-[48px] w-full px-5 sm:w-auto`}
            >
              {t('Prøv med din egen virksomhed', 'Try it with your own business')}
              <ArrowRight size={16} strokeWidth={1.5} aria-hidden />
            </button>
            <button
              type="button"
              onClick={onReplay}
              className={`${buttonClass('secondary')} !min-h-[48px] w-full sm:w-auto`}
            >
              <RotateCcw size={15} strokeWidth={1.5} aria-hidden />
              {t('Se historien igen', 'Replay story')}
            </button>
          </div>
        </div>
      ) : null}
    </motion.div>
  );
}
