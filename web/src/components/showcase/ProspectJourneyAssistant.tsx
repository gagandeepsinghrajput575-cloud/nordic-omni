'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Check, ChevronDown, Copy, Mic, PhoneCall, PlayCircle, Send, Volume2 } from 'lucide-react';
import { TesterLeadHistory } from './TesterLeadHistory';
import { ReceptionistMessageTest } from './ReceptionistMessageTest';
import { CallPanel, type CallPanelStage } from '@/components/call/CallPanel';
import { ProspectEstimateCard, type EstimateMode } from '@/components/showcase/ProspectEstimateCard';
import { Badge } from '@/components/ui/core';
import { buttonClass, Textarea } from '@/components/ui/form';
import { SPRING, SPRING_SOFT, springFor } from '@/lib/motion/springs';
import { getSpeechRecognition, type SpeechRecognitionLike } from '@/lib/speech';
import {
  type ObservedTestCallSummary,
  type ProspectSessionState,
  type ProspectTurn,
} from '@/lib/showcase/prospect-offer';
import { prospectSetupQuestions } from '@/lib/showcase/prospect-setup';

interface ProspectJourneyAssistantProps {
  initialPanel?: 'prospect-call' | 'prospect-chat';
  slug: string;
  companyName: string;
  language: 'da' | 'en';
  websiteFacts: string[];
  initialToken?: string | null;
}

const SETUP_SLOT_KEYS = ['jobs', 'area', 'preVisit'] as const;
type SetupSlotKey = (typeof SETUP_SLOT_KEYS)[number];

const QUICK_SETUP_CHIPS: ReadonlyArray<readonly [readonly string[], readonly string[]]> = [
  [
    ['Tag, renovering og større opgaver — ingen småreparationer', 'Badeværelse, køkken og tilbygning', 'Alle opgaver for eksisterende kunder, kun større for nye'],
    ['Roofing, renovations and larger jobs — no small repairs', 'Bathrooms, kitchens and extensions', 'All jobs for existing clients, larger jobs only for new ones'],
  ],
  [
    ['Inden for 30 km af vores base', 'Hele regionen ved større opgaver', 'Kun bestemte postnumre tæt på os'],
    ['Within 30 km of our base', 'Wider region for larger projects', 'Specific nearby postcodes only'],
  ],
  [
    ['Postnummer, opgavetype og ca. tidsplan', 'Postnummer, billeder og om det haster', 'Opgavetype, adresse og om de ejer boligen'],
    ['Postcode, job type and rough timeline', 'Postcode, photos and urgency', 'Job type, address and homeowner confirmation'],
  ],
];

const CHAT_STARTER_PROMPTS: readonly [readonly string[], readonly string[]] = [
  [
    'Kan jeg beholde mit nuværende telefonnummer?',
    'Hvad kan appen — og hvad kan den ikke endnu?',
    'Hvad koster det, og kan det betale sig for mig?',
  ],
  [
    'Can I keep my current phone number?',
    'What can the app do — and what are its limits?',
    'What does it cost, and would it save me time?',
  ],
];

function hasObservedResult(summary: ObservedTestCallSummary | null): boolean {
  if (!summary || summary.status === 'unavailable') return false;
  const hasFacts = summary.observedFacts.length > 0;
  const hasAnswered = Boolean(summary.items?.some((item) => item.state === 'answered'));
  return hasFacts || hasAnswered;
}

export function ProspectJourneyAssistant({
  slug,
  companyName,
  language,
  websiteFacts,
  initialToken = null,
  initialPanel = 'prospect-call',
}: ProspectJourneyAssistantProps) {
  const isDanish = language === 'da';
  const reduceMotion = Boolean(useReducedMotion());
  const t = useCallback((da: string, en: string) => (isDanish ? da : en), [isDanish]);
  const storageKey = `prospect-journey:${slug}`;

  const [testGeneration, setTestGeneration] = useState(0);
  const [token, setToken] = useState<string | null>(initialToken?.trim() || null);
  const [sessionNotice, setSessionNotice] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  const [activePanel, setActivePanel] = useState<'prospect-call' | 'prospect-chat'>(initialPanel);
  const [callStage, setCallStage] = useState<CallPanelStage>('idle');
  const [tailoredCallStage, setTailoredCallStage] = useState<CallPanelStage>('idle');

  const [answers, setAnswers] = useState<string[]>([]);
  const [setupInput, setSetupInput] = useState('');
  const [setupDeclined, setSetupDeclined] = useState(false);
  const [skippedKeys, setSkippedKeys] = useState<SetupSlotKey[]>([]);

  const [testCallSummary, setTestCallSummary] = useState<ObservedTestCallSummary | null>(null);
  const [checkingSummary, setCheckingSummary] = useState(false);

  const [turns, setTurns] = useState<ProspectTurn[]>([]);
  const [draft, setDraft] = useState<string[]>([]);
  const [options, setOptions] = useState<string[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState('');

  const [inlineEstimateMode, setInlineEstimateMode] = useState<EstimateMode | null>(null);
  const [inlineEstimatePrefill, setInlineEstimatePrefill] = useState<{ count: number | null; minutes: number | null }>({
    count: null,
    minutes: null,
  });
  const [showInlineTailoredTest, setShowInlineTailoredTest] = useState(false);
  const [showHandoffForm, setShowHandoffForm] = useState(false);
  const [handoffChannel, setHandoffChannel] = useState<'call' | 'email'>('call');
  const [handoffContact, setHandoffContact] = useState('');
  const [handoffName, setHandoffName] = useState('');
  const [handoffNote, setHandoffNote] = useState('');
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffSent, setHandoffSent] = useState(false);
  const [handoffError, setHandoffError] = useState('');

  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listeningTarget, setListeningTarget] = useState<'setup' | 'chat' | null>(null);
  const micRef = useRef<SpeechRecognitionLike | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const prevTurnsCountRef = useRef(0);

  const setupComplete = answers.length === prospectSetupQuestions.length;
  const activeQuestion = prospectSetupQuestions[answers.length];
  const activeChips = QUICK_SETUP_CHIPS[answers.length]?.[isDanish ? 0 : 1] ?? [];
  const nextSetupKey = SETUP_SLOT_KEYS[answers.length] ?? null;
  const showObservedCard = hasObservedResult(testCallSummary);
  const showSaveLink = Boolean(token) && (turns.length > 0 || answers.length > 0 || callStage === 'ended');

  const hydrateFromSession = useCallback((session: ProspectSessionState) => {
    if (session.setupAnswers.length > 0) setAnswers(session.setupAnswers);
    if (session.draftRules.length > 0) setDraft(session.draftRules);
    if (session.turns.length > 0) setTurns(session.turns);
    if (session.testCallSummary) setTestCallSummary(session.testCallSummary);
    if (session.lastAction === 'setup_declined') setSetupDeclined(true);
    if (session.setupAnswers.length === prospectSetupQuestions.length) {
      setShowInlineTailoredTest(true);
    }
    if (session.turns.length > 0) {
      setActivePanel('prospect-chat');
    }
  }, []);

  useEffect(() => {
    setVoiceSupported(Boolean(getSpeechRecognition()));
    return () => micRef.current?.abort();
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      let activeToken = initialToken?.trim() || null;
      if (!activeToken) {
        try {
          const cached = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
          if (cached && typeof cached.token === 'string') activeToken = cached.token;
          if (cached && Array.isArray(cached.answers) && cached.answers.length > 0) {
            setAnswers(cached.answers.slice(0, prospectSetupQuestions.length));
          }
          if (cached && cached.setupDeclined === true) {
            setSetupDeclined(true);
          }
        } catch {
          // Optional fallback storage.
        }
      }

      if (activeToken) {
        const res = await fetch(`/api/showcases/prospect-session?slug=${encodeURIComponent(slug)}`, {
          headers: { 'x-prospect-token': activeToken },
          cache: 'no-store',
        }).catch(() => null);
        if (cancelled) return;
        if (res?.ok) {
          const data = (await res.json()) as { session: ProspectSessionState };
          setToken(activeToken);
          hydrateFromSession(data.session);
          return;
        }
        if (res?.status === 410) {
          setSessionNotice(
            t(
              'Dit tidligere demoloop er udløbet. Vi starter en ny privat session til dig.',
              'Your previous demo link expired. Starting a fresh private session for you.',
            ),
          );
        }
      }

      const created = await fetch('/api/showcases/prospect-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, language }),
      }).catch(() => null);
      if (cancelled || !created?.ok) return;
      const payload = (await created.json()) as { token: string; session: ProspectSessionState };
      setToken(payload.token);
      hydrateFromSession(payload.session);
      try {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({ token: payload.token, answers: payload.session.setupAnswers, setupDeclined: false }),
        );
      } catch {
        // Ignore storage restrictions.
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [hydrateFromSession, initialToken, language, slug, storageKey, t]);

  useEffect(() => {
    const reveal = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      if (id === 'prospect-call') setActivePanel('prospect-call');
      if (id === 'prospect-chat' || id === 'prospect-setup') setActivePanel('prospect-chat');
    };
    window.addEventListener('nordic:prospect-stage', reveal);
    return () => window.removeEventListener('nordic:prospect-stage', reveal);
  }, []);

  useEffect(() => {
    if (activePanel === 'prospect-chat' && turns.length > prevTurnsCountRef.current) {
      chatEndRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
    }
    prevTurnsCountRef.current = turns.length;
  }, [activePanel, turns.length, reduceMotion]);

  function persistLocalCache(nextAnswers: string[], nextDeclined: boolean) {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ token, answers: nextAnswers, setupDeclined: nextDeclined }));
    } catch {
      // Optional storage.
    }
  }

  function toggleDictation(target: 'setup' | 'chat') {
    if (micRef.current) {
      micRef.current.stop();
      return;
    }
    const Recognition = getSpeechRecognition();
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = isDanish ? 'da-DK' : 'en-GB';
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[event.resultIndex]?.[0]?.transcript?.trim();
      if (!transcript) return;
      if (target === 'setup') {
        setSetupInput((prev) => [prev.trim(), transcript].filter(Boolean).join(' ').slice(0, 400));
      } else {
        setChatInput((prev) => [prev.trim(), transcript].filter(Boolean).join(' ').slice(0, 1600));
      }
    };
    const finish = () => {
      micRef.current = null;
      setListeningTarget(null);
    };
    recognition.onend = finish;
    recognition.onerror = () => {
      finish();
      setChatError(
        t(
          'Kunne ikke bruge mikrofonen. Du kan skrive eller trykke på et forslag.',
          'Could not use the microphone. You can type or tap an option instead.',
        ),
      );
    };
    try {
      micRef.current = recognition;
      recognition.start();
      setListeningTarget(target);
    } catch {
      finish();
    }
  }

  async function saveSetupAnswers(nextAnswers: string[]) {
    setAnswers(nextAnswers);
    if (nextAnswers.length === prospectSetupQuestions.length) {
      setShowInlineTailoredTest(true);
    }
    persistLocalCache(nextAnswers, setupDeclined);
    if (!token) return;
    await fetch('/api/showcases/prospect-session', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-prospect-token': token,
      },
      body: JSON.stringify({
        slug,
        setupAnswers: nextAnswers,
        lastAction: nextAnswers.length === prospectSetupQuestions.length ? 'setup_completed' : 'setup_in_progress',
      }),
    }).catch(() => null);
  }

  function submitSetupStep(rawValue: string) {
    const cleaned = rawValue.trim();
    if (!cleaned || !activeQuestion) return;
    const nextAnswers = [...answers, cleaned.slice(0, 400)];
    setSetupInput('');
    setSetupDeclined(false);
    void saveSetupAnswers(nextAnswers);
  }

  const refreshTestSummary = useCallback(
    async (mode: 'quick_audio_check' | 'custom_setup') => {
      if (!token) return;
      if (mode === 'quick_audio_check') {
        void fetch('/api/showcases/prospect-session', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-prospect-token': token,
          },
          body: JSON.stringify({
            slug,
            lastAction: 'quick_audio_check_completed',
          }),
        }).catch(() => null);
      }
      setCheckingSummary(true);
      for (let attempt = 0; attempt < 4; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, attempt === 0 ? 900 : 1200));
        const res = await fetch(`/api/showcases/prospect-session?slug=${encodeURIComponent(slug)}`, {
          headers: { 'x-prospect-token': token },
          cache: 'no-store',
        }).catch(() => null);
        if (res?.ok) {
          const data = (await res.json()) as { session: ProspectSessionState };
          if (data.session.testCallSummary) {
            setTestCallSummary(data.session.testCallSummary);
            setCheckingSummary(false);
            return;
          }
        }
      }
      setCheckingSummary(false);
    },
    [slug, token],
  );

  async function sendChatMessage(
    rawValue: string,
    overrides?: { declineSetup?: boolean; skipKey?: SetupSlotKey | null },
  ) {
    const message = rawValue.trim();
    if (!message || chatBusy || listeningTarget !== null) return;
    const nextDeclined = overrides?.declineSetup ? true : setupDeclined;
    const nextSkipped = overrides?.skipKey
      ? Array.from(new Set([...skippedKeys, overrides.skipKey]))
      : skippedKeys;
    if (overrides?.declineSetup) {
      setSetupDeclined(true);
      setOptions([]);
      persistLocalCache(answers, true);
    }
    if (overrides?.skipKey) {
      setSkippedKeys(nextSkipped);
    }

    const nextTurns: ProspectTurn[] = [...turns, { role: 'owner', text: message }];
    setTurns(nextTurns);
    setChatInput('');
    setChatError('');
    setChatBusy(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['x-prospect-token'] = token;
      const response = await fetch('/api/showcases/owner-assistant', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          slug,
          language,
          turns: nextTurns.slice(-15),
          draft,
          setupAnswers: answers,
          setupDeclined: nextDeclined,
          skippedSetupKeys: nextSkipped,
        }),
      });
      if (!response.ok) throw new Error('Chat request failed');
      const result: {
        reply: string;
        draft: string[];
        options: string[];
        setupAnswers?: string[];
        setupDeclined?: boolean;
        showEstimateCard?: EstimateMode | null;
        estimatePrefill?: { count: number | null; minutes: number | null };
        offerTailoredTest?: boolean;
        offerHandoff?: boolean;
      } = await response.json();

      setTurns([...nextTurns, { role: 'assistant', text: result.reply }]);
      if (result.draft.length > 0) setDraft(result.draft);
      setOptions(result.setupDeclined ? [] : result.options);

      const resolvedDeclined = Boolean(result.setupDeclined);
      setSetupDeclined(resolvedDeclined);

      let syncedAnswers = answers;
      if (Array.isArray(result.setupAnswers) && result.setupAnswers.length > 0) {
        syncedAnswers = result.setupAnswers.slice(0, prospectSetupQuestions.length);
        setAnswers(syncedAnswers);
      }
      persistLocalCache(syncedAnswers, resolvedDeclined);

      if (result.showEstimateCard) {
        setInlineEstimateMode(result.showEstimateCard);
        if (result.estimatePrefill) {
          setInlineEstimatePrefill(result.estimatePrefill);
        }
      }
      if (result.offerTailoredTest || syncedAnswers.length === prospectSetupQuestions.length) {
        setShowInlineTailoredTest(true);
      }
      if (result.offerHandoff) {
        setShowHandoffForm(true);
      }
    } catch {
      setTurns(turns);
      setChatInput(message);
      setChatError(
        t('Assistenten kunne ikke svare lige nu. Prøv igen.', 'The assistant could not reply right now. Try again.'),
      );
    } finally {
      setChatBusy(false);
    }
  }

  async function submitHandoffRequest(event: React.FormEvent) {
    event.preventDefault();
    const cleaned = handoffContact.trim();
    if (cleaned.length < 4 || handoffBusy) return;
    setHandoffBusy(true);
    setHandoffError('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['x-prospect-token'] = token;
      const res = await fetch('/api/showcases/pricing-review', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          workspaceSlug: slug,
          requestType: 'callback',
          prospectName: handoffName.trim() || null,
          preferredChannel: handoffChannel,
          contactValue: cleaned,
          notes: handoffNote.trim() || null,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Could not send request.');
      }
      setHandoffSent(true);
    } catch (err) {
      setHandoffError(
        err instanceof Error
          ? err.message
          : t('Kunne ikke sende forespørgslen lige nu. Prøv igen.', 'Could not send your request right now. Try again.'),
      );
    } finally {
      setHandoffBusy(false);
    }
  }

  function copyResumeLink() {
    if (!token || typeof window === 'undefined') return;
    const url = `${window.location.origin}/showcase/${encodeURIComponent(slug)}?view=assistant&p=${encodeURIComponent(token)}`;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    });
  }

  const starterPrompts = CHAT_STARTER_PROMPTS[isDanish ? 0 : 1];

  const renderObservedSummary = (summary: ObservedTestCallSummary) => {
    const isCustomProof = summary.mode === 'custom_setup';
    return (
      <motion.section
        initial={reduceMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={springFor(reduceMotion, SPRING_SOFT)}
        aria-label={t('Observeret resultat fra opkaldet', 'Observed call result')}
        className="space-y-3 rounded-xl bg-[var(--surface-raised)] p-4 text-[13px]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium text-[var(--text)]">
            {isCustomProof
              ? t('Observeret resultat (dine egne regler)', 'Observed result (your custom rules)')
              : t('Hurtigt stemmetjek (kun hjemmesidedata)', 'Quick voice check (website data only)')}
          </h3>
          <Badge tone={summary.status === 'observed' ? 'success' : 'warning'}>
            {summary.status === 'observed'
              ? t('Observeret', 'Observed')
              : t('Delvis observeret', 'Partially observed')}
          </Badge>
        </div>

        {!isCustomProof ? (
          <p className="text-[12px] text-[var(--text-secondary)]">
            {t(
              'Dette tjek viser kun stemmen ud fra offentlige hjemmesidedata — ikke dine egne screeningsregler endnu.',
              'This check only tests the voice on public website info — not your custom screening rules yet.',
            )}
          </p>
        ) : null}

        {summary.items && summary.items.length > 0 ? (
          <ul className="space-y-2 text-[12px]">
            {summary.items.map((item) => (
              <li
                key={item.key}
                className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2 first:border-t-0 first:pt-0"
              >
                <span className="font-medium text-[var(--text)]">
                  {item.label}
                  {item.evidence ? `: ${item.evidence}` : ''}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                  {item.state === 'answered'
                    ? t('Besvaret', 'Answered')
                    : item.state === 'asked_unanswered'
                      ? t('Spurgt, ikke besvaret', 'Asked, unanswered')
                      : t('Ikke spurgt', 'Missed')}
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {summary.observedFacts.length > 0 ? (
          <ul className="list-disc space-y-1 pl-5 text-[12px] text-[var(--text-secondary)]">
            {summary.observedFacts.map((fact, idx) => (
              <li key={idx} className="break-words">
                {fact}
              </li>
            ))}
          </ul>
        ) : null}
      </motion.section>
    );
  };

  return (
    <div className="min-w-0 space-y-6">
      {sessionNotice ? (
        <p role="status" className="text-[13px] text-[var(--text-secondary)]">
          {sessionNotice}
        </p>
      ) : null}

      <header className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 basis-56 space-y-2">
            <h1 className="text-[24px] font-medium tracking-[-0.025em] text-[var(--text)] sm:text-[28px]">
              {activePanel === 'prospect-call'
                ? t('Hør din receptionist', 'Hear your receptionist')
                : t('Din assistent', 'Your assistant')}
            </h1>
            <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
              {activePanel === 'prospect-call'
                ? t(
                    'Hør hvordan din AI-receptionist tager telefonen for dig — og tilpas den bagefter i chatten.',
                    'Hear how your AI receptionist answers calls for you — then tailor it in chat.',
                  )
                : t(
                    'Styr din receptionist, byg tilbudsudkast efter besigtigelse og få svar om din drift — blot ved at tale eller skrive.',
                    'Configure your receptionist, draft quotes after site visits, and ask about your jobs — just by talking or typing.',
                  )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('nordic:open-owner-story'))}
              className={`${buttonClass('ghost', 'sm')} !min-h-[44px]`}
            >
              <PlayCircle size={16} strokeWidth={1.5} aria-hidden />
              {t('Sådan bruger du appen', 'How to use the app')}
            </button>
            {showSaveLink ? (
              <button type="button" onClick={copyResumeLink} className={`${buttonClass('ghost', 'sm')} !min-h-[44px]`}>
                {copiedLink ? <Check size={16} strokeWidth={1.5} aria-hidden /> : <Copy size={16} strokeWidth={1.5} aria-hidden />}
                {copiedLink ? t('Link kopieret', 'Link copied') : t('Gem link', 'Save demo link')}
              </button>
            ) : null}
          </div>
        </div>

        <div
          role="tablist"
          aria-label={t('Trin i demoen', 'Demo steps')}
          className="grid w-full grid-cols-2 gap-1 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-1 sm:inline-grid sm:w-auto"
        >
          {([
            { id: 'prospect-call' as const, label: t('1. Test receptionist', '1. Test receptionist') },
            { id: 'prospect-chat' as const, label: t('2. Din assistent', '2. Your assistant') },
          ]).map((tab) => {
            const isActive = activePanel === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={tab.id}
                onClick={() => setActivePanel(tab.id)}
                className={`relative min-h-[44px] rounded-lg px-3.5 py-2 text-[13px] font-medium transition-colors ${
                  isActive ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {isActive ? (
                  <motion.span
                    layoutId="prospect-step-pill"
                    transition={springFor(reduceMotion, SPRING)}
                    aria-hidden
                    className="absolute inset-0 rounded-lg border border-[var(--line)] bg-[var(--panel)]"
                  />
                ) : null}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {token && <TesterLeadHistory key={token} slug={slug} token={token} isDanish={isDanish}
        onNewLead={() => {
          setTestGeneration((current) => current + 1);
          setCallStage('idle');
          setTailoredCallStage('idle');
          setTestCallSummary(null);
          setCheckingSummary(false);
        }} />}

      <AnimatePresence mode="wait" initial={false}>
        {activePanel === 'prospect-call' ? (
          <motion.section
            key="screen-call"
            id="prospect-call"
            data-guide="prospect-call"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={springFor(reduceMotion, SPRING_SOFT)}
            className="space-y-6 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4 sm:p-6"
          >
            <p className="text-[14px] leading-relaxed text-[var(--text-secondary)]">
              {setupComplete
                ? t(
                    'Test receptionisten med dine egne opgaver, dit område og dine screeningsregler. Afbryd den gerne midt i en sætning, som en rigtig kunde ville gøre.',
                    'Test the receptionist with your own jobs, service area, and screening rules. Feel free to interrupt naturally, just like a real caller.',
                  )
                : t(
                    'Du kan høre din danske receptionist med det samme, bygget ud fra din hjemmeside. Bagefter tager det cirka 5–10 minutter i assistenten at tilføje dine egne opgaver, dit område og dine regler.',
                    'You can hear your Danish receptionist right now, built from your public website. Afterwards, adding your own jobs, service area, and screening rules takes about 5–10 minutes with the assistant.',
                  )}
            </p>

            {/* Single calm voice instrument — no nested card boxes */}
            <div className="space-y-3 border-t border-[var(--line)] pt-5">
              <CallPanel
                key={testGeneration}
                tenantSlug={slug}
                contactName={
                  setupComplete
                    ? t('Tilpasset receptionist', 'Tailored receptionist')
                    : t('Hjemmeside-receptionist', 'Website receptionist')
                }
                isDanish={isDanish}
                startLabel={setupComplete ? t('Test dine regler', 'Test your rules') : t('Test stemmen', 'Test the voice')}
                retryLabel={t('Prøv igen', 'Try again')}
                compactEnded
                prospectAnswers={setupComplete ? answers : []}
                prospectMode={setupComplete ? 'custom_setup' : 'quick_audio_check'}
                prospectToken={token}
                onStageChange={setCallStage}
                onCallEnded={() => void refreshTestSummary(setupComplete ? 'custom_setup' : 'quick_audio_check')}
              />
              <p className="text-[12px] leading-relaxed text-[var(--muted)]">
                {setupComplete
                  ? t(
                      'Bruger din mikrofon i browseren · ingen lydoptagelse gemmes.',
                      'Uses your browser microphone · no audio recording is saved.',
                    )
                  : t(
                      'Kun hjemmesidedata i denne test — stil et almindeligt spørgsmål eller afbryd undervejs. Bruger mikrofonen i browseren, intet optages.',
                      'Website info only in this test — ask a general question or interrupt naturally. Uses your browser microphone; nothing is recorded.',
                    )}
              </p>
            </div>

            <ReceptionistMessageTest
              companyName={companyName}
              key={JSON.stringify([slug, language, setupComplete ? answers : [], testGeneration])}
              slug={slug}
              language={language}
              answers={setupComplete ? answers : []}
              token={token}
            />

            {checkingSummary ? (
              <p className="text-[12px] text-[var(--text-secondary)]" role="status">
                {t('Tjekker resultat fra opkaldet…', 'Checking observed result from the call…')}
              </p>
            ) : showObservedCard && testCallSummary ? (
              renderObservedSummary(testCallSummary)
            ) : null}

            {/* One obvious next action in the same place before, after, or if a call fails */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] pt-5">
              <p className="text-[13px] text-[var(--text-secondary)]">
                {callStage === 'ended'
                  ? t('Klar til spørgsmål eller tilpasning i assistenten?', 'Ready to ask questions or tailor it in the assistant?')
                  : callStage === 'error'
                    ? t('Opkaldet driller lige nu — du kan gå direkte videre til assistenten.', 'Call unavailable right now — continue directly to the assistant.')
                    : t('Vil du hellere starte med spørgsmål eller opsætning først?', 'Prefer to start with questions or setup first?')}
              </p>
              <button
                type="button"
                className={`${buttonClass(callStage === 'ended' || callStage === 'error' ? 'primary' : 'secondary')} !min-h-[44px]`}
                onClick={() => setActivePanel('prospect-chat')}
              >
                {t('Videre til assistenten', 'Continue to assistant')}
                <ArrowRight size={16} strokeWidth={1.5} aria-hidden />
              </button>
            </div>
          </motion.section>
        ) : (
          <motion.div
            key="screen-chat"
            id="prospect-chat"
            initial={reduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={springFor(reduceMotion, SPRING_SOFT)}
            className="space-y-6"
          >
            {/* Editorial single-scroll conversation directly on the ground */}
            <div role="log" aria-label={t('Samtale', 'Conversation')} className="space-y-5">
              <div className="border-l-2 border-[var(--accent-primary)] pl-4 text-[14px] leading-relaxed">
                <p className="font-medium text-[var(--text)]">
                  {t(
                    `Jeg hjælper dig med at vurdere, om løsningen passer til ${companyName}.`,
                    `I can help you work out whether this fits ${companyName}.`,
                  )}
                </p>
                <p className="mt-1 text-[var(--text-secondary)]">
                  {t(
                    'Jeg kan sætte receptionisten op til dine opgaver og dit område, forklare hvordan appen fungerer i praksis, og regne på hvilke dele der giver mening hos dig. Spørg om hvad som helst med det samme.',
                    'I can set up the receptionist for your jobs and area, explain how the app works in practice, and work out which parts make sense for you. Ask anything right away.',
                  )}
                </p>
              </div>

              {turns.map((turn, index) => (
                <motion.div
                  key={index}
                  initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={springFor(reduceMotion, SPRING_SOFT)}
                  className={
                    turn.role === 'owner'
                      ? 'ml-auto max-w-[86%] rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[14px] leading-relaxed text-[var(--text)]'
                      : 'max-w-[92%] border-l-2 border-[var(--line)] pl-4 text-[14px] leading-relaxed text-[var(--text)]'
                  }
                >
                  <span className="sr-only">
                    {turn.role === 'owner' ? t('Dig. ', 'You. ') : t('Assistent. ', 'Assistant. ')}
                  </span>
                  <p className="whitespace-pre-wrap break-words">{turn.text}</p>
                </motion.div>
              ))}

              {chatBusy ? (
                <p className="border-l-2 border-[var(--line)] pl-4 text-[13px] text-[var(--muted)]" role="status">
                  {t('Assistenten svarer…', 'The assistant is replying…')}
                </p>
              ) : null}
              <div ref={chatEndRef} />
            </div>

            {turns.length === 0 && options.length === 0 ? (
              <div role="group" aria-label={t('Hurtige spørgsmål', 'Quick starter questions')} className="flex flex-wrap gap-2">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className={`${buttonClass('secondary', 'sm')} !min-h-[44px] max-w-full whitespace-normal rounded-lg text-left`}
                    disabled={chatBusy || listeningTarget !== null}
                    onClick={() => void sendChatMessage(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            ) : null}

            {options.length > 0 ? (
              <div role="group" aria-label={t('Forslag til svar', 'Suggested replies')} className="flex flex-wrap gap-2">
                {options.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`${buttonClass('secondary')} !min-h-[44px] max-w-full whitespace-normal rounded-lg text-left`}
                    disabled={chatBusy || listeningTarget !== null || Boolean(chatInput.trim())}
                    onClick={() => void sendChatMessage(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            ) : null}

            {!setupComplete && !setupDeclined && turns.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2">
                {nextSetupKey ? (
                  <button
                    type="button"
                    className={`${buttonClass('ghost', 'sm')} !min-h-[44px]`}
                    disabled={chatBusy}
                    onClick={() =>
                      void sendChatMessage(
                        t('Spring dette spørgsmål over.', 'Skip this question.'),
                        { skipKey: nextSetupKey },
                      )
                    }
                  >
                    {t('Spring spørgsmål over', 'Skip question')}
                  </button>
                ) : null}
                <button
                  type="button"
                  className={`${buttonClass('ghost', 'sm')} !min-h-[44px]`}
                  disabled={chatBusy}
                  onClick={() =>
                    void sendChatMessage(
                      t('Ikke nu — lad os springe opsætningen over og bare tage mine spørgsmål.', 'Not now — skip setup and just answer my questions.'),
                      { declineSetup: true },
                    )
                  }
                >
                  {t('Spring opsætning over', 'Skip setup for now')}
                </button>
              </div>
            ) : null}

            {/* Inline tailored test once 3/3 rules are saved */}
            {showInlineTailoredTest && setupComplete ? (
              <section className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h2 className="text-[14px] font-medium text-[var(--text)]">
                      {t('Klar til tilpasset prøveopkald', 'Ready for your tailored test call')}
                    </h2>
                    <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                      {t(
                        'Dine regler er gemt. Test receptionisten her — når du lægger på, er du stadig i den samme samtale.',
                        'Your rules are saved. Test the receptionist here — after hang-up you stay in the same chat.',
                      )}
                    </p>
                  </div>
                  <span className="font-mono text-[12px] tabular-nums text-[var(--muted)]">
                    {answers.length}/{prospectSetupQuestions.length}
                  </span>
                </div>
                <div className="border-t border-[var(--line)] pt-4">
                  <CallPanel
                    key={testGeneration}
                    tenantSlug={slug}
                    contactName={t('Tilpasset receptionist', 'Tailored receptionist')}
                    isDanish={isDanish}
                    startLabel={t('Test med dine regler', 'Test with your rules')}
                    retryLabel={t('Prøv igen', 'Try again')}
                    compactEnded
                    prospectAnswers={answers}
                    prospectMode="custom_setup"
                    prospectToken={token}
                    onStageChange={setTailoredCallStage}
                    onCallEnded={() => void refreshTestSummary('custom_setup')}
                  />
                </div>
                <ReceptionistMessageTest
                  companyName={companyName}
                  key={JSON.stringify([slug, language, answers, testGeneration])}
                  slug={slug}
                  language={language}
                  answers={answers}
                  token={token}
                />
                {tailoredCallStage === 'ended' && checkingSummary ? (
                  <p className="text-[12px] text-[var(--text-secondary)]" role="status">
                    {t('Samler observeret resultat fra din tilpassede test…', 'Collecting observed result from your tailored test…')}
                  </p>
                ) : null}
                {showObservedCard && testCallSummary?.mode === 'custom_setup' ? (
                  renderObservedSummary(testCallSummary)
                ) : null}
              </section>
            ) : null}

            {/* Inline editable ROI card when surfaced by the conversation */}
            {inlineEstimateMode ? (
              <ProspectEstimateCard
                language={language}
                initialMode={inlineEstimateMode}
                prefillCount={inlineEstimatePrefill.count}
                prefillMinutes={inlineEstimatePrefill.minutes}
                compact
              />
            ) : null}

            {/* Inline human handoff form when requested */}
            {showHandoffForm ? (
              <section className="space-y-4 rounded-xl border border-[var(--line)] bg-[var(--panel)] p-5">
                <div>
                  <h2 className="text-[14px] font-medium text-[var(--text)]">
                    {t('Vil du tale med os om dit setup?', 'Want to speak with us about your setup?')}
                  </h2>
                  <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
                    {t(
                      'Læg dit nummer eller din e-mail, så vender vi tilbage med udgangspunkt i denne samtale.',
                      'Leave your phone or email and we will follow up using the context from this chat.',
                    )}
                  </p>
                </div>

                {handoffSent ? (
                  <p role="status" className="text-[13px] font-medium text-[var(--success)]">
                    {t(
                      'Tak — vi har modtaget din henvendelse og vender tilbage hurtigst muligt.',
                      'Thanks — we received your request and will get back to you shortly.',
                    )}
                  </p>
                ) : (
                  <form onSubmit={(event) => void submitHandoffRequest(event)} className="space-y-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setHandoffChannel('call')}
                        className={`${buttonClass(handoffChannel === 'call' ? 'primary' : 'secondary', 'sm')} !min-h-[44px]`}
                      >
                        <PhoneCall size={16} strokeWidth={1.5} aria-hidden />
                        {t('Ring til mig', 'Call me')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setHandoffChannel('email')}
                        className={`${buttonClass(handoffChannel === 'email' ? 'primary' : 'secondary', 'sm')} !min-h-[44px]`}
                      >
                        {t('Skriv en e-mail', 'Email me')}
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        className="input !min-h-[44px]"
                        value={handoffName}
                        onChange={(e) => setHandoffName(e.target.value)}
                        placeholder={t('Dit navn (valgfrit)', 'Your name (optional)')}
                        aria-label={t('Dit navn', 'Your name')}
                      />
                      <input
                        type={handoffChannel === 'email' ? 'email' : 'tel'}
                        required
                        className="input !min-h-[44px]"
                        value={handoffContact}
                        onChange={(e) => setHandoffContact(e.target.value)}
                        placeholder={
                          handoffChannel === 'email'
                            ? t('Din e-mail', 'Your email')
                            : t('Dit telefonnummer', 'Your phone number')
                        }
                        aria-label={
                          handoffChannel === 'email'
                            ? t('Din e-mail', 'Your email')
                            : t('Dit telefonnummer', 'Your phone number')
                        }
                      />
                    </div>
                    <input
                      type="text"
                      className="input !min-h-[44px]"
                      value={handoffNote}
                      onChange={(e) => setHandoffNote(e.target.value)}
                      placeholder={t('Hvad vil du gerne gennemgå? (valgfrit)', 'What would you like to cover? (optional)')}
                      aria-label={t('Note', 'Note')}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={handoffBusy || handoffContact.trim().length < 4}
                        className={`${buttonClass('primary')} !min-h-[44px]`}
                      >
                        {handoffBusy ? t('Sender…', 'Sending…') : t('Send forespørgsel', 'Send request')}
                      </button>
                      <button
                        type="button"
                        className={`${buttonClass('ghost', 'sm')} !min-h-[44px]`}
                        onClick={() => setShowHandoffForm(false)}
                      >
                        {t('Skjul', 'Hide')}
                      </button>
                    </div>
                    {handoffError ? (
                      <p role="alert" className="text-[12px] text-[var(--danger)]">
                        {handoffError}
                      </p>
                    ) : null}
                  </form>
                )}
              </section>
            ) : null}

            {/* Quiet composer dock */}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void sendChatMessage(chatInput);
              }}
              className="space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4"
            >
              <Textarea
                id="prospect-chat-input"
                aria-label={t('Din besked', 'Your message')}
                disabled={chatBusy}
                maxLength={1600}
                rows={2}
                value={chatInput}
                placeholder={t(
                  'Skriv eller indtal dit spørgsmål…',
                  'Type or dictate your question…',
                )}
                onChange={(event) => setChatInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void sendChatMessage(chatInput);
                  }
                }}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  {voiceSupported ? (
                    <button
                      type="button"
                      className={`${buttonClass('secondary')} !min-h-[44px]`}
                      disabled={chatBusy}
                      onClick={() => toggleDictation('chat')}
                      aria-pressed={listeningTarget === 'chat'}
                    >
                      <Mic size={16} strokeWidth={1.5} aria-hidden />
                      {listeningTarget === 'chat' ? t('Stop optagelse', 'Stop dictation') : t('Indtal besked', 'Dictate')}
                    </button>
                  ) : null}
                  <button
                    type="submit"
                    className={`${buttonClass('primary')} !min-h-[44px]`}
                    disabled={!chatInput.trim() || chatBusy || listeningTarget !== null}
                  >
                    <Send size={16} strokeWidth={1.5} aria-hidden />
                    {t('Send', 'Send')}
                  </button>
                </div>
                {!showHandoffForm ? (
                  <button
                    type="button"
                    className={`${buttonClass('ghost', 'sm')} !min-h-[44px]`}
                    onClick={() => setShowHandoffForm(true)}
                  >
                    <PhoneCall size={16} strokeWidth={1.5} aria-hidden />
                    {t('Tal med os', 'Speak with us')}
                  </button>
                ) : null}
              </div>
              {chatError ? (
                <p role="alert" className="text-[13px] text-[var(--danger)]">
                  {chatError}
                </p>
              ) : null}
            </form>

            {/* Secondary tools collapsed cleanly below the conversation */}
            <div className="space-y-3 border-t border-[var(--line)] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  className={`${buttonClass('ghost')} !min-h-[44px]`}
                  onClick={() => setActivePanel('prospect-call')}
                >
                  <Volume2 size={16} strokeWidth={1.5} aria-hidden />
                  {t('Tilbage til stemmetest', 'Back to voice test')}
                </button>
                {answers.length > 0 ? (
                  <span className="font-mono text-[12px] tabular-nums text-[var(--muted)]">
                    {answers.length}/{prospectSetupQuestions.length} {t('regler gemt', 'rules saved')}
                  </span>
                ) : null}
              </div>

              <details className="group rounded-xl border border-[var(--line)] bg-[var(--panel)]">
                <summary className="flex min-h-[44px] list-none cursor-pointer items-center justify-between gap-3 px-4 py-3 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text)] [&::-webkit-details-marker]:hidden">
                  <span>{t('Se eller ret dine regler manuelt', 'View or edit your rules manually')}</span>
                  <ChevronDown size={16} strokeWidth={1.5} className="shrink-0 text-[var(--muted)] transition-transform duration-200 group-open:rotate-180" aria-hidden />
                </summary>
                <div id="prospect-setup" data-guide="prospect-setup" className="space-y-4 border-t border-[var(--line)] p-4">
                  {websiteFacts.length > 0 ? (
                    <div className="space-y-1 text-[12px] text-[var(--text-secondary)]">
                      <p className="font-medium text-[var(--text)]">
                        {t('Fra din hjemmeside (udgangspunkt):', 'From your website (starting point):')}
                      </p>
                      <ul className="list-disc space-y-1 pl-5">
                        {websiteFacts.slice(0, 4).map((fact, idx) => (
                          <li key={idx} className="break-words">{fact}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {answers.length > 0 ? (
                    <div className="space-y-2">
                      {answers.map((answer, index) => (
                        <div key={index} className="rounded-lg bg-[var(--surface-raised)] p-3 text-[13px]">
                          <p className="text-[12px] text-[var(--muted)]">
                            {prospectSetupQuestions[index]?.[isDanish ? 0 : 1]}
                          </p>
                          <p className="mt-1 break-words text-[var(--text)]">{answer}</p>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {draft.length > 0 ? (
                    <div className="space-y-1 text-[12px] text-[var(--text-secondary)]">
                      <p className="font-medium text-[var(--text)]">{t('Udkast til regler fra chatten:', 'Draft rules from chat:')}</p>
                      <ul className="list-disc space-y-1 pl-5">
                        {draft.map((rule, idx) => (
                          <li key={idx} className="break-words">{rule}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {activeQuestion ? (
                    <form
                      className="space-y-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        submitSetupStep(setupInput);
                      }}
                    >
                      <label htmlFor="prospect-setup-answer" className="block text-[13px] font-medium text-[var(--text)]">
                        {t(
                          `Spørgsmål ${answers.length + 1} af ${prospectSetupQuestions.length}: `,
                          `Question ${answers.length + 1} of ${prospectSetupQuestions.length}: `,
                        )}
                        {activeQuestion[isDanish ? 0 : 1]}
                      </label>
                      <div className="flex flex-wrap gap-2" role="group" aria-label={t('Hurtige valg', 'Quick options')}>
                        {activeChips.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            className={`${buttonClass('secondary', 'sm')} !min-h-[44px] max-w-full whitespace-normal text-left`}
                            onClick={() => submitSetupStep(chip)}
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                      <Textarea
                        id="prospect-setup-answer"
                        maxLength={400}
                        rows={2}
                        value={setupInput}
                        placeholder={t('Eller skriv / indtal dit eget svar…', 'Or type / dictate your own answer…')}
                        onChange={(event) => setSetupInput(event.target.value)}
                      />
                      <div className="flex flex-wrap gap-2">
                        {voiceSupported ? (
                          <button
                            type="button"
                            className={`${buttonClass('secondary')} !min-h-[44px]`}
                            onClick={() => toggleDictation('setup')}
                            aria-pressed={listeningTarget === 'setup'}
                          >
                            <Mic size={16} strokeWidth={1.5} aria-hidden />
                            {listeningTarget === 'setup' ? t('Stop optagelse', 'Stop dictation') : t('Indtal svar', 'Dictate')}
                          </button>
                        ) : null}
                        <button
                          type="submit"
                          className={`${buttonClass('primary')} !min-h-[44px]`}
                          disabled={!setupInput.trim()}
                        >
                          {t('Gem svar', 'Save answer')}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      className={`${buttonClass('ghost', 'sm')} !min-h-[44px]`}
                      onClick={() => void saveSetupAnswers([])}
                    >
                      {t('Nulstil og ret svar', 'Reset & edit answers')}
                    </button>
                  )}
                </div>
              </details>

              <details className="group rounded-xl border border-[var(--line)] bg-[var(--panel)]">
                <summary className="flex min-h-[44px] list-none cursor-pointer items-center justify-between gap-3 px-4 py-3 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text)] [&::-webkit-details-marker]:hidden">
                  <span>{t('Regn på dine egne tal', 'Estimate your savings')}</span>
                  <ChevronDown size={16} strokeWidth={1.5} className="shrink-0 text-[var(--muted)] transition-transform duration-200 group-open:rotate-180" aria-hidden />
                </summary>
                <div className="border-t border-[var(--line)] p-4">
                  <ProspectEstimateCard language={language} compact />
                </div>
              </details>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
