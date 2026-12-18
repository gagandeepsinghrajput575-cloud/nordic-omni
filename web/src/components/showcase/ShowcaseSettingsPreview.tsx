'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  BookOpen,
  Bot,
  Building2,
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  Globe,
  MessageSquare,
  Phone,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { PwaInstallPrompt } from '@/components/portal/PwaInstallPrompt';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { PageHeader } from '@/components/ui/feedback';
import { buttonClass, Input } from '@/components/ui/form';
import { SPRING, SPRING_SOFT, springFor } from '@/lib/motion/springs';

export type ShowcaseSettingsSection = 'hours' | 'knowledge' | null;
type KnowledgeSubTab = 'knowledge' | 'pricing' | 'agent';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface ShowcaseSettingsPreviewProps {
  slug: string;
  companyName: string;
  isDanish: boolean;
  websiteFacts: string[];
  chatHref: string;
  loginHref: string;
  initialSection?: ShowcaseSettingsSection;
}

interface DaySchedule {
  key: string;
  da: string;
  en: string;
  open: string;
  close: string;
  closed: boolean;
}

const DEFAULT_SCHEDULE: DaySchedule[] = [
  { key: 'mon', da: 'Mandag', en: 'Monday', open: '07:00', close: '16:00', closed: false },
  { key: 'tue', da: 'Tirsdag', en: 'Tuesday', open: '07:00', close: '16:00', closed: false },
  { key: 'wed', da: 'Onsdag', en: 'Wednesday', open: '07:00', close: '16:00', closed: false },
  { key: 'thu', da: 'Torsdag', en: 'Thursday', open: '07:00', close: '16:00', closed: false },
  { key: 'fri', da: 'Fredag', en: 'Friday', open: '07:00', close: '15:00', closed: false },
  { key: 'sat', da: 'Lørdag', en: 'Saturday', open: '08:00', close: '12:00', closed: true },
  { key: 'sun', da: 'Søndag', en: 'Sunday', open: '08:00', close: '12:00', closed: true },
];

export function ShowcaseSettingsPreview({
  slug,
  companyName,
  isDanish,
  websiteFacts,
  chatHref,
  loginHref,
  initialSection = null,
}: ShowcaseSettingsPreviewProps) {
  const t = (da: string, en: string) => (isDanish ? da : en);
  const reduceMotion = Boolean(useReducedMotion());

  const [activeSection, setActiveSection] = useState<ShowcaseSettingsSection>(initialSection);
  const [knowledgeTab, setKnowledgeTab] = useState<KnowledgeSubTab>('knowledge');
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const installCardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (standalone) {
      setIsInstalled(true);
      return;
    }
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredInstallPrompt(null);
      setShowInstallGuide(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  // Interactive preview state inside the Opening hours & call routing sub-page
  const [schedule, setSchedule] = useState<DaySchedule[]>(DEFAULT_SCHEDULE);
  const [autoReviewPreview, setAutoReviewPreview] = useState(true);
  const [broadcastPreview, setBroadcastPreview] = useState(
    t(
      'Vi har travlt i denne uge — akutte vandskader tages straks, øvrige besigtigelser bookes fra mandag.',
      'Busy week on site — urgent leaks are prioritized immediately, standard site visits book from Monday.',
    ),
  );

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const publicUrl = `${origin}/showcase/${encodeURIComponent(slug)}?view=assistant`;
  const buttonSnippet = `<a href="${publicUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:8px;padding:12px 18px;border-radius:10px;background:rgb(24 24 27);color:rgb(255 255 255);font-family:sans-serif;font-size:14px;font-weight:500;text-decoration:none;">${t(`Tal med ${companyName}`, `Talk to ${companyName}`)}</a>`;

  function openSection(next: ShowcaseSettingsSection) {
    setActiveSection(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (next) {
        url.searchParams.set('section', next);
      } else {
        url.searchParams.delete('section');
      }
      window.history.replaceState(null, '', url.toString());
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }

  async function handleInstallOnPhone() {
    if (deferredInstallPrompt) {
      setDeferredInstallPrompt(null);
      try {
        await deferredInstallPrompt.prompt();
        if ((await deferredInstallPrompt.userChoice).outcome === 'accepted') {
          setIsInstalled(true);
          setShowInstallGuide(false);
          return;
        }
      } catch {
        // An expired or unsupported prompt can still use the manual instructions.
      }
    }
    setShowInstallGuide(true);
    installCardRef.current?.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'nearest',
    });
  }

  async function copyText(value: string, setCopied: (copied: boolean) => void) {
    setManualCopy(null);
    setCopied(false);
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      setManualCopy(value);
    }
  }

  function updateDay(key: string, patch: Partial<DaySchedule>) {
    setSchedule((prev) => prev.map((day) => (day.key === key ? { ...day, ...patch } : day)));
  }

  const hoursSummary = [
    { day: t('Mandag – fredag', 'Monday – Friday'), hours: '07:00 – 16:00', mode: t('AI tager ubesvarede opkald', 'AI answers missed calls') },
    { day: t('Aften & weekend', 'Evenings & weekends'), hours: '16:00 – 07:00', mode: t('AI besvarer & samler detaljer', 'AI answers & captures details') },
    { day: t('Akutte henvendelser', 'Urgent enquiries'), hours: t('Døgnet rundt', '24/7'), mode: t('Markeres straks til opkald', 'Flagged immediately for callback') },
  ];

  const routingRules = [
    {
      title: t('I arbejdstiden (man–fre)', 'During working hours (Mon–Fri)'),
      detail: t(
        'Hvis du ikke tager telefonen på byggepladsen, svarer AI-receptionisten efter få ring og opsummerer sagen til dig.',
        'When you cannot pick up on site, your AI receptionist answers after a few rings and summarizes the call for you.',
      ),
      badge: t('Aktiv', 'Active'),
    },
    {
      title: t('Aften og weekend', 'Evenings & weekends'),
      detail: t(
        'AI-receptionisten tager imod henvendelsen, afklarer postnummer og opgavetype og gør sagen klar til næste morgen.',
        'The AI receptionist handles the enquiry, collects postcode and job scope, and prepares the case for the next morning.',
      ),
      badge: t('Automatisk', 'Automatic'),
    },
    {
      title: t('Akutte sager & menneskelig overdragelse', 'Urgent cases & human handoff'),
      detail: t(
        'Ved akutte skader (fx vandlækage) eller hvis en kunde beder om ejeren direkte, markeres sagen øverst i I dag til hurtigt tilbagekald.',
        'For emergencies (such as water leaks) or when a caller asks for the owner directly, the case is flagged at the top of Today for immediate callback.',
      ),
      badge: t('Høj prioritet', 'High priority'),
    },
  ];

  const coreKnowledgeTopics = [
    {
      title: t('Opgaver vi tager ind', 'Jobs we take on'),
      status: t('Udgangspunkt fra hjemmeside', 'From website'),
      detail: t(
        'Badeværelser, køkkener, totalrenovering og større tømrer-/mureropgaver. Mindre småreparationer kun for eksisterende kunder.',
        'Bathrooms, kitchens, full renovations, and larger carpentry/masonry projects. Small repairs for existing customers only.',
      ),
    },
    {
      title: t('Køreområde & postnumre', 'Service area & postcodes'),
      status: t('Aktiv regel', 'Active rule'),
      detail: t(
        'Storkøbenhavn og Nordsjælland (inden for ca. 30 km). Ved større renoveringer vurderes længere kørsel individuelt.',
        'Greater Copenhagen and North Zealand (within approx. 30 km). Larger projects outside the area are assessed case by case.',
      ),
    },
    {
      title: t('Spørgsmål før besigtigelse', 'Pre-visit screening questions'),
      status: t('Aktiv regel', 'Active rule'),
      detail: t(
        'Receptionisten plejer at spørge om opgavetype, postnummer, ønsket tidsplan og om kunden ejer boligen, før du kører ud.',
        'The receptionist usually asks for job type, postcode, target timeline, and homeowner confirmation before you drive out.',
      ),
    },
    {
      title: t('Pris- og kalendergrænser', 'Pricing & booking guardrails'),
      status: t('Fast sikkerhedsregel', 'Guardrail'),
      detail: t(
        'Receptionisten lover aldrig en fast pris eller en bindende tid uden din godkendelse — den citerer kun satser fra din godkendte prisliste.',
        'The receptionist never promises a fixed quote or binding calendar slot without your approval — it only quotes rates from your approved price list.',
      ),
    },
  ];

  const samplePrices = [
    { service: t('Faglært håndværker (timepris)', 'Skilled tradesperson (hourly rate)'), price: '625', unit: t('Pr. time', 'Per hour') },
    { service: t('Akut udrykning (inkl. første time)', 'Emergency call-out (incl. first hour)'), price: '1.250', unit: t('Udrykning', 'Call-out') },
    { service: t('Besigtigelse & uforpligtende overslag', 'Site visit & initial estimate'), price: '0', unit: t('Fast pris', 'Fixed price') },
    { service: t('Nedtagning, bortskaffelse & oprydning', 'Demolition, disposal & site clearing'), price: '3.500', unit: t('Fast pris', 'Fixed price') },
  ];

  const quotePreferences = [
    {
      project: t('Badeværelsesrenovering', 'Bathroom renovation'),
      questions: t('Areal i m², vådrumssikring, gulvvarme, eksisterende faldstamme og flisevalg.', 'Area in m², wet-room membrane, underfloor heating, existing drain stack, and tile choice.'),
    },
    {
      project: t('Køkken & vægklargøring', 'Kitchen & wall prep'),
      questions: t('Nedtagning af gammelt køkken, el/VVS-tilpasninger, spartling og malerklargøring.', 'Removal of existing kitchen, electrical/plumbing adjustments, skimming, and paint prep.'),
    },
  ];

  return (
    <div className="space-y-6" data-guide="showcase-settings">
      <AnimatePresence mode="wait" initial={false}>
        {activeSection === 'hours' ? (
          <motion.div
            key="settings-hours"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={springFor(reduceMotion, SPRING_SOFT)}
            className="space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => openSection(null)}
                className={`${buttonClass('ghost', 'sm')} !min-h-[44px] -ml-2`}
              >
                <ArrowLeft size={15} strokeWidth={1.5} aria-hidden />
                {t('Tilbage til Indstillinger', 'Back to Settings')}
              </button>
              <Badge tone="neutral">{t('Forhåndsvisning', 'Preview')}</Badge>
            </div>

            <PageHeader
              eyebrow={t('Indstillinger · Drift', 'Settings · Operations')}
              title={t('Åbningstider & opkaldsregler', 'Opening hours & call routing')}
              description={t(
                'Se hele din 7-dages plan, hvordan opkald fordeles i og uden for arbejdstid, og hvordan akutte sager sendes videre til dig.',
                'Inspect your full 7-day schedule, how calls are routed during and after hours, and how urgent cases hand off to you.',
              )}
              actions={
                <Link href={chatHref} className={buttonClass('secondary')}>
                  <MessageSquare size={15} strokeWidth={1.5} aria-hidden />
                  {t('Ret via AI Assistent', 'Edit via AI Assistant')}
                </Link>
              }
            />

            {/* Full 7-day Opening Hours preview matching HoursForm.tsx */}
            <Card>
              <CardHeader
                title={t('7-dages åbningstider', '7-day opening hours')}
                hint={t(
                  'AI’en bruger disse tider til at fortælle kunder, om I har åbent — prøv at slå en dag til eller fra her i forhåndsvisningen.',
                  'The AI uses these hours to tell callers whether you are open — try toggling a day or adjusting times in this preview.',
                )}
                action={<Clock size={15} strokeWidth={1.5} className="text-[var(--muted)]" aria-hidden />}
              />
              <div className="divide-y divide-[var(--line)]">
                {schedule.map((day) => (
                  <div
                    key={day.key}
                    className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-5 py-3 sm:grid-cols-[120px_100px_1fr]"
                  >
                    <span className="text-[13px] font-medium text-[var(--text)]">{t(day.da, day.en)}</span>
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={day.closed}
                        onChange={(e) => updateDay(day.key, { closed: e.target.checked })}
                      />
                      <span className="text-[12px] text-[var(--muted)]">{t('Lukket', 'Closed')}</span>
                    </label>
                    <div className="col-span-2 flex items-center gap-2 sm:col-span-1 sm:justify-end">
                      <Input
                        type="time"
                        value={day.open}
                        disabled={day.closed}
                        onChange={(e) => updateDay(day.key, { open: e.target.value })}
                        aria-label={`${t(day.da, day.en)} ${t('åbner', 'opens')}`}
                        className="w-[114px] tabular-nums"
                      />
                      <span className="text-[12px] text-[var(--muted)]" aria-hidden>
                        –
                      </span>
                      <Input
                        type="time"
                        value={day.close}
                        disabled={day.closed}
                        onChange={(e) => updateDay(day.key, { close: e.target.value })}
                        aria-label={`${t(day.da, day.en)} ${t('lukker', 'closes')}`}
                        className="w-[114px] tabular-nums"
                      />
                    </div>
                  </div>
                ))}
              </div>
              <p className="border-t border-[var(--line)] px-5 py-3 text-[12px] text-[var(--muted)]">
                {t(
                  'Eksempelvisning — i din rigtige app gemmes ændringer her med det samme, eller blot ved at skrive til AI Assistent.',
                  'Preview mode — in your live app, changes save immediately here or whenever you tell your AI Assistant.',
                )}
              </p>
            </Card>

            {/* Call routing & escalation rules */}
            <Card>
              <CardHeader
                title={t('Opkaldsfordeling & eskalering', 'Call routing & escalation')}
                hint={t('Sådan håndterer receptionisten opkald, når telefonen er viderestillet.', 'How the receptionist handles calls when your phone is forwarded.')}
              />
              <ul className="divide-y divide-[var(--line)]">
                {routingRules.map((rule) => (
                  <li key={rule.title} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-[13.5px] font-medium text-[var(--text)]">{rule.title}</p>
                      <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">{rule.detail}</p>
                    </div>
                    <Badge tone="neutral">{rule.badge}</Badge>
                  </li>
                ))}
              </ul>
            </Card>

            {/* Business handoff, broadcast notice & Auto-Review matching BusinessDetailsForm.tsx */}
            <Card>
              <CardHeader
                title={t('Virksomhed, driftsmeddelelse & opfølgning', 'Business handoff, operational notice & follow-up')}
                hint={t('Bruges når AI’en skal sende en sag videre til dig eller læse en aktuel besked højt.', 'Used when the AI hands a case to you or reads out a live operational notice.')}
                action={<Building2 size={15} strokeWidth={1.5} className="text-[var(--muted)]" aria-hidden />}
              />
              <div className="space-y-5 p-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3.5">
                    <p className="text-[11px] text-[var(--muted)]">{t('Virksomhed', 'Company')}</p>
                    <p className="mt-1 truncate text-[13px] font-medium text-[var(--text)]">{companyName}</p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3.5">
                    <p className="text-[11px] text-[var(--muted)]">{t('Overdragelsestelefon', 'Handoff phone')}</p>
                    <p className="mt-1 font-mono text-[13px] tabular-nums text-[var(--text)]">+45 20 14 88 00</p>
                  </div>
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-3.5">
                    <p className="text-[11px] text-[var(--muted)]">{t('E-mail til sager', 'Case email')}</p>
                    <p className="mt-1 truncate text-[13px] text-[var(--text)]">kontakt@{slug}.dk</p>
                  </div>
                </div>

                <div className="space-y-2">
                  <label htmlFor="preview-broadcast" className="block text-[12.5px] font-medium text-[var(--text)]">
                    {t('Aktuel driftsmeddelelse (læses højt af receptionisten)', 'Live operational notice (read out by the receptionist)')}
                  </label>
                  <textarea
                    id="preview-broadcast"
                    rows={2}
                    value={broadcastPreview}
                    onChange={(e) => setBroadcastPreview(e.target.value)}
                    className="input w-full py-2.5 text-[13px] leading-relaxed"
                  />
                </div>

                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4">
                  <input
                    type="checkbox"
                    checked={autoReviewPreview}
                    onChange={(e) => setAutoReviewPreview(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-[var(--border-control)]"
                  />
                  <span className="text-[13px]">
                    <span className="block font-medium text-[var(--text)]">
                      {t('Automatisk anmeldelses-tilstand (Auto-Review)', 'Auto-Review Mode')}
                    </span>
                    <span className="mt-0.5 block text-[12px] text-[var(--muted)]">
                      {t(
                        'Send automatisk en høflig besked efter en afsluttet opgave, så kunden let kan kopiere sine egne ord til Google.',
                        'Automatically send a polite follow-up when a job is marked complete so the customer can share their own words on Google.',
                      )}
                    </span>
                  </span>
                </label>
              </div>
            </Card>
          </motion.div>
        ) : activeSection === 'knowledge' ? (
          <motion.div
            key="settings-knowledge"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={springFor(reduceMotion, SPRING_SOFT)}
            className="space-y-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => openSection(null)}
                className={`${buttonClass('ghost', 'sm')} !min-h-[44px] -ml-2`}
              >
                <ArrowLeft size={15} strokeWidth={1.5} aria-hidden />
                {t('Tilbage til Indstillinger', 'Back to Settings')}
              </button>
              <Badge tone="neutral">{t('Forhåndsvisning', 'Preview')}</Badge>
            </div>

            <PageHeader
              eyebrow={t('Indstillinger · Viden & priser', 'Settings · Knowledge & pricing')}
              title={t('Det din receptionist ved', 'What your receptionist knows')}
              description={t(
                'Gennemse din vidensbase, godkendte prisliste og receptionistens profil. Alt her kan også ændres blot ved at tale eller skrive til AI Assistent.',
                'Inspect your knowledge base, approved price list, and receptionist profile. Everything here can also be updated simply by talking or writing to AI Assistant.',
              )}
              actions={
                <Link href={chatHref} className={buttonClass('secondary')}>
                  <MessageSquare size={15} strokeWidth={1.5} aria-hidden />
                  {t('Ret via AI Assistent', 'Edit via AI Assistant')}
                </Link>
              }
            />

            {/* 3 focused sub-tabs matching real portal SettingsPanels */}
            <div
              role="tablist"
              aria-label={t('Sektioner for viden og AI', 'Knowledge and AI sections')}
              className="grid w-full grid-cols-1 gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-1 sm:inline-grid sm:w-auto sm:grid-cols-3"
            >
              {([
                { id: 'knowledge' as const, label: t('Vidensbase', 'Knowledge Base'), icon: BookOpen },
                { id: 'pricing' as const, label: t('Prisliste', 'Price List'), icon: Banknote },
                { id: 'agent' as const, label: t('AI-profil & tilbud', 'AI Profile & Quotes'), icon: Bot },
              ]).map((tab) => {
                const active = knowledgeTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setKnowledgeTab(tab.id)}
                    className={`relative inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium transition-colors ${
                      active ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="settings-knowledge-pill"
                        transition={springFor(reduceMotion, SPRING)}
                        aria-hidden
                        className="absolute inset-0 rounded-lg border border-[var(--line)] bg-[var(--panel)]"
                      />
                    ) : null}
                    <Icon size={15} strokeWidth={1.5} className="relative z-10 shrink-0" aria-hidden />
                    <span className="relative z-10 whitespace-nowrap">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {knowledgeTab === 'knowledge' ? (
              <div className="space-y-5">
                {websiteFacts.length > 0 ? (
                  <Card>
                    <CardHeader
                      title={t('Hentet automatisk fra din hjemmeside', 'Pulled automatically from your website')}
                      hint={t('Bruges som udgangspunkt ved det første stemmetjek.', 'Used as the baseline for your initial voice test.')}
                      action={<Badge tone="accent">{websiteFacts.length}</Badge>}
                    />
                    <ul className="divide-y divide-[var(--line)]">
                      {websiteFacts.map((fact, idx) => (
                        <li key={idx} className="flex items-start gap-2.5 px-5 py-3.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]" aria-hidden />
                          <span className="break-words">{fact}</span>
                        </li>
                      ))}
                    </ul>
                  </Card>
                ) : null}

                <Card>
                  <CardHeader
                    title={t('Receptionistens kerneviden', 'Core receptionist knowledge')}
                    hint={t('Hver regel kan tilpasses på få sekunder ved at tale eller skrive i AI Assistent.', 'Each rule can be adjusted in seconds by speaking or typing in AI Assistant.')}
                    action={<Badge tone="neutral">{coreKnowledgeTopics.length}</Badge>}
                  />
                  <ul className="divide-y divide-[var(--line)]">
                    {coreKnowledgeTopics.map((topic) => (
                      <li key={topic.title} className="px-5 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[13.5px] font-medium text-[var(--text)]">{topic.title}</p>
                          <div className="flex items-center gap-3">
                            <Badge tone="neutral">{topic.status}</Badge>
                            <Link href={chatHref} className="text-[12.5px] font-medium text-[var(--accent-primary)] hover:underline">
                              {t('Ret i chat', 'Edit in chat')}
                            </Link>
                          </div>
                        </div>
                        <p className="mt-1.5 text-[13px] leading-relaxed text-[var(--text-secondary)]">{topic.detail}</p>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            ) : knowledgeTab === 'pricing' ? (
              <Card>
                <CardHeader
                  title={t('Godkendt prisliste & enhedspriser', 'Approved price list & unit rates')}
                  hint={t('AI’en citerer kun priser herfra. Den finder aldrig på en pris.', 'The AI only quotes prices from this list. It never invents a price.')}
                  action={<Badge tone="neutral">{t('Eksempeldata', 'Sample data')}</Badge>}
                />
                <div className="divide-y divide-[var(--line)]">
                  {samplePrices.map((row) => (
                    <div key={row.service} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[13px]">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-[var(--text)]">{row.service}</p>
                        <p className="text-[12px] text-[var(--muted)]">{row.unit}</p>
                      </div>
                      <span className="font-mono text-[13px] font-medium tabular-nums text-[var(--text)]">
                        {row.price} DKK
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] px-5 py-3.5 text-[12px] text-[var(--muted)]">
                  <span>{t('Alle priser er ekskl. moms i eksempelvisningen. Op til 40 ydelser i live-appen.', 'All rates shown excl. VAT in preview. Up to 40 services in the live app.')}</span>
                  <Link href={chatHref} className="font-medium text-[var(--accent-primary)] hover:underline">
                    {t('Opdatér priser via AI Assistent', 'Update rates via AI Assistant')}
                  </Link>
                </div>
              </Card>
            ) : (
              <div className="space-y-5">
                <Card>
                  <CardHeader
                    title={t('Receptionistens profil', 'Receptionist profile')}
                    hint={t('Skriv i AI Assistent-chatten, hvis du ønsker ændringer i hilsen eller svarmønster.', 'Message AI Assistant anytime if you want changes to your greeting or call script.')}
                    action={<Badge tone="accent">{t('Aktiv profil', 'Active profile')}</Badge>}
                  />
                  <div className="space-y-4 p-5">
                    <div>
                      <h3 className="mb-1.5 text-[12.5px] font-medium text-[var(--text)]">{t('Hilsen', 'Greeting')}</h3>
                      <p className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                        {t(
                          `Goddag, du taler med ${companyName}s reception. Hvad kan jeg hjælpe dig med i dag?`,
                          `Hello, you are through to ${companyName}. How can I help you today?`,
                        )}
                      </p>
                    </div>
                    <div>
                      <h3 className="mb-1.5 text-[12.5px] font-medium text-[var(--text)]">{t('Adfærd & sikkerhedsregler', 'Behavior & guardrails')}</h3>
                      <p className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                        {t(
                          'Tal roligt og kortfattet. Stop straks og lyt, hvis kunden afbryder. Indsaml navn, telefonnummer, postnummer og opgavebeskrivelse. Giv aldrig bindende tilbud eller faste tider uden ejerens godkendelse.',
                          'Speak calmly and concisely. Stop immediately and listen if the caller interrupts. Capture name, phone number, postcode, and job description. Never promise binding quotes or fixed time slots without owner approval.',
                        )}
                      </p>
                    </div>
                  </div>
                </Card>

                <Card>
                  <CardHeader
                    title={t('Tilbudspræferencer & målepunkter', 'Quote preferences & measurement rules')}
                    hint={t('Når du dikterer efter en besigtigelse, husker assistenten disse faste punkter for hver opgavetype.', 'When you dictate after a site visit, the assistant checks these items for each job type.')}
                  />
                  <ul className="divide-y divide-[var(--line)]">
                    {quotePreferences.map((pref) => (
                      <li key={pref.project} className="px-5 py-4">
                        <p className="text-[13.5px] font-medium text-[var(--text)]">{pref.project}</p>
                        <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">{pref.questions}</p>
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="settings-overview"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={springFor(reduceMotion, SPRING_SOFT)}
            className="space-y-6"
          >
            <PageHeader
              eyebrow={companyName}
              title={t('Indstillinger & din app', 'Settings & your app')}
              description={t(
                'Installer appen på din telefon, tilføj knappen til din hjemmeside, og klik på kortene nederst for fulde åbningstider, priser og vidensbase.',
                'Install the app on your phone, add the button to your website, and click either card below for full opening hours, pricing, and knowledge base.',
              )}
              actions={
                <>
                  {isInstalled ? (
                    <Badge tone="accent">
                      <Check size={13} strokeWidth={1.75} aria-hidden />
                      {t('Installeret på enhed', 'Installed on device')}
                    </Badge>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleInstallOnPhone()}
                      className={`${buttonClass('primary')} !min-h-[44px]`}
                    >
                      <Smartphone size={15} strokeWidth={1.5} aria-hidden />
                      {t('Installer på din telefon', 'Install on your phone')}
                    </button>
                  )}
                  <Link href={chatHref} className={`${buttonClass('secondary')} !min-h-[44px]`}>
                    <MessageSquare size={15} strokeWidth={1.5} aria-hidden />
                    {t('Ret via AI Assistent', 'Edit via AI Assistant')}
                  </Link>
                </>
              }
            />

            {/* Top priority section: App Download / Install + Website Button */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div ref={installCardRef} className="flex">
                <Card className="flex w-full flex-col">
                <CardHeader
                  title={t('Hent appen på telefon og computer', 'Install app on phone & desktop')}
                  hint={t(
                    'Kør din egen hvidmærkede virksomhedsapp direkte fra hjemmeskærmen — uden App Store-ventetid.',
                    'Run your own white-label business app directly from your home screen — no App Store delay.',
                  )}
                  action={<Badge tone="accent">{t('Klar', 'Ready')}</Badge>}
                />
                <div className="flex flex-1 flex-col justify-between gap-4 p-5">
                  <div className="space-y-3">
                    <PwaInstallPrompt appName={companyName} isDanish={isDanish} />
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => setShowInstallGuide((prev) => !prev)}
                        className={`${buttonClass('primary', 'sm')} !min-h-[44px]`}
                        aria-expanded={showInstallGuide}
                      >
                        <Download size={15} strokeWidth={1.5} aria-hidden />
                        {t('Sådan installerer du appen', 'How to install the app')}
                      </button>
                      <Link href={loginHref} className={`${buttonClass('secondary', 'sm')} !min-h-[44px]`}>
                        <Smartphone size={15} strokeWidth={1.5} aria-hidden />
                        {t('Åbn standalone app-link', 'Open standalone app link')}
                      </Link>
                    </div>

                    {showInstallGuide ? (
                      <div className="space-y-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                        <p>
                          <strong className="font-medium text-[var(--text)]">iPhone (Safari):</strong>{' '}
                          {t('Tryk på Del-ikonet og vælg "Føj til hjemmeskærm".', 'Tap the Share icon and choose "Add to Home Screen".')}
                        </p>
                        <p>
                          <strong className="font-medium text-[var(--text)]">Android (Chrome):</strong>{' '}
                          {t('Tryk på menuen (⋮) og vælg "Installer app".', 'Tap the menu (⋮) and choose "Install app".')}
                        </p>
                        <p>
                          <strong className="font-medium text-[var(--text)]">Desktop (Chrome / Edge):</strong>{' '}
                          {t('Klik på installer-ikonet i højre side af adresselinjen.', 'Click the install icon on the right side of the address bar.')}
                        </p>
                      </div>
                    ) : null}
                  </div>

                  <p className="border-t border-[var(--line)] pt-3 text-[12px] text-[var(--muted)]">
                    {t(
                      'Appen åbner direkte i dit arbejdsrum med I dag, Kunder & Pipeline og AI Assistent.',
                      'Opens straight into your workspace with Today, Leads & Pipeline, and AI Assistant.',
                    )}
                  </p>
                </div>
              </Card>
              </div>

              <Card className="flex flex-col">
                <CardHeader
                  title={t('Knap til din hjemmeside', 'Website button & direct link')}
                  hint={t(
                    'Giv besøgende på din hjemmeside én rolig knap til at ringe eller skrive til din AI-receptionist.',
                    'Give visitors on your website one calm button to call or message your AI receptionist.',
                  )}
                  action={<Badge tone="neutral">{t('Hjemmeside', 'Website')}</Badge>}
                />
                <div className="flex flex-1 flex-col justify-between gap-4 p-5">
                  <div className="space-y-3">
                    <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4">
                      <p className="mb-2.5 text-[11.5px] text-[var(--muted)]">
                        {t('Forhåndsvisning på din hjemmeside', 'Preview on your website')}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <Link href={chatHref} className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 text-[13px] font-medium text-[var(--accent-primary)]">
                          <Phone size={15} strokeWidth={1.6} aria-hidden />
                          {t(`Tal med ${companyName}`, `Talk to ${companyName}`)}
                        </Link>
                        <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                          <Globe size={14} strokeWidth={1.5} aria-hidden />
                          {t('Virker på alle hjemmesider', 'Works on any website')}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => void copyText(publicUrl, setCopiedLink)}
                        className={`${buttonClass('secondary', 'sm')} !min-h-[44px]`}
                      >
                        {copiedLink ? <Check size={15} strokeWidth={1.5} aria-hidden /> : <Copy size={15} strokeWidth={1.5} aria-hidden />}
                        {copiedLink ? t('Link kopieret', 'Link copied') : t('Kopiér direkte link', 'Copy direct link')}
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyText(buttonSnippet, setCopiedSnippet)}
                        className={`${buttonClass('secondary', 'sm')} !min-h-[44px]`}
                      >
                        {copiedSnippet ? <Check size={15} strokeWidth={1.5} aria-hidden /> : <Code2 size={15} strokeWidth={1.5} aria-hidden />}
                        {copiedSnippet ? t('Knapkode kopieret', 'Button code copied') : t('Kopiér knapkode (HTML)', 'Copy button HTML')}
                      </button>
                      {manualCopy !== null && <textarea
                        readOnly
                        value={manualCopy}
                        onFocus={(event) => event.currentTarget.select()}
                        aria-label={t('Kopiér teksten manuelt', 'Copy the text manually')}
                        className="w-full rounded-lg border border-[var(--line)] bg-[var(--panel)] p-2 text-sm"
                      />}
                    </div>
                  </div>

                  <p className="border-t border-[var(--line)] pt-3 text-[12px] text-[var(--muted)]">
                    {t(
                      'Sæt knappen ind på din kontakt- eller forside — eller del linket direkte i tilbud og mails.',
                      'Drop the button onto your contact or home page — or share the link directly in quotes and emails.',
                    )}
                  </p>
                </div>
              </Card>
            </div>

            {/* Notice: control via AI chat or manually */}
            <div className="notice notice-info">
              <ShieldCheck size={17} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
              <p className="text-[12.5px] leading-relaxed">
                {t(
                  'Du behøver ikke udfylde lange skemaer. Sig eller skriv bare til din AI Assistent, hvis du vil ændre åbningstider, priser eller hvilke opgaver du tager ind — eller klik på kortene herunder for at se og rette detaljerne selv.',
                  'You do not need to maintain long forms. Just speak or write to your AI Assistant to change opening hours, prices, or jobs — or click either card below to inspect and adjust the full details yourself.',
                )}
              </p>
            </div>

            {/* Progressive disclosure: 2 clickable deep-dive cards */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <Card
                className="flex cursor-pointer flex-col transition-colors hover:border-[var(--border-control)]"
                onClick={() => openSection('hours')}
              >
                <CardHeader
                  title={t('Åbningstider & opkaldsregler', 'Opening hours & call routing')}
                  hint={t('Eksempel på hvordan opkald håndteres i og uden for arbejdstid.', 'Example of how calls are handled during and after working hours.')}
                  action={<Clock size={15} strokeWidth={1.5} className="text-[var(--muted)]" aria-hidden />}
                />
                <ul className="flex-1 divide-y divide-[var(--line)]">
                  {hoursSummary.map((row) => (
                    <li key={row.day} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-[13px]">
                      <div>
                        <p className="font-medium text-[var(--text)]">{row.day}</p>
                        <p className="text-[12px] text-[var(--muted)]">{row.mode}</p>
                      </div>
                      <span className="font-mono text-[12px] tabular-nums text-[var(--text-secondary)]">
                        {row.hours}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="border-t border-[var(--line)] px-5 py-3">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openSection('hours');
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1.5 text-[12.5px] font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    {t('Åbn fuld 7-dages plan, opkaldsregler & overdragelse', 'Open full 7-day hours, routing & handoff')}
                    <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
                  </button>
                </div>
              </Card>

              <Card
                className="flex cursor-pointer flex-col transition-colors hover:border-[var(--border-control)]"
                onClick={() => openSection('knowledge')}
              >
                <CardHeader
                  title={t('Det receptionisten allerede ved', 'What your receptionist already knows')}
                  hint={t('Hentet fra din offentlige hjemmeside som udgangspunkt.', 'Pulled from your public website as a starting point.')}
                  action={<Badge tone="neutral">{websiteFacts.length || 3}</Badge>}
                />
                <div className="flex flex-1 flex-col justify-between gap-4 p-5">
                  {websiteFacts.length > 0 ? (
                    <ul className="space-y-2 text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {websiteFacts.slice(0, 4).map((fact, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]" aria-hidden />
                          <span className="break-words">{fact}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                      {t(
                        'Receptionisten bygger på den gennemgåede viden om firmanavn, ydelser og kontaktoplysninger fra din hjemmeside. Klik her for at se vidensbase, prisliste og AI-profil.',
                        'The receptionist relies on reviewed knowledge about your company name, services, and contact details from your website. Click here to inspect the full knowledge base, price list, and AI profile.',
                      )}
                    </p>
                  )}
                  <div className="border-t border-[var(--line)] pt-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openSection('knowledge');
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 text-[12.5px] font-medium text-[var(--accent-primary)] hover:underline"
                    >
                      {t('Åbn vidensbase, prisliste & AI-profil', 'Open knowledge base, price list & AI profile')}
                      <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
                    </button>
                  </div>
                </div>
              </Card>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
