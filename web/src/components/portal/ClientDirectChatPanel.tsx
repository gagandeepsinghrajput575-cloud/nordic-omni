'use client';

import { QuoteDraftForm } from './QuoteDraftForm';

import { formatTime } from '@/lib/i18n/format';
import { capturePageContext } from '@/lib/ai/page-context';
import { TranslatableText } from '@/components/portal/TranslatableText';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUp,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  ListChecks,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  SquarePen,
  Tag,
  UserRound,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import type { AgencyClientMessage, ChatState } from '@/contracts/schemas';
import { TypingDots } from '@/components/ui/TypingDots';
import type { ChatThreadSummary } from '@/lib/db/client-chat';
import { useEffectiveDanish } from '@/lib/i18n/LocaleContext';
import { SPRING, SPRING_SOFT, springFor } from '@/lib/motion/springs';
import {
  enqueueQueuedMessage,
  parseQueuedMessages,
  serializeQueuedMessages,
  type QueuedMessage,
} from '@/components/portal/offline-queue';

interface PipelineCustomerOption {
  id: string;
  full_name: string | null;
  pipeline_stage: string;
}

interface ClientDirectChatPanelProps {
  tenantId: string;
  tenantName: string;
  contactId?: string | null;
  contactName?: string | null;
  pipelineCustomers?: PipelineCustomerOption[];
  compact?: boolean;
  isDanish?: boolean;
  initialDraft?: string;
  initialMessages: AgencyClientMessage[];
  initialThreads?: ChatThreadSummary[];
  initialThreadId?: string | null;
  initialState: ChatState;
}

const OFFLINE_QUEUE_PREFIX = 'omni_portal_offline_queue:';
const CHAT_SESSION_PREFIX = 'scalix:chat_session:';

interface PersistedChatSession {
  activeThreadId: string | null;
  draftThreads: ChatThreadSummary[];
}

function readPersistedChatSession(key: string): PersistedChatSession {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return { activeThreadId: null, draftThreads: [] };
    const parsed = JSON.parse(raw) as Partial<PersistedChatSession>;
    const activeThreadId = typeof parsed.activeThreadId === 'string' && parsed.activeThreadId.trim()
      ? parsed.activeThreadId
      : null;
    const draftThreads = Array.isArray(parsed.draftThreads)
      ? parsed.draftThreads.filter(
          (item): item is ChatThreadSummary =>
            Boolean(item) && typeof item.id === 'string' && typeof item.title === 'string',
        )
      : [];
    return { activeThreadId, draftThreads };
  } catch {
    return { activeThreadId: null, draftThreads: [] };
  }
}

function writePersistedChatSession(key: string, session: PersistedChatSession) {
  try {
    window.localStorage.setItem(key, JSON.stringify(session));
  } catch {
    // Storage may be blocked in private tabs.
  }
}

function renderAttachmentIcon(type: string) {
  switch (type) {
    case 'csv':
    case 'cost_sheet':
      return <FileSpreadsheet size={13} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />;
    case 'image':
    case 'photo':
      return <ImageIcon size={13} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />;
    case 'video':
      return <Video size={13} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />;
    default:
      return <FileText size={13} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />;
  }
}

/**
 * Animated orbital core for the assistant header and empty state.
 * Collapses cleanly to a crisp static ring under reduced motion.
 */
function AnimatedAssistantCore({
  active,
  thinking,
  size = 'sm',
  reduceMotion,
}: {
  active: boolean;
  thinking: boolean;
  size?: 'sm' | 'lg';
  reduceMotion: boolean;
}) {
  const dim = size === 'lg' ? 56 : 34;
  const innerDim = size === 'lg' ? 26 : 16;

  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)]"
      style={{ width: dim, height: dim }}
      aria-hidden
    >
      {!reduceMotion ? (
        <motion.span
          className="absolute inset-0 rounded-full border border-[var(--accent-primary)]"
          animate={
            thinking
              ? { scale: [1, 1.32, 1], opacity: [0.55, 0, 0.55] }
              : active
                ? { scale: [1, 1.18, 1], opacity: [0.32, 0, 0.32] }
                : undefined
          }
          transition={{
            duration: thinking ? 1.1 : 2.8,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        />
      ) : null}
      <motion.span
        className="relative flex items-center justify-center rounded-full bg-[var(--panel)] text-[var(--accent-primary)] shadow-sm"
        style={{ width: innerDim + 8, height: innerDim + 8 }}
        animate={
          !reduceMotion && thinking
            ? { rotate: [0, 180, 360] }
            : undefined
        }
        transition={thinking ? { duration: 2.2, repeat: Infinity, ease: 'linear' } : undefined}
      >
        <Sparkles size={size === 'lg' ? 16 : 12} strokeWidth={1.8} />
      </motion.span>
    </span>
  );
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

/**
 * Animated client AI Assistant chat workspace.
 * Uses theme CSS tokens so it adapts cleanly to all 6 studio palettes and dark/light modes.
 */
export function ClientDirectChatPanel({
  tenantId,
  tenantName,
  contactId = null,
  contactName = null,
  pipelineCustomers = [],
  compact = false,
  isDanish = true,
  initialDraft = '',
  initialMessages,
  initialThreads,
  initialThreadId = null,
  initialState,
}: ClientDirectChatPanelProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const effectiveDanish = useEffectiveDanish(isDanish);
  const clockOf = (iso: string) =>
    formatTime(iso, effectiveDanish ? 'da' : 'en', { hour: '2-digit', minute: '2-digit' });
  const t = useCallback((da: string, en: string) => (effectiveDanish ? da : en), [effectiveDanish]);
  const initialCustomer = contactId ?? initialThreads?.find(item => item.id === initialThreadId)?.contactId ?? null;
  const [selectedContactId, setSelectedContactId] = useState<string | null>(initialCustomer);
  const [selectedContactName, setSelectedContactName] = useState<string | null>(contactName ?? pipelineCustomers.find(item => item.id === initialCustomer)?.full_name ?? null);
  const [messages, setMessages] = useState<AgencyClientMessage[]>(initialMessages);
  const [threads, setThreads] = useState<ChatThreadSummary[]>(initialThreads ?? []);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(initialThreadId);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const sessionKey = `${CHAT_SESSION_PREFIX}${tenantId}:${contactId ?? 'general'}`;
  const [state, setState] = useState<ChatState>(initialState);
  const [draft, setDraft] = useState(initialDraft);
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<QueuedMessage[]>([]);
  const queueKey = `${OFFLINE_QUEUE_PREFIX}${tenantId}`;
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [listening, setListening] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const quoteDialog = useRef<HTMLDialogElement>(null);
  const [choosingQuoteCustomer, setChoosingQuoteCustomer] = useState(false);
  const [quoteScope, setQuoteScope] = useState<string | null>(null);
  useEffect(() => {
    const dialog = quoteDialog.current;
    if (quoteScope !== null && dialog?.isConnected && !dialog.open) dialog.showModal();
  }, [quoteScope]);
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const resize = () => {
      el.style.height = 'auto';
      el.style.height = el.scrollHeight + 'px';
    };
    resize();
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === el.clientWidth) return;
      width = el.clientWidth;
      resize();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [draft]);

  const mentionMatch = draft.match(/(?:^|\s)@([^\s@]*)$/);
  const mentionQuery = mentionMatch ? mentionMatch[1].toLowerCase() : null;
  const showHumanMention =
    !choosingQuoteCustomer && mentionQuery !== null &&
    ('human'.startsWith(mentionQuery) || 'team'.startsWith(mentionQuery) || mentionQuery === '');
  useEffect(() => {
    if (mentionQuery === null) setChoosingQuoteCustomer(false);
  }, [mentionQuery]);
  const mentionMatches =
    mentionQuery !== null && pipelineCustomers.length > 0
      ? pipelineCustomers
          .filter((c) => {
            const name = (c.full_name ?? '').toLowerCase();
            const stage = (c.pipeline_stage ?? '').toLowerCase();
            return !mentionQuery || name.includes(mentionQuery) || stage.includes(mentionQuery);
          })
          .slice(0, 6)
      : [];
  const mentionCount = mentionMatches.length + Number(showHumanMention);
  function insertHuman() {
    setDraft(curr => curr.replace(/(^|\s)@([^\s@]*)$/, '$1@human '));
    setMentionIndex(0);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }


  const formatStageLabel = useCallback(
    (stage: string) => {
      const labels: Record<string, [string, string]> = {
        new_lead: ['Ny henvendelse', 'New lead'],
        contacted: ['Kontaktet', 'Contacted'],
        qualified: ['Kvalificeret', 'Qualified'],
        booked: ['Booket', 'Booked'],
        dire_escalated: ['Akut', 'Escalated'],
        closed_won: ['Vundet', 'Won'],
        closed_lost: ['Afsluttet', 'Closed'],
      };
      const pair = labels[stage];
      return pair ? t(pair[0], pair[1]) : stage;
    },
    [t],
  );

  const restoreCustomer = useCallback((id: string | null) => {
    setSelectedContactId(id);
    setSelectedContactName(pipelineCustomers.find(item => item.id === id)?.full_name ?? (id === contactId ? contactName : null));
  }, [pipelineCustomers, contactId, contactName]);

  const applyMention = useCallback(
    (customer: PipelineCustomerOption) => {
      const displayName = (customer.full_name || t('Kunde', 'Customer')).trim();
      setDraft((curr) => curr.replace(/(^|\s)@([^\s@]*)$/, `$1@${displayName} `));
      if (choosingQuoteCustomer) {
        setQuoteScope(draft.replace(/(^|\s)@([^\s@]*)$/, '').trim());
        setChoosingQuoteCustomer(false);
      }
      setSelectedContactId(customer.id);
      setSelectedContactName(customer.full_name || displayName);
      setMentionIndex(0);
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    },
    [t, choosingQuoteCustomer, draft],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOffline(!window.navigator.onLine);
    const goOffline = () => setIsOffline(true);
    const goOnline = () => setIsOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  // Restore unsent messages for this workspace after a reload.
  useEffect(() => {
    try {
      setOfflineQueue(parseQueuedMessages(window.localStorage.getItem(queueKey)));
    } catch {
      setOfflineQueue([]);
    }
  }, [queueKey]);

  const writeQueue = useCallback((next: QueuedMessage[]) => {
    try {
      if (next.length === 0) window.localStorage.removeItem(queueKey);
      else window.localStorage.setItem(queueKey, serializeQueuedMessages(next));
    } catch {
      // Storage may be blocked; the in-memory queue still works for this tab.
    }
  }, [queueKey]);

  const enqueueMessage = useCallback((entry: QueuedMessage) => {
    setOfflineQueue((current) => {
      const next = enqueueQueuedMessage(current, entry);
      if (next !== current) writeQueue(next);
      return next;
    });
  }, [writeQueue]);

  const shiftQueue = useCallback(() => {
    setOfflineQueue((current) => {
      const next = current.slice(1);
      writeQueue(next);
      return next;
    });
  }, [writeQueue]);

  useEffect(() => {
    const win: Window & {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    } = window;
    setVoiceSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    return () => recognitionRef.current?.stop();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [messages.length, thinking, reduceMotion]);

  const syncThreadUrl = useCallback(
    (threadId: string | null, customer?: string | null) => {
      if (compact || typeof window === 'undefined') return;
      try {
        const url = new URL(window.location.href);
        if (customer) url.searchParams.set('contactId', customer);
        else if (customer === null) url.searchParams.delete('contactId');
        if (threadId) url.searchParams.set('threadId', threadId);
        else url.searchParams.delete('threadId');
        window.history.replaceState(null, '', url.toString());
      } catch {
        // Ignore history errors in restricted environments.
      }
    },
    [compact],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const persisted = readPersistedChatSession(sessionKey);
    const urlThread = !compact ? new URLSearchParams(window.location.search).get('threadId') : null;
    const targetThreadId = urlThread || persisted.activeThreadId;
    const serverIds = new Set((initialThreads ?? []).map((item) => item.id));
    const survivingDrafts = persisted.draftThreads.filter((draftItem) => !serverIds.has(draftItem.id));

    if (survivingDrafts.length !== persisted.draftThreads.length) {
      writePersistedChatSession(sessionKey, {
        activeThreadId: targetThreadId,
        draftThreads: survivingDrafts,
      });
    }

    if (survivingDrafts.length > 0) {
      setThreads((current) => {
        const existingIds = new Set(current.map((item) => item.id));
        const missing = survivingDrafts.filter((item) => !existingIds.has(item.id));
        return missing.length > 0 ? [...missing, ...current] : current;
      });
    }

    if (!targetThreadId || targetThreadId === initialThreadId) return;

    const isDraft = survivingDrafts.some((item) => item.id === targetThreadId);
    if (isDraft) {
      restoreCustomer(survivingDrafts.find(item => item.id === targetThreadId)?.contactId ?? contactId);
      setActiveThreadId(targetThreadId);
      setMessages([]);
      syncThreadUrl(targetThreadId);
      return;
    }

    if (serverIds.has(targetThreadId) || targetThreadId === 'legacy' || initialThreads === undefined) {
      let cancelled = false;
      const params = new URLSearchParams({ threadId: targetThreadId });
      if (contactId) params.set('contactId', contactId);
      setLoadingThread(true);
      fetch(`/api/portal/chat?${params.toString()}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { messages?: AgencyClientMessage[]; state?: ChatState; threads?: ChatThreadSummary[] } | null) => {
          if (cancelled || !data?.messages) return;
          restoreCustomer(data.threads?.find(item => item.id === targetThreadId)?.contactId ?? contactId);
          setActiveThreadId(targetThreadId);
          setMessages(data.messages);
          if (data.state) setState(data.state);
          if (data.threads) {
            const loadedIds = new Set(data.threads.map((item) => item.id));
            const draftsToKeep = survivingDrafts.filter((item) => !loadedIds.has(item.id));
            setThreads([...draftsToKeep, ...data.threads]);
          }
          syncThreadUrl(targetThreadId);
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setLoadingThread(false);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [sessionKey, compact, initialThreadId, initialThreads, contactId, syncThreadUrl]);

  useEffect(() => {
    if (initialThreads !== undefined) return;
    let cancelled = false;
    const params = new URLSearchParams();
    if (contactId) params.set('contactId', contactId);
    fetch(`/api/portal/chat?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { threads?: ChatThreadSummary[] } | null) => {
        if (!cancelled && data?.threads) {
          const persisted = readPersistedChatSession(sessionKey);
          const serverIds = new Set(data.threads.map((item) => item.id));
          const drafts = persisted.draftThreads.filter((item) => !serverIds.has(item.id));
          setThreads([...drafts, ...data.threads]);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialThreads, contactId, sessionKey]);

  const startNewChat = useCallback(() => {
    if (activeThreadId && messages.length > 0) {
      void fetch('/api/portal/chat/memory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId,
          threadId: activeThreadId,
          contactId: threads.find(item => item.id === activeThreadId)?.contactId ?? null,
        }),
      }).catch(() => {});
    }

    const nextId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `thread-${Date.now()}`;
    const newDraft: ChatThreadSummary = {
      id: nextId,
      title: t('Ny samtale', 'New chat'),
      lastMessageAt: new Date().toISOString(),
      messageCount: 0,
      contactId: selectedContactId ?? null,
    };

    const persisted = readPersistedChatSession(sessionKey);
    const nextDrafts = [
      newDraft,
      ...persisted.draftThreads.filter((item) => item.id !== nextId),
    ].slice(0, 5);
    writePersistedChatSession(sessionKey, {
      activeThreadId: nextId,
      draftThreads: nextDrafts,
    });
    syncThreadUrl(nextId, selectedContactId);

    setThreads((current) => [newDraft, ...current.filter((item) => item.id !== nextId)]);
    setActiveThreadId(nextId);
    setMessages([]);
    setHistoryOpen(false);
    setError(null);
    window.requestAnimationFrame(() => textareaRef.current?.focus());
  }, [activeThreadId, messages.length, tenantId, selectedContactId, sessionKey, syncThreadUrl, t, threads]);

  const selectThread = useCallback(async (threadId: string) => {
    setHistoryOpen(false);
    const persisted = readPersistedChatSession(sessionKey);
    writePersistedChatSession(sessionKey, {
      activeThreadId: threadId,
      draftThreads: persisted.draftThreads,
    });
    const threadContact = threads.find(item => item.id === threadId)?.contactId ?? null;
    syncThreadUrl(threadId, threadContact);
    const isDraft = persisted.draftThreads.some((item) => item.id === threadId)
      && threads.find((item) => item.id === threadId)?.messageCount === 0;
    if (isDraft) {
      restoreCustomer(threadContact);
      setActiveThreadId(threadId);
      setMessages([]);
      setError(null);
      return;
    }

    if (threadId === activeThreadId && messages.length > 0) return restoreCustomer(threadContact);
    setLoadingThread(true);
    setError(null);
    try {
      const params = new URLSearchParams({ threadId });
      if (threadContact) params.set('contactId', threadContact);
      const res = await fetch(`/api/portal/chat?${params.toString()}`);
      if (!res.ok) throw new Error(t('Kunne ikke indlæse samtalen', 'Could not load conversation'));
      const data = (await res.json()) as {
        messages: AgencyClientMessage[];
        state: ChatState;
        threads?: ChatThreadSummary[];
      };
      restoreCustomer(threadContact);
      setActiveThreadId(threadId);
      setMessages(data.messages);
      setState(data.state);
      if (data.threads) {
        const serverIds = new Set(data.threads.map((item) => item.id));
        const drafts = persisted.draftThreads.filter((item) => !serverIds.has(item.id));
        setThreads([...drafts, ...data.threads]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('Kunne ikke indlæse samtalen', 'Could not load conversation'));
    } finally {
      setLoadingThread(false);
    }
  }, [activeThreadId, messages.length, selectedContactId, sessionKey, syncThreadUrl, t, threads, restoreCustomer]);

  const sendMessageText = useCallback(
    async (rawText: string, queuedContactId?: string | null) => {
      const body = rawText.trim();
      if (!body || pending || uploading || loadingThread) return;
      // A queued message keeps the contact it was written for, even if the
      // user has selected someone else in the meantime.
      let targetContactId = queuedContactId !== undefined ? queuedContactId : selectedContactId;

      setPending(true);
      setThinking(true);
      setError(null);

      const optimistic: AgencyClientMessage = {
        id: `optimistic-${Date.now()}`,
        tenantId,
        senderRole: 'client',
        senderRef: null,
        channel: 'web_chat',
        kind: 'message',
        body,
        delegationId: null,
        attachments: [],
        metadata: { optimistic: true },
        createdAt: new Date().toISOString(),
      };
      setMessages((current) => [...current, optimistic]);
      setDraft('');

      try {
        let resolvedContactId = targetContactId;
        if (!resolvedContactId && pipelineCustomers.length > 0) {
          const atMatch = body.match(/@([A-Za-zÀ-ÖØ-öø-ÿ0-9._ -]{2,40})/);
          if (atMatch) {
            const needle = atMatch[1].trim().toLowerCase();
            const found = pipelineCustomers.find((c) => {
              const name = (c.full_name ?? '').toLowerCase();
              return name && (needle.startsWith(name) || name.includes(needle));
            });
            if (found) {
              resolvedContactId = found.id;
              setSelectedContactId(found.id);
              setSelectedContactName(found.full_name);
            }
          }
        }
        const contactId = resolvedContactId;
        targetContactId = contactId;
        const current = threads.find(item => item.id === activeThreadId);
        const reuse = current && current.id !== 'legacy' && current.contactId === contactId;
        const threadId = (reuse ? activeThreadId : null) ?? (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : null);
        const pageContext = capturePageContext();
        const response = await fetch('/api/portal/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tenantId,
            contactId,
            threadId,
            body,
            ...(pageContext ? { pageContext } : {}),
          }),
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(payload.error ?? t('Beskeden kunne ikke sendes', 'Message could not be sent'));
        }
        const data = (await response.json()) as {
          message: AgencyClientMessage;
          reply?: AgencyClientMessage;
          state: ChatState;
        };
        setActiveThreadId(threadId);
        restoreCustomer(contactId);
        setState(data.state);
        setMessages((current) => {
          const withoutOptimistic = reuse ? current.filter((message) => message.id !== optimistic.id) : [];
          return data.reply
            ? [...withoutOptimistic, data.message, data.reply]
            : [...withoutOptimistic, data.message];
        });
        if (threadId) {
          const addedCount = data.reply ? 2 : 1;
          const preview = body.replace(/\s+/g, ' ').trim();
          const title = preview.length > 56 ? `${preview.slice(0, 55)}…` : preview;
          const persisted = readPersistedChatSession(sessionKey);
          writePersistedChatSession(sessionKey, {
            activeThreadId: threadId,
            draftThreads: persisted.draftThreads.filter((item) => item.id !== threadId),
          });
          syncThreadUrl(threadId, contactId);
          setThreads((current) => {
            const existing = current.find((item) => item.id === threadId);
            const updated: ChatThreadSummary = existing
              ? {
                  ...existing,
                  title: existing.messageCount === 0 && title ? title : existing.title,
                  lastMessageAt: data.reply?.createdAt ?? data.message.createdAt,
                  messageCount: existing.messageCount + addedCount,
                }
              : {
                  id: threadId,
                  title: title || t('Ny samtale', 'New chat'),
                  lastMessageAt: data.reply?.createdAt ?? data.message.createdAt,
                  messageCount: addedCount,
                  contactId: contactId ?? null,
                };
            return [updated, ...current.filter((item) => item.id !== threadId)];
          });
        }
      } catch (cause) {
        setMessages((current) => current.filter((message) => message.id !== optimistic.id));
        const networkDown = typeof window !== 'undefined' && !window.navigator.onLine;
        if (networkDown || cause instanceof TypeError) {
          setIsOffline(true);
          enqueueMessage({ body, contactId: targetContactId });
          setError(null);
        } else {
          setDraft(body);
          setError(cause instanceof Error ? cause.message : t('Beskeden kunne ikke sendes', 'Message could not be sent'));
        }
      } finally {
        setPending(false);
        setThinking(false);
      }
    },
    [pending, uploading, tenantId, selectedContactId, activeThreadId, pipelineCustomers, sessionKey, syncThreadUrl, t, enqueueMessage, threads, loadingThread, restoreCustomer],
  );

  const send = useCallback(() => {
    if (/^(?:(?:kan du|can you|please)\s+)?(?:(?:lav(?:e)?|opret|byg|udarbejd) (?:et )?tilbud|(?:build|create|draft|make) (?:a )?quote)\b/i.test(draft.trim())) {
      if (!selectedContactId) {
        setError(t('Vælg en kunde med @ for at lave tilbuddet.', 'Select a customer with @ to create a quote.'));
        return;
      }
      const otherCustomer = pipelineCustomers.some(customer => customer.id !== selectedContactId &&
        customer.full_name && draft.toLowerCase().includes(customer.full_name.toLowerCase()));
      if (otherCustomer) {
        setError(t('Vælg den rigtige kunde med @ først.', 'Select the matching customer with @ first.'));
        return;
      }
      setQuoteScope(draft.includes(':') ? draft.slice(draft.indexOf(':') + 1).trim() : draft);
      return;
    }
    return sendMessageText(draft);
  }, [draft, pipelineCustomers, selectedContactId, sendMessageText]);

  useEffect(() => {
    if (isOffline || pending || uploading || loadingThread || offlineQueue.length === 0) return;
    const next = offlineQueue[0];
    if (!next) return;
    shiftQueue();
    void sendMessageText(next.body, next.contactId);
  }, [isOffline, pending, uploading, loadingThread, offlineQueue, sendMessageText, shiftQueue]);

  const handleFileUpload = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0 || pending || uploading) return;

      setUploading(true);
      setThinking(true);
      setError(null);

      try {
        const formData = new FormData();
        const currentThread = threads.find(item => item.id === activeThreadId);
        const reuseThread = currentThread && currentThread.id !== 'legacy' && currentThread.contactId === selectedContactId;
        const uploadThread = reuseThread ? currentThread.id : crypto.randomUUID();
        formData.append('threadId', uploadThread);
        formData.append('tenantId', tenantId);
        if (selectedContactId) formData.append('contactId', selectedContactId);
        if (draft.trim()) formData.append('note', draft.trim());
        const pageContext = capturePageContext();
        if (pageContext) formData.append('pageContext', JSON.stringify(pageContext));

        Array.from(fileList)
          .slice(0, 5)
          .forEach((file) => {
            formData.append('files', file);
          });

        const response = await fetch('/api/portal/chat/upload', {
          method: 'POST',
          body: formData,
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(payload.error ?? t('Filen kunne ikke uploades', 'File could not be uploaded'));
        }
        const data = (await response.json()) as {
          message: AgencyClientMessage;
          reply?: AgencyClientMessage | null;
          state: ChatState;
        };
        setDraft('');
        setActiveThreadId(uploadThread);
        syncThreadUrl(uploadThread, selectedContactId);
        setState(data.state);
        const added = data.reply ? [data.message, data.reply] : [data.message];
        setMessages(current => [...(reuseThread ? current : []), ...added]);
        const summary = {
          id: uploadThread, contactId: selectedContactId,
          title: (reuseThread && currentThread.title) || data.message.body.slice(0, 55),
          lastMessageAt: data.message.createdAt,
          messageCount: (reuseThread ? currentThread.messageCount : 0) + added.length,
        };
        setThreads(current => [summary, ...current.filter(item => item.id !== uploadThread)]);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('Filen kunne ikke uploades', 'File could not be uploaded'));
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
        setUploading(false);
        setThinking(false);
      }
    },
    [pending, uploading, tenantId, selectedContactId, draft, t, threads, activeThreadId, syncThreadUrl],
  );

  function toggleVoiceInput() {
    const win: Window & {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    } = window;
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Recognition) return;
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const recognition = new Recognition();
    recognition.lang = effectiveDanish ? 'da-DK' : 'en-GB';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setDraft((current) => [current.trim(), transcript].filter(Boolean).join(' ').slice(0, 1600));
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  }

  const canSend = !pending && !uploading && draft.trim().length > 0;

  return (
    <section
      data-guide="ai-assistant"
      className={`flex flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-sm ${
        compact ? 'h-[470px] max-sm:h-[var(--dock-avail)]' : 'min-h-[66vh]'
      }`}
      aria-label={t(`Samtale med ${tenantName}`, `Chat with ${tenantName}`)}
    >
      {selectedContactId && quoteScope !== null && (
        <dialog ref={quoteDialog} onClose={() => setQuoteScope(null)}
          aria-label={t('Tilbud', 'Quote')} className="m-auto w-[min(94vw,32rem)] rounded-xl bg-[var(--panel)] p-4 text-[var(--text)] backdrop:bg-black/40">
          <div className="mb-3 flex items-center justify-between">
            <strong>{selectedContactName}</strong>
            <button type="button" onClick={() => quoteDialog.current?.close()}>{t('Luk', 'Close')}</button>
          </div>
          <QuoteDraftForm key={selectedContactId} contactId={selectedContactId} tenantId={tenantId}
            isDanish={effectiveDanish} initialScope={quoteScope}
            onSaved={() => { setDraft(''); setQuoteScope(null); }} />
        </dialog>
      )}
      {/* Header with animated orbital core */}
      <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-raised)]/50 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <AnimatedAssistantCore
            active={state.aiEnabled}
            thinking={thinking}
            size="sm"
            reduceMotion={reduceMotion}
          />
          <div className="min-w-0">
            <p className="truncate text-[13.5px] font-semibold text-[var(--text)]">{tenantName}</p>
            <p className="text-[11px] text-[var(--text-muted)]">
              {thinking
                ? t('Arbejder på dit svar…', 'Working on your answer…')
                : state.aiEnabled
                  ? t('AI-assistent klar', 'AI assistant ready')
                  : t('En medarbejder svarer dig', 'A team member will reply')}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setHistoryOpen((open) => !open)}
            aria-expanded={historyOpen}
            aria-label={t('Samtalehistorik', 'Conversation history')}
            title={t('Samtalehistorik', 'Conversation history')}
            className={`inline-flex min-h-11 min-w-11 justify-center items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors ${
              historyOpen
                ? 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--panel)] text-[var(--text-secondary)] hover:bg-[var(--surface-raised)] hover:text-[var(--text)]'
            }`}
          >
            <History size={13} aria-hidden />
            <span className="hidden sm:inline">{t('Historik', 'History')}</span>
            {threads.length > 0 ? (
              <span className="font-mono text-[10px] text-[var(--text-muted)]">{threads.length}</span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => {
              if (messages.length === 0) textareaRef.current?.focus();
              else if (!draft.trim() || window.confirm(t('Kassér kladden og start en ny chat?', 'Discard your draft and start a new chat?'))) { setDraft(''); startNewChat(); }
            }}
            disabled={pending || uploading || loadingThread}
            aria-label={t('Ny chat', 'New chat')}
            title={t('Ny samtale', 'New chat')}
            className="inline-flex min-h-11 min-w-11 justify-center items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] px-2.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)] disabled:opacity-45"
          >
            <SquarePen size={13} aria-hidden />
            <span className="hidden sm:inline">{t('Ny chat', 'New chat')}</span>
          </button>
          <span className="inline-flex min-h-11 min-w-11 justify-center items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] px-2.5 font-mono text-[10.5px] text-[var(--text-muted)]">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                state.aiEnabled ? 'bg-[var(--studio-mint)]' : 'bg-[var(--studio-amber)]'
              }`}
              aria-hidden
            />
            {state.aiEnabled ? t('Live', 'Live') : t('Pause', 'Paused')}
          </span>
        </div>
      </header>

      {/* Slide-down conversation history drawer */}
      <AnimatePresence initial={false}>
        {historyOpen ? (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reduceMotion ? undefined : { opacity: 0, height: 0 }}
            transition={springFor(reduceMotion, SPRING_SOFT)}
            className="overflow-hidden border-b border-[var(--border-subtle)] bg-[var(--surface-raised)]/85"
          >
            <div className="px-4 py-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                  {t('Tidligere samtaler', 'Conversation history')}
                </span>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  aria-label={t('Luk historik', 'Close history')}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--panel)] hover:text-[var(--text)]"
                >
                  <X size={13} />
                </button>
              </div>
              {threads.length === 0 ? (
                <p className="py-2 text-[12px] text-[var(--text-muted)]">
                  {t('Ingen tidligere samtaler endnu.', 'No previous conversations yet.')}
                </p>
              ) : (
                <div className="max-h-52 space-y-1 overflow-y-auto pr-0.5">
                  {threads.map((thread) => {
                    const isActive = thread.id === activeThreadId;
                    return (
                      <button
                        key={thread.id}
                        type="button"
                        disabled={pending || uploading || loadingThread}
                        onClick={() => void selectThread(thread.id)}
                        className={`flex min-h-11 w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                          isActive
                            ? 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--text)]'
                            : 'border-transparent bg-[var(--panel)]/65 text-[var(--text-secondary)] hover:border-[var(--border-subtle)] hover:bg-[var(--panel)] hover:text-[var(--text)]'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <MessageSquare size={13} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
                          <span className="truncate text-[12.5px] font-medium text-[var(--text)]">
                            {thread.title}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-2 font-mono text-[10.5px] text-[var(--text-muted)]">
                          <span>{thread.messageCount}</span>
                          <span>{clockOf(thread.lastMessageAt)}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Customer tag bar (auto-linked from profile or picked from pipeline) */}
      {(selectedContactId || pipelineCustomers.length > 0) ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-raised)]/70 px-4 py-2 text-[12px]">
          <div className="flex min-w-0 items-center gap-2">
            <Tag size={13} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
            {selectedContactId ? (
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="text-[var(--text-muted)]">{t('Kunde:', 'Customer:')}</span>
                <Link
                  href={`/portal/leads/${selectedContactId}`}
                  className="truncate font-semibold text-[var(--text)] hover:underline"
                >
                  {selectedContactName || t('Valgt kunde', 'Selected customer')}
                </Link>
              </div>
            ) : (
              <span className="text-[var(--text-muted)]">
                {t('Tag en kunde:', 'Tag customer:')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {pipelineCustomers.length > 0 ? (
              <select
                aria-label={t('Vælg kunde fra pipeline', 'Select customer from pipeline')}
                disabled={pending || uploading || loadingThread}
                value={selectedContactId ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value || null;
                  const match = pipelineCustomers.find((c) => c.id === nextId);
                  setSelectedContactId(nextId);
                  setSelectedContactName(match?.full_name ?? null);
                }}
                className="min-h-11 max-w-[180px] rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] px-2 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent-primary)] max-sm:text-[16px]"
              >
                <option value="">{t('Ingen kunde valgt', 'No customer tagged')}</option>
                {pipelineCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name || t('Unavngivet kunde', 'Unnamed')}
                  </option>
                ))}
              </select>
            ) : null}
            {selectedContactId && !compact ? (
              <button
                type="button"
                disabled={pending || uploading || loadingThread}
                onClick={() => {
                  setSelectedContactId(null);
                  setSelectedContactName(null);
                }}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--panel)] hover:text-[var(--text)]"
                aria-label={t('Fjern valgt kunde', 'Clear selected customer')}
              >
                <X size={13} />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Message stream */}
      <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-5">
        {loadingThread ? (
          <div className="flex items-center justify-center gap-2 py-12 text-[12.5px] text-[var(--text-muted)]">
            <Loader2 size={15} className="animate-spin" aria-hidden />
            <span>{t('Indlæser samtale…', 'Loading conversation…')}</span>
          </div>
        ) : messages.length === 0 ? (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={springFor(reduceMotion, SPRING_SOFT)}
            className="mx-auto flex max-w-md flex-col items-center justify-center py-8 text-center"
          >
            <AnimatedAssistantCore
              active={state.aiEnabled}
              thinking={thinking}
              size="lg"
              reduceMotion={reduceMotion}
            />
            <p className="mt-4 text-[15px] font-semibold tracking-[-0.01em] text-[var(--text)]">
              {selectedContactId
                ? t(`Klar for ${selectedContactName || 'kunden'}`, `Ready for ${selectedContactName || 'this customer'}`)
                : t('Hvad skal vi ordne i dag?', 'What can I help you with today?')}
            </p>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
              {selectedContactId
                ? t(
                    'Skriv dine mål (f.eks. 12 m² badeværelse), eller bed assistenten sende eller skrive noget til kunden.',
                    'Type measurements (e.g. 12 m² bathroom) or ask your assistant to draft or handle something for this customer.',
                  )
                : t(
                    'Få dagens to-do liste fra din pipeline, lav et tilbud på mål, eller opdater dine priser og regler.',
                    'Get your daily to-do list from your pipeline, build a quote from measurements, or update your rates.',
                  )}
            </p>

            {/* Staggered interactive starter cards */}
            <div className="mt-6 grid w-full gap-2 text-left sm:grid-cols-2">
              <motion.button
                type="button"
                whileHover={reduceMotion ? undefined : { y: -2 }}
                whileTap={reduceMotion ? undefined : { scale: 0.98 }}
                transition={springFor(reduceMotion, SPRING)}
                onClick={() =>
                  void sendMessageText(
                    t(
                      'Lav dagens to-do liste ud fra min pipeline',
                      "Build today's to-do list from my pipeline",
                    ),
                  )
                }
                className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3 transition-colors hover:border-[var(--accent-primary)]"
              >
                <ListChecks size={16} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                <div>
                  <span className="block text-[12.5px] font-medium text-[var(--text)]">
                    {t('Dagens to-do liste', "Today's to-do list")}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                    {t('Haster, tilbud & opfølgning', 'Urgent leads, quotes & visits')}
                  </span>
                </div>
              </motion.button>

              <motion.button
                type="button"
                whileHover={reduceMotion ? undefined : { y: -2 }}
                whileTap={reduceMotion ? undefined : { scale: 0.98 }}
                transition={springFor(reduceMotion, SPRING)}
                onClick={() =>
                  setDraft(
                    t('Sæt timeprisen til 750 kr', 'Set the hourly rate to 750 kr'),
                  )
                }
                className="flex items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3 transition-colors hover:border-[var(--accent-primary)]"
              >
                <SlidersHorizontal size={16} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                <div>
                  <span className="block text-[12.5px] font-medium text-[var(--text)]">
                    {t('Opdater priser & regler', 'Update rates & rules')}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-[var(--text-muted)]">
                    {t('Skift timepris eller tillæg', 'Adjust hourly or m² rates')}
                  </span>
                </div>
              </motion.button>
            </div>
          </motion.div>
        ) : (
          <AnimatePresence initial={false}>
            {messages.map((message) => {
              const mine = message.senderRole === 'client';
              const isCopilot = message.senderRole === 'ai_copilot';
              const attachments = Array.isArray(message.attachments) ? message.attachments : [];

              return (
                <motion.div
                  key={message.id}
                  layout={!reduceMotion}
                  initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={springFor(reduceMotion, SPRING_SOFT)}
                  className={`flex gap-2.5 ${mine ? 'justify-end' : 'justify-start'}`}
                >
                  {!mine ? (
                    <span
                      className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--accent-primary)]"
                      aria-hidden
                    >
                      {isCopilot ? <Sparkles size={13} strokeWidth={1.7} /> : <UserRound size={13} strokeWidth={1.7} />}
                    </span>
                  ) : null}
                  <div
                    className={`max-w-[84%] rounded-2xl px-4 py-3 ${
                      mine
                        ? 'rounded-br-sm border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--text)]'
                        : 'rounded-bl-sm border border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--text)]'
                    }`}
                  >
                    {!mine ? (
                      <p className="mb-1 text-[11px] font-medium text-[var(--text-muted)]">
                        {isCopilot ? t('Assistent', 'Assistant') : t('Team', 'Team')}
                      </p>
                    ) : null}
                    <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-[13px] leading-relaxed"><TranslatableText text={message.body} /></p>

                    {attachments.length > 0 ? (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {attachments.map((att, index) => {
                          const name = typeof att.name === 'string' ? att.name : t('Vedhæftning', 'Attachment');
                          const type = typeof att.type === 'string' ? att.type : 'document';
                          const url = typeof att.url === 'string' ? att.url : '';
                          const chipClass =
                            'inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]';

                          return url ? (
                            <a
                              key={`${message.id}-att-${index}`}
                              href={url}
                              className={chipClass}
                            >
                              {renderAttachmentIcon(type)}
                              <span className="truncate">{name}</span>
                            </a>
                          ) : (
                            <span key={`${message.id}-att-${index}`} className={chipClass}>
                              {renderAttachmentIcon(type)}
                              <span className="truncate">{name}</span>
                            </span>
                          );
                        })}
                      </div>
                    ) : null}

                    <p className="mt-1.5 text-right font-mono text-[10px] text-[var(--text-muted)]">
                      {clockOf(message.createdAt)}
                    </p>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}

        {/* ChatGPT-style triple-dot thinking indicator */}
        <AnimatePresence>
          {thinking ? (
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: 4 }}
              transition={springFor(reduceMotion, SPRING_SOFT)}
              className="flex items-center gap-2.5 px-1 text-[12px] text-[var(--text-muted)]"
              role="status"
            >
              <TypingDots
                label={
                  uploading
                    ? t('Uploader og gennemgår filer…', 'Uploading and reviewing files…')
                    : t('Assistenten tænker…', 'Assistant is thinking…')
                }
              />
              {uploading ? (
                <span>{t('Uploader og gennemgår filer…', 'Uploading and reviewing files…')}</span>
              ) : null}
            </motion.div>
          ) : null}
        </AnimatePresence>
        <div ref={endRef} />
      </div>

      {/* Offline / queued status */}
      {isOffline || offlineQueue.length > 0 ? (
        <div
          role="status"
          className="mx-3 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-2 text-[12px] text-[var(--text)]"
        >
          <span className="inline-flex items-center gap-2">
            <WifiOff size={14} className="shrink-0 text-[var(--danger)]" aria-hidden />
            <span>
              {offlineQueue.length > 0
                ? t(
                    `${offlineQueue.length} usendt${offlineQueue.length === 1 ? '' : 'e'} besked${offlineQueue.length === 1 ? '' : 'er'} gemt lokalt (svagt/intet signal).`,
                    `${offlineQueue.length} unsent message${offlineQueue.length === 1 ? '' : 's'} saved locally (weak/no signal).`,
                  )
                : t(
                    'Intet signal — beskeder sættes i kø, til forbindelsen vender tilbage.',
                    'No signal detected — messages will queue until connection returns.',
                  )}
            </span>
          </span>
          {offlineQueue.length > 0 ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const next = offlineQueue[0];
                if (!next) return;
                shiftQueue();
                void sendMessageText(next.body, next.contactId);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 text-[12px] font-medium text-[var(--accent-primary)]"
            >
              <RefreshCw size={13} aria-hidden />
              {t('Prøv igen nu', 'Retry now')}
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="flex items-start gap-2 px-4 pb-2 text-[11.5px] text-[var(--danger)]">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      {/* Bottom dock: tagged customer actions, tactile chips, @mention picker & composer */}
      <div className="relative border-t border-[var(--border-subtle)] bg-[var(--surface-raised)]/40 p-3">
        {selectedContactId ? (
          <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2.5 py-1.5">
            <span className="text-[11px] font-semibold text-[var(--accent-primary)]">
              @{selectedContactName || t('Kunde', 'Customer')}
            </span>
            <button
              type="button"
              disabled={pending || uploading}
              onClick={() =>
                void sendMessageText(
                  t(
                    `Flyt ${selectedContactName || 'kunden'} til booket`,
                    `Move ${selectedContactName || 'customer'} to booked`,
                  ),
                )
              }
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] min-h-11 px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              {t('Flyt til Booket', 'Move to Booked')}
            </button>
            <button
              type="button"
              disabled={pending || uploading}
              onClick={() =>
                void sendMessageText(
                  t(
                    `Gør anmeldelseslinket klar til ${selectedContactName || 'kunden'}`,
                    `Prepare the review link for ${selectedContactName || 'customer'}`,
                  ),
                )
              }
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] min-h-11 px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              {t('Gør anmeldelseslink klar', 'Prepare review link')}
            </button>
            <button
              type="button"
              disabled={pending || uploading}
              onClick={() => setQuoteScope(draft)}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] min-h-11 px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              {t('Lav tilbud', 'Build quote')}
            </button>
            <button
              type="button"
              disabled={pending || uploading}
              onClick={() => {
                setDraft(
                  t(
                    'Hjælp mig med at gøre dig bedre: gennemgå denne sag (kunde, samtale og noter) og svar konkret: 1) hvad gik godt, 2) hvad kunne du have håndteret bedre – citér den præcise vending, 3) den bedre formulering eller det spørgsmål du burde have stillet, 4) om det påvirker tilbuddet/prisen, 5) om det bør blive en fast regel (og foreslå reglen). Vær konkret og kort.',
                    'Help me make you better: review this case (customer, conversation and notes) and answer concretely: 1) what went well, 2) what could you have handled better – quote the exact turn, 3) the better wording or the question you should have asked, 4) whether it affects the quote/price, 5) whether it should become a standing rule (and propose it). Be specific and brief.',
                  ),
                );
                textareaRef.current?.focus();
              }}
              className="rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] min-h-11 px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              {t('Hjælp mig med at gøre dig bedre', 'Help me make you better')}
            </button>
            <Link
              href={`/portal/leads/${selectedContactId}`}
              className="ml-auto text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
            >
              {t('Åbn profil →', 'Open profile →')}
            </Link>
          </div>
        ) : null}

        {!selectedContactId && messages.length > 0 ? (
        <div className="dock-chip-row mb-2.5 flex flex-wrap gap-1.5">
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.96 }}
            disabled={pending || uploading}
            onClick={() =>
              void sendMessageText(
                t(
                  'Lav dagens to-do liste ud fra min pipeline',
                  "Build today's to-do list from my pipeline",
                ),
              )
            }
            className="min-h-11 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-1 text-[12px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Dagens to-do liste', "Today's to-do list")}
          </motion.button>
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.96 }}
            disabled={pending || uploading}
            onClick={() => {
              setChoosingQuoteCustomer(true);
              setDraft(curr => curr + (curr ? ' @' : '@'));
              textareaRef.current?.focus();
            }}
            className="min-h-11 rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-3 py-1 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Lav tilbud', 'Create a quote')}
          </motion.button>
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.96 }}
            disabled={pending || uploading}
            onClick={() => setDraft(t('Opdater priser eller regler: ', 'Update prices or rules: '))}
            className="min-h-11 rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-3 py-1 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Opdater priser & regler', 'Update prices & rules')}
          </motion.button>
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.96 }}
            disabled={pending || uploading}
            onClick={() => {
              setDraft(
                t(
                  'For [projekttype], spørg altid om: ',
                  'For [project type], always ask for ',
                ),
              );
              textareaRef.current?.focus();
            }}
            className="min-h-11 rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-3 py-1 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Lær tilbudsagent', 'Teach quote agent')}
          </motion.button>
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.96 }}
            disabled={pending || uploading}
            onClick={() => void sendMessageText(t('Tjek opsætningen og foreslå forbedringer', 'Check the setup and suggest improvements'))}
            className="min-h-11 rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-3 py-1 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Tjek opsætning', 'Check setup')}
          </motion.button>
          <button
            type="button"
            disabled={pending || uploading}
            onClick={() => {
              setDraft(
                t(
                  'Hjælp mig med at gøre dig bedre: gennemgå vores seneste samtale og svar konkret: 1) hvad gik godt, 2) hvad kunne du have håndteret bedre – citér den præcise vending, 3) den bedre formulering eller det spørgsmål du burde have stillet, 4) om det påvirker tilbuddet/prisen, 5) om det bør blive en fast regel (og foreslå reglen). Vær konkret og kort.',
                  'Help me make you better: review our latest conversation and answer concretely: 1) what went well, 2) what could you have handled better – quote the exact turn, 3) the better wording or the question you should have asked, 4) whether it affects the quote/price, 5) whether it should become a standing rule (and propose it). Be specific and brief.',
                ),
              );
              textareaRef.current?.focus();
            }}
            className="min-h-11 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-1 text-[12px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Hjælp mig med at gøre dig bedre', 'Help me make you better')}
          </button>
        </div>
        ) : null}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".csv,.pdf,.jpg,.jpeg,.png,.webp,.heic,.mp4,.mov,.webm"
          className="hidden"
          onChange={(event) => void handleFileUpload(event.target.files)}
        />

        {showHumanMention || mentionMatches.length > 0 ? (
          <div
            role="listbox"
            aria-label={t('Tag @human eller kunde fra pipeline', 'Tag @human or pipeline customer')}
            className="mb-2 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)]/95 shadow-xl backdrop-blur-md"
          >
            <div className="border-b border-[var(--border-subtle)] px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t('Tag @human eller kunde (@)', 'Tag @human or customer (@)')}
            </div>
            <div className="max-h-48 overflow-y-auto py-1">
              {showHumanMention ? (
                <button
                  type="button"
                  role="option"
                  aria-selected={mentionIndex % mentionCount === 0}
                  onMouseDown={e => e.preventDefault()}
                  onClick={insertHuman}
                  className="flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-[var(--surface-raised)]"
                >
                  <span className="font-semibold text-[var(--accent-primary)]">@human</span>
                  <span className="rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] text-[var(--accent-primary)]">
                    {t('Send besked til teamet', 'Message human team')}
                  </span>
                </button>
              ) : null}
              {mentionMatches.map((customer, idx) => {
                const active = idx + Number(showHumanMention) === mentionIndex % mentionCount;
                return (
                  <button
                    key={customer.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyMention(customer);
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12.5px] transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--text)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--surface-raised)]'
                    }`}
                  >
                    <span className="truncate font-medium text-[var(--text)]">
                      @{customer.full_name || t('Unavngivet kunde', 'Unnamed customer')}
                    </span>
                    <span className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                      {formatStageLabel(customer.pipeline_stage)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="flex items-end gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--panel)] p-1.5 transition-[border-color,box-shadow] focus-within:border-[var(--accent-primary)] focus-within:shadow-[0_0_0_3px_var(--focus-ring)]">
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.94 }}
            onClick={() => fileInputRef.current?.click()}
            disabled={pending || uploading}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text)] disabled:opacity-50"
            aria-label={t('Upload filer (CSV, PDF, billeder eller video)', 'Upload files (CSV, PDF, photos, or video)')}
            title={t('Upload CSV, PDF, billeder eller video', 'Upload CSV, PDF, photos, or video')}
          >
            {uploading ? (
              <Loader2 size={16} className="animate-spin" aria-hidden />
            ) : (
              <Paperclip size={16} aria-hidden />
            )}
          </motion.button>
          {voiceSupported ? (
            <button
              type="button"
              onClick={toggleVoiceInput}
              disabled={pending || uploading}
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors disabled:opacity-50 ${
                listening
                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                  : 'text-[var(--text-muted)] hover:bg-[var(--surface-raised)] hover:text-[var(--text)]'
              }`}
              aria-label={
                listening
                  ? t('Stop stemmeinput', 'Stop voice input')
                  : t('Tal i stedet for at skrive', 'Speak instead of typing')
              }
              aria-pressed={listening}
              title={
                listening
                  ? t('Lytter… tryk for at stoppe', 'Listening… tap to stop')
                  : t('Hurtig stemmenote', 'Quick voice note')
              }
            >
              {listening ? <MicOff size={16} aria-hidden /> : <Mic size={16} aria-hidden />}
            </button>
          ) : null}
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setMentionIndex(0);
            }}
            rows={1}
            placeholder={
              selectedContactId
                ? t(
                    `Skriv til AI om ${selectedContactName || 'kunden'} (eller @ for at skifte)…`,
                    `Message AI about ${selectedContactName || 'customer'} (or type @ to switch)…`,
                  )
                : t('Skriv @navn for at tagge en kunde, eller spørg din AI…', 'Type @name to tag a pipeline customer, or ask your AI…')
            }
            aria-label={t('Din besked', 'Your message')}
            className="max-h-32 min-h-[40px] min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-1.5 py-2 text-[13px] text-[var(--text)] outline-none max-sm:min-h-11 max-sm:text-[16px]"
            onKeyDown={(event) => {
              if (mentionCount > 0) {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  setMentionIndex((i) => (i + 1) % mentionCount);
                  return;
                }
                if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  setMentionIndex((i) => (i - 1 + mentionCount) % mentionCount);
                  return;
                }
                if (event.key === 'Enter' || event.key === 'Tab') {
                  event.preventDefault();
                  const index = mentionIndex % mentionCount;
                  if (showHumanMention && index === 0) return insertHuman();
                  const chosen = mentionMatches[index - Number(showHumanMention)];
                  if (chosen) applyMention(chosen);
                  return;
                }
              }
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <motion.button
            type="button"
            whileHover={canSend && !reduceMotion ? { scale: 1.04 } : undefined}
            whileTap={canSend && !reduceMotion ? { scale: 0.94 } : undefined}
            transition={springFor(reduceMotion, SPRING)}
            onClick={() => void send()}
            disabled={!canSend}
            className="btn btn-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-xl p-0 disabled:opacity-40"
            aria-label={t('Send besked', 'Send message')}
          >
            {pending ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <ArrowUp size={17} strokeWidth={2.2} aria-hidden />}
          </motion.button>
        </div>
      </div>
    </section>
  );
}
