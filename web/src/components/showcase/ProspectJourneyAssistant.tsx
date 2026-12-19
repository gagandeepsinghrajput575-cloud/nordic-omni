'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowRight, Check, ChevronDown, Copy, Mic, PhoneCall, PlayCircle, Send, Volume2 } from 'lucide-react';
import { TesterLeadHistory } from './TesterLeadHistory';
import { ReceptionistMessageTest } from './ReceptionistMessageTest';
import { CallPanel, type CallPanelStage } from '@/components/call/CallPanel';
import { DanishCostComparisonCards } from '@/components/showcase/DanishCostComparisonCards';
import { DownsellFeatureCards } from '@/components/showcase/DownsellFeatureCards';
import { ProspectEstimateCard, type EstimateMode } from '@/components/showcase/ProspectEstimateCard';
import { Badge } from '@/components/ui/core';
import { TypingDots } from '@/components/ui/TypingDots';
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
  serviceArea?: string;
  initialPanel?: 'prospect-call' | 'prospect-chat';
  slug: string;
  companyName: string;
  language: 'da' | 'en';
  websiteFacts: ReactNode;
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
  ['Vis mig spørgsmålene før et besøg', 'Hvordan laver jeg et tilbud?', 'Hvad koster det?'],
  ['Show me the screening questions', 'How do I draft a quote?', 'What does it cost?'],
];

export function isSetupComplete(answers: readonly string[]): boolean {
  return (
    answers.length === prospectSetupQuestions.length &&
    answers.every((answer) => answer.trim().length > 0)
  );
}

/** One boolean per setup slot: true only for an actually answered, non-empty slot. */
export function answeredSetupSlots(answers: readonly string[]): boolean[] {
  return prospectSetupQuestions.map((_, index) => Boolean(answers[index]?.trim()));
}

/** Answer rows for the manual panel, marking empty positional markers as skipped. */
export function setupAnswerRows(
  answers: readonly string[],
): Array<{ index: number; answer: string; skipped: boolean }> {
  return answers.map((answer, index) => ({ index, answer, skipped: answer.trim().length === 0 }));
}

export interface CachedProspectState {
  token: string | null;
  answers: string[];
  setupDeclined: boolean;
  skippedKeys: SetupSlotKey[];
}

/** Read the local session cache, including the skipped slots that must survive a reload. */
export function parseCachedProspectState(raw: string | null): CachedProspectState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      token: typeof parsed.token === 'string' ? parsed.token : null,
      answers: Array.isArray(parsed.answers)
        ? parsed.answers.filter((answer): answer is string => typeof answer === 'string')
        : [],
      setupDeclined: parsed.setupDeclined === true,
      skippedKeys: Array.isArray(parsed.skippedKeys)
        ? parsed.skippedKeys.filter(
            (key): key is SetupSlotKey =>
              typeof key === 'string' && (SETUP_SLOT_KEYS as readonly string[]).includes(key),
          )
        : [],
    };
  } catch {
    return null;
  }
}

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
  serviceArea,
  initialPanel = 'prospect-chat',
}: ProspectJourneyAssistantProps) {
  const isDanish = language === 'da';
  const reduceMotion = Boolean(useReducedMotion());
  const t = useCallback((da: string, en: string) => (isDanish ? da : en), [isDanish]);
  const storageKey = `prospect-journey:${slug}`;

  const [testGeneration, setTestGeneration] = useState(0);
  const [token, setToken] = useState<string | null>(initialToken?.trim() || null);
  const [sessionPending, setSessionPending] = useState(true);
  const [queuedQuestion, setQueuedQuestion] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const greeting = useRef<HTMLDivElement>(null);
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
  const [showDownsellCards, setShowDownsellCards] = useState(false);
  const [showCostComparisonCards, setShowCostComparisonCards] = useState(false);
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
  const sendLockRef = useRef(false);
  const setupSubmitLockRef = useRef(false);

  const nextSetupIndex = setupDeclined
    ? -1
    : prospectSetupQuestions.findIndex(
        (_question, index) => index >= answers.length && !skippedKeys.includes(SETUP_SLOT_KEYS[index]),
      );
  const setupComplete = isSetupComplete(answers);
  const answeredSlots = answeredSetupSlots(answers);
  const answeredSetupCount = answeredSlots.filter(Boolean).length;
  const setupInProgress = !setupComplete && !setupDeclined && answeredSetupCount > 0;
  const hasConversation = turns.length > 0;
  // Server options are deduped and capped again here so the loop row is always one row of max 3.
  const loopOptions = Array.from(new Set(options.filter((option) => option.trim().length > 0))).slice(0, 3);
  const activeQuestion = nextSetupIndex >= 0 ? prospectSetupQuestions[nextSetupIndex] : undefined;
  const activeChips = nextSetupIndex >= 0 ? QUICK_SETUP_CHIPS[nextSetupIndex]?.[isDanish ? 0 : 1] ?? [] : [];
  const nextSetupKey = nextSetupIndex >= 0 ? SETUP_SLOT_KEYS[nextSetupIndex] : null;
  const showObservedCard = hasObservedResult(testCallSummary);
  const fresh = !answers.length && !setupDeclined && !testCallSummary;
  const intro = t(`Hej! Jeg er din personlige AI-assistent hos ${companyName}.`,
    `Hi! I’m your personal AI assistant for ${companyName}.`);
  const openingQuestion = !fresh
    ? t('Hvad vil du gerne prøve nu?', 'What would you like to try next?')
    : serviceArea
      ? t(`Tager du opgaver i ${serviceArea}?`, `Do you take jobs in ${serviceArea}?`)
      : t('Ville du tage en opgave 30 km væk?', 'Would you take a job 30 km away?');
  const openingReplies = [
    t('Ja', 'Yes'),
    t('Kun større opgaver', 'Only for larger jobs'),
    t('Nej', 'No'),
  ];
  const showSaveLink = Boolean(token) && (turns.length > 0 || answers.length > 0 || callStage === 'ended');

  const hydrateFromSession = useCallback((session: ProspectSessionState) => {
    if (session.setupAnswers.length > 0) setAnswers(session.setupAnswers);
    if (session.draftRules.length > 0) setDraft(session.draftRules);
    if (session.turns.length > 0) setTurns(session.turns);
    if (session.testCallSummary) setTestCallSummary(session.testCallSummary);
    if (session.lastAction === 'setup_declined') setSetupDeclined(true);
    if (isSetupComplete(session.setupAnswers)) {
      setShowInlineTailoredTest(true);
    }

  }, []);

  useEffect(() => {
    setVoiceSupported(Boolean(getSpeechRecognition()));
    return () => micRef.current?.abort();
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    async function init() {
      let activeToken = initialToken?.trim() || null;
      if (!activeToken) {
        const cached = parseCachedProspectState(sessionStorage.getItem(storageKey));
        if (cached?.token) activeToken = cached.token;
        if (cached && cached.answers.length > 0) {
          setAnswers(cached.answers.slice(0, prospectSetupQuestions.length));
        }
        if (cached?.setupDeclined) {
          setSetupDeclined(true);
        }
        if (cached && cached.skippedKeys.length > 0) {
          setSkippedKeys(cached.skippedKeys);
        }
      }

      if (activeToken) {
        const res = await fetch(`/api/showcases/prospect-session?slug=${encodeURIComponent(slug)}`, {
          signal: controller.signal,
          headers: { 'x-prospect-token': activeToken },
          cache: 'no-store',
        }).catch(() => null);
        if (cancelled) return;
        if (res?.ok) {
          const data = (await res.json()) as { session: ProspectSessionState };
          if (cancelled) return;
          setToken(activeToken);
          hydrateFromSession(data.session);
          return;
        }
        if (!res || res.status >= 500 || res.status === 429) throw new Error('Session temporarily unavailable');
        if (res.status === 410) {
          setSessionNotice(
            t(
              'Dit tidligere demoloop er udløbet. Vi starter en ny privat session til dig.',
              'Your previous demo link expired. Starting a fresh private session for you.',
            ),
          );
        }
      }

      const created = await fetch('/api/showcases/prospect-session', {
        signal: controller.signal,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, language }),
      }).catch(() => null);
      if (cancelled) return;
      if (!created?.ok) throw new Error('Session unavailable');
      const payload = (await created.json()) as { token: string; session: ProspectSessionState };
      if (cancelled) return;
      setToken(payload.token);
      hydrateFromSession(payload.session);
      try {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({
            token: payload.token,
            answers: payload.session.setupAnswers,
            setupDeclined: false,
            skippedKeys: [],
          }),
        );
      } catch {
        // Ignore storage restrictions.
      }
    }
    setSessionPending(true);
    void init().catch(() => {
      if (!cancelled) {
        setToken(null);
        setSessionNotice(t('Sessionen kunne ikke hentes. Nye svar gemmes muligvis ikke.', 'Session unavailable. New replies may not be saved.'));
      }
    }).finally(() => {
      window.clearTimeout(timeout);
      if (!cancelled) setSessionPending(false);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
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
    function revealChat(panel: string) {
      const directTyping = !greeting.current && panel === 'chat' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      const input = directTyping ? document.getElementById('prospect-chat-input') : null;
      const target = input && !input.hasAttribute('disabled') ? input : heading.current;
      if (!greeting.current) target?.focus({ preventScroll: true });
      if (target && (target.getBoundingClientRect().bottom > window.innerHeight || target.getBoundingClientRect().top < 0)) {
        target.scrollIntoView({ block: 'nearest' });
      }
      if (panel === 'chat' && !reduceMotion) {
        greeting.current?.animate?.([{ opacity: 0.6, transform: 'translateY(6px)' }, { opacity: 1, transform: 'translateY(0)' }],
          { duration: 260, easing: 'cubic-bezier(.16,1,.3,1)' });
      }
    }
    const afterIntro = (event: Event) => {
      if (!document.querySelector('[role="dialog"][aria-modal="true"]')) revealChat((event as CustomEvent<string>).detail);
    };
    window.addEventListener('scalix:assistant-reveal', afterIntro);
    if (initialPanel === 'prospect-chat' && document.activeElement === document.body &&
        !document.querySelector('[role="dialog"][aria-modal="true"]')) revealChat('chat');
    return () => window.removeEventListener('scalix:assistant-reveal', afterIntro);
  }, [initialPanel, reduceMotion]);

  useEffect(() => {
    if (activePanel === 'prospect-chat' && turns.length > prevTurnsCountRef.current &&
        !document.querySelector('.showcase-video-scrim')) {
      chatEndRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
    }
    prevTurnsCountRef.current = turns.length;
  }, [activePanel, turns.length, reduceMotion]);

  function persistLocalCache(
    nextAnswers: string[],
    nextDeclined: boolean,
    nextSkippedKeys: SetupSlotKey[] = skippedKeys,
  ) {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          token,
          answers: nextAnswers,
          setupDeclined: nextDeclined,
          skippedKeys: nextSkippedKeys,
        }),
      );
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

  async function saveSetupAnswers(
    nextAnswers: string[],
    overrides?: { skippedKeys?: SetupSlotKey[]; setupDeclined?: boolean },
  ) {
    const nextSkippedKeys = overrides?.skippedKeys ?? skippedKeys;
    const nextDeclined = overrides?.setupDeclined ?? setupDeclined;
    setAnswers(nextAnswers);
    if (isSetupComplete(nextAnswers)) {
      setShowInlineTailoredTest(true);
    }
    persistLocalCache(nextAnswers, nextDeclined, nextSkippedKeys);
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
        lastAction: isSetupComplete(nextAnswers) ? 'setup_completed' : 'setup_in_progress',
      }),
    }).catch(() => null);
  }

  function resetSetupAnswers() {
    setSkippedKeys([]);
    setSetupDeclined(false);
    void saveSetupAnswers([], { skippedKeys: [], setupDeclined: false });
  }

  function submitSetupStep(rawValue: string) {
    const cleaned = rawValue.trim();
    if (!cleaned || !activeQuestion || nextSetupIndex < 0 || setupSubmitLockRef.current) return;
    setupSubmitLockRef.current = true;
    const nextAnswers = [...answers];
    while (nextAnswers.length < nextSetupIndex) nextAnswers.push('');
    nextAnswers[nextSetupIndex] = cleaned.slice(0, 400);
    setSetupInput('');
    setSetupDeclined(false);
    void saveSetupAnswers(nextAnswers).finally(() => {
      setupSubmitLockRef.current = false;
    });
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

  // An immediate starter click must use the restored conversation and its token.
  useEffect(() => {
    if (sessionPending || queuedQuestion === null) return;
    setQueuedQuestion(null);
    void sendChatMessage(queuedQuestion);
  }, [sessionPending, queuedQuestion]);

  async function sendChatMessage(
    rawValue: string,
    overrides?: { declineSetup?: boolean; skipKey?: SetupSlotKey | null },
  ) {
    const message = rawValue.trim();
    if (!message || chatBusy || listeningTarget !== null || sendLockRef.current) return;
    if (queuedQuestion !== null && sessionPending) return;
    if (sessionPending && !overrides) {
      setQueuedQuestion(message);
      return;
    }
    // Synchronous lock: a fast double-tap on an option must not send the same owner turn twice
    // before the disabled state has re-rendered.
    sendLockRef.current = true;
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

    // Keep the question in the transcript so short answers retain their meaning.
    const history: ProspectTurn[] = turns.length ? turns : [
      { role: 'assistant', text: intro + ' ' + openingQuestion },
    ];
    const nextTurns: ProspectTurn[] = [...history, { role: 'owner', text: message }];
    setTurns(nextTurns);
    setShowDownsellCards(false);
    setShowCostComparisonCards(false);
    setOptions([]);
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
          turns: nextTurns.slice(-32),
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
        showDownsellCards?: boolean;
        showCostComparisonCards?: boolean;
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
      persistLocalCache(syncedAnswers, resolvedDeclined, nextSkipped);

      if (result.showEstimateCard) {
        setInlineEstimateMode(result.showEstimateCard);
        if (result.estimatePrefill) {
          setInlineEstimatePrefill(result.estimatePrefill);
        }
      }
      setShowDownsellCards(Boolean(result.showDownsellCards));
      setShowCostComparisonCards(Boolean(result.showCostComparisonCards));
      setShowInlineTailoredTest(Boolean(result.offerTailoredTest));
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
      sendLockRef.current = false;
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
    <div className="min-w-0 space-y-4">
      {sessionNotice ? (
        <p role="status" className="text-[13px] text-[var(--text-secondary)]">
          {sessionNotice}
        </p>
      ) : null}

      <header className="space-y-4 max-sm:space-y-0">
        <div className="flex flex-wrap items-start justify-between gap-2 max-sm:hidden">
          <div className="min-w-0 flex-1 basis-56 space-y-2 max-sm:sr-only">
            <h1 ref={heading} tabIndex={-1} className="text-[24px] font-medium tracking-[-0.025em] text-[var(--text)] sm:text-[28px]">
              {activePanel === 'prospect-call'
                ? t('Hør din receptionist', 'Hear your receptionist')
                : t('Din assistent', 'Your assistant')}
            </h1>
            {activePanel === 'prospect-call' && (
              <p className="text-sm text-[var(--text-secondary)]">
                {t('Prøv et opkald som kunde, og tilpas svarene i chatten.', 'Try a call as a customer, then tailor the answers in chat.')}
              </p>
            )}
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
            { id: 'prospect-chat' as const, label: t('Din assistent', 'Your assistant') },
            { id: 'prospect-call' as const, label: t('Test receptionist', 'Test receptionist') },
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
            className="phone-chat space-y-6"
          >
            {/* Editorial single-scroll conversation directly on the ground */}
            <div role="log" aria-label={t('Samtale', 'Conversation')} className="space-y-5">
              {turns.length === 0 && (
                <div ref={greeting} data-welcome="" className="border-l-2 border-[var(--accent-primary)] pl-4 text-[14px] leading-relaxed">
                  <p className="text-[var(--text-secondary)]">{intro}</p>
                  <p className="mt-2 text-xl font-semibold leading-tight text-[var(--text)] max-sm:mt-4 max-sm:text-[clamp(1.5rem,6.7vw,2rem)] max-sm:tracking-tight">{openingQuestion}</p>
                  {fresh && (
                    <div role="group" aria-label={openingQuestion} className="mt-4 flex flex-wrap gap-2">
                      {openingReplies.map(reply => (
                        <button key={reply} type="button" className={buttonClass('secondary','sm','!min-h-11 !min-w-11')}
                          disabled={chatBusy || queuedQuestion !== null || listeningTarget !== null || Boolean(chatInput.trim())}
                          onClick={() => void sendChatMessage(reply)}>
                          {reply}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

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

              {chatBusy || queuedQuestion !== null ? (
                <div className="border-l-2 border-[var(--line)] pl-4">
                  <TypingDots label={queuedQuestion !== null ? t('Åbner samtalen…', 'Opening your conversation…') : t('Assistenten svarer…', 'The assistant is replying…')} />
                </div>
              ) : null}
              <div ref={chatEndRef} />
            </div>

            {/* One suggestion surface at a time: starters before the first turn, then the server's loop options. */}
            {!hasConversation ? (
              <div
                role="group"
                aria-label={t('Hurtige spørgsmål', 'Quick starter questions')}
                className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]"
              >
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className={`${buttonClass('secondary', 'sm')} !min-h-[44px] max-w-[85%] shrink-0 snap-start whitespace-normal rounded-lg text-left`}
                    disabled={chatBusy || queuedQuestion !== null || listeningTarget !== null}
                    onClick={() => void sendChatMessage(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
                <button
                  type="button"
                  className={`${buttonClass('ghost', 'sm')} !min-h-[44px] shrink-0 snap-start rounded-lg`}
                  onClick={() => setActivePanel('prospect-call')}
                >
                  <PhoneCall size={14} strokeWidth={1.75} aria-hidden />
                  {t('Test som din kunde', 'Test how it feels for customers')}
                </button>
              </div>
            ) : loopOptions.length > 0 ? (
              <div
                role="group"
                aria-label={t('Næste skridt i samtalen', 'Next step in the conversation')}
                className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]"
              >
                {loopOptions.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={`${buttonClass('secondary')} !min-h-[44px] max-w-[85%] shrink-0 snap-start whitespace-normal rounded-lg text-left`}
                    disabled={chatBusy || queuedQuestion !== null || listeningTarget !== null || Boolean(chatInput.trim())}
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
                    disabled={chatBusy || queuedQuestion !== null}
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
                  disabled={chatBusy || queuedQuestion !== null}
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
            {showInlineTailoredTest && !setupComplete && !chatBusy ? (
              <button type="button" className={buttonClass('secondary', 'sm')}
                onClick={() => setActivePanel('prospect-call')}>
                {t('Prøv receptionisten som kunde', 'Try the receptionist as a customer')}
              </button>
            ) : null}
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

            {/* Interactive downsell & value breakdown cards when requested */}
            {showDownsellCards ? (
              <DownsellFeatureCards
                language={language}
                disabled={chatBusy || queuedQuestion !== null}
                onSelect={(msg) => {
                  setShowDownsellCards(false);
                  void sendChatMessage(msg);
                }}
                onDismiss={() => setShowDownsellCards(false)}
              />
            ) : null}

            {/* Verified Danish market cost comparison cards */}
            {showCostComparisonCards ? (
              <DanishCostComparisonCards
                language={language}
                onDismiss={() => setShowCostComparisonCards(false)}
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
            {setupInProgress ? (
              <div role="status" className="flex items-center gap-2 text-[12px] text-[var(--muted)]">
                <span className="flex gap-1" aria-hidden>
                  {prospectSetupQuestions.map((_, index) => (
                    <span
                      key={index}
                      className={`h-1 w-5 rounded-full ${answeredSlots[index] ? 'bg-[var(--accent-primary)]' : 'bg-[var(--line)]'}`}
                    />
                  ))}
                </span>
                <span className="tabular-nums">
                  {isDanish
                    ? `${answeredSetupCount} af ${prospectSetupQuestions.length} spørgsmål besvaret`
                    : `${answeredSetupCount} of ${prospectSetupQuestions.length} questions answered`}
                </span>
              </div>
            ) : null}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void sendChatMessage(chatInput);
              }}
              className="phone-composer space-y-3 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4"
            >
              <Textarea
                id="prospect-chat-input"
                aria-label={t('Din besked', 'Your message')}
                disabled={chatBusy || queuedQuestion !== null}
                maxLength={1600}
                rows={2}
                value={chatInput}
                placeholder={t(
                  'Skriv dit svar eller stil et spørgsmål…',
                  'Type your answer or ask a question…',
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
                      disabled={chatBusy || queuedQuestion !== null}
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
                    disabled={!chatInput.trim() || chatBusy || queuedQuestion !== null || listeningTarget !== null}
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

            <div className="flex flex-wrap items-center gap-3 sm:hidden">
              <button type="button" className="flex min-h-11 items-center gap-2 text-sm font-medium" onClick={() => window.dispatchEvent(new Event('nordic:open-portal-guide'))}><PlayCircle size={17}/>Guide</button>
              {showSaveLink && <button type="button" className="min-h-11 text-sm" onClick={copyResumeLink}>{copiedLink ? t('Kopieret','Copied') : t('Gem link','Save link')}</button>}
            </div>
            {/* Secondary tools collapsed cleanly below the conversation */}
            <div className="space-y-3 border-t border-[var(--line)] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  className={`${buttonClass('ghost')} !min-h-[44px] max-sm:!hidden`}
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
                  {websiteFacts}

                  {answers.length > 0 ? (
                    <div className="space-y-2">
                      {setupAnswerRows(answers).map(({ index, answer, skipped }) => {
                        const label = prospectSetupQuestions[index]?.[isDanish ? 0 : 1];
                        if (skipped) {
                          return (
                            <div
                              key={index}
                              className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-[var(--line)] px-3 py-2 text-[12px]"
                            >
                              <span className="min-w-0 break-words text-[var(--muted)]">{label}</span>
                              <span className="shrink-0 font-medium text-[var(--muted)]">
                                {t('Sprunget over', 'Skipped')}
                              </span>
                            </div>
                          );
                        }
                        return (
                          <div key={index} className="rounded-lg bg-[var(--surface-raised)] p-3 text-[13px]">
                            <p className="text-[12px] text-[var(--muted)]">{label}</p>
                            <p className="mt-1 break-words text-[var(--text)]">{answer}</p>
                          </div>
                        );
                      })}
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

                  {setupDeclined ? (
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      {t(
                        'Du har sprunget opsætningen over, så assistenten spørger ikke mere. Nulstil for at rette svar.',
                        'You skipped setup, so the assistant will not ask again. Reset to edit your answers.',
                      )}
                    </p>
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
                          `Spørgsmål ${nextSetupIndex + 1} af ${prospectSetupQuestions.length}: `,
                          `Question ${nextSetupIndex + 1} of ${prospectSetupQuestions.length}: `,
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
                      onClick={resetSetupAnswers}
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
      {token && <TesterLeadHistory key={token} slug={slug} token={token} isDanish={isDanish}
        onNewLead={() => {
          setTestGeneration((current) => current + 1);
          setCallStage('idle');
          setTailoredCallStage('idle');
          setTestCallSummary(null);
          setCheckingSummary(false);
        }} />}
    </div>
  );
}
