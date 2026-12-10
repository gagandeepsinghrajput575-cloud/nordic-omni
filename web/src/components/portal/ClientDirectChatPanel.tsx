'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUp,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  ListChecks,
  Loader2,
  Paperclip,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Tag,
  UserRound,
  Video,
  WifiOff,
  X,
} from 'lucide-react';
import type { AgencyClientMessage, ChatState } from '@/contracts/schemas';
import { SPRING, SPRING_SOFT, springFor } from '@/lib/motion/springs';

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
  initialState: ChatState;
}

const clockOf = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' });
};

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
  initialState,
}: ClientDirectChatPanelProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const t = useCallback((da: string, en: string) => (isDanish ? da : en), [isDanish]);
  const [selectedContactId, setSelectedContactId] = useState<string | null>(contactId);
  const [selectedContactName, setSelectedContactName] = useState<string | null>(contactName);
  const [messages, setMessages] = useState<AgencyClientMessage[]>(initialMessages);
  const [state, setState] = useState<ChatState>(initialState);
  const [draft, setDraft] = useState(initialDraft);
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<string[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);

  const mentionMatch = draft.match(/(?:^|\s)@([^\s@]*)$/);
  const mentionQuery = mentionMatch ? mentionMatch[1].toLowerCase() : null;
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

  const applyMention = useCallback(
    (customer: PipelineCustomerOption) => {
      const displayName = (customer.full_name || t('Kunde', 'Customer')).trim();
      setDraft((curr) => curr.replace(/(^|\s)@([^\s@]*)$/, `$1@${displayName} `));
      setSelectedContactId(customer.id);
      setSelectedContactName(customer.full_name || displayName);
      setMentionIndex(0);
      window.requestAnimationFrame(() => textareaRef.current?.focus());
    },
    [t],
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

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [messages.length, thinking, reduceMotion]);

  const sendMessageText = useCallback(
    async (rawText: string) => {
      const body = rawText.trim();
      if (!body || pending || uploading) return;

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
        let resolvedContactId = selectedContactId;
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
        const response = await fetch('/api/portal/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tenantId, contactId, body }),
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
        setState(data.state);
        setMessages((current) => {
          const withoutOptimistic = current.filter((message) => message.id !== optimistic.id);
          return data.reply
            ? [...withoutOptimistic, data.message, data.reply]
            : [...withoutOptimistic, data.message];
        });
      } catch (cause) {
        setMessages((current) => current.filter((message) => message.id !== optimistic.id));
        const networkDown = typeof window !== 'undefined' && !window.navigator.onLine;
        if (networkDown || cause instanceof TypeError) {
          setIsOffline(true);
          setOfflineQueue((q) => (q.includes(body) ? q : [...q, body]));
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
    [pending, uploading, tenantId, selectedContactId, t],
  );

  const send = useCallback(() => sendMessageText(draft), [draft, sendMessageText]);

  useEffect(() => {
    if (isOffline || pending || uploading || offlineQueue.length === 0) return;
    const next = offlineQueue[0];
    if (!next) return;
    setOfflineQueue((q) => q.slice(1));
    void sendMessageText(next);
  }, [isOffline, pending, uploading, offlineQueue, sendMessageText]);

  const handleFileUpload = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0 || pending || uploading) return;

      setUploading(true);
      setThinking(true);
      setError(null);

      const formData = new FormData();
      formData.append('tenantId', tenantId);
      if (selectedContactId) formData.append('contactId', selectedContactId);
      if (draft.trim()) formData.append('note', draft.trim());

      Array.from(fileList)
        .slice(0, 5)
        .forEach((file) => {
          formData.append('files', file);
        });

      try {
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
        setState(data.state);
        setMessages((current) =>
          data.reply ? [...current, data.message, data.reply] : [...current, data.message],
        );
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : t('Filen kunne ikke uploades', 'File could not be uploaded'));
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
        setUploading(false);
        setThinking(false);
      }
    },
    [pending, uploading, tenantId, selectedContactId, draft, t],
  );

  const canSend = !pending && !uploading && draft.trim().length > 0;

  return (
    <section
      data-guide="ai-assistant"
      className={`flex flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)] shadow-sm ${
        compact ? 'h-[470px]' : 'min-h-[66vh]'
      }`}
      aria-label={t(`Samtale med ${tenantName}`, `Chat with ${tenantName}`)}
    >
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
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-muted)]">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              state.aiEnabled ? 'bg-[var(--studio-mint)]' : 'bg-[var(--studio-amber)]'
            }`}
            aria-hidden
          />
          {state.aiEnabled ? t('Live', 'Live') : t('Pause', 'Paused')}
        </span>
      </header>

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
                value={selectedContactId ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value || null;
                  const match = pipelineCustomers.find((c) => c.id === nextId);
                  setSelectedContactId(nextId);
                  setSelectedContactName(match?.full_name ?? null);
                }}
                className="h-7 max-w-[180px] rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] px-2 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent-primary)]"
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
                onClick={() => {
                  setSelectedContactId(null);
                  setSelectedContactName(null);
                }}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--panel)] hover:text-[var(--text)]"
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
        {messages.length === 0 ? (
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
                      'Analyser min pipeline og giv mig min to-do liste',
                      'Analyze my pipeline and give me my to-do list',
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
                    t('Skift timepris til 750 kr', 'Change hourly rate to 750 kr'),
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
                    <p className="whitespace-pre-wrap text-[13px] leading-relaxed">{message.body}</p>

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

        {/* Animated equalizer typing indicator */}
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
              <span className="flex h-5 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-2.5" aria-hidden>
                {[0, 1, 2, 3].map((index) => (
                  <motion.span
                    key={index}
                    className="w-0.5 rounded-full bg-[var(--accent-primary)]"
                    style={{ height: 10 }}
                    animate={
                      reduceMotion
                        ? undefined
                        : { scaleY: [0.35, 1, 0.35], opacity: [0.5, 1, 0.5] }
                    }
                    transition={{
                      duration: 0.85,
                      repeat: Infinity,
                      delay: index * 0.12,
                      ease: 'easeInOut',
                    }}
                  />
                ))}
              </span>
              <span>
                {uploading
                  ? t('Uploader og gennemgår filer…', 'Uploading and reviewing files…')
                  : t('Assistenten tænker…', 'Assistant is thinking…')}
              </span>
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
                ? `${offlineQueue.length} unsent message${offlineQueue.length === 1 ? '' : 's'} saved locally (weak/no signal).`
                : 'No signal detected — messages will queue until connection returns.'}
            </span>
          </span>
          {offlineQueue.length > 0 ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                const next = offlineQueue[0];
                if (!next) return;
                setOfflineQueue((q) => q.slice(1));
                void sendMessageText(next);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 text-[12px] font-medium text-[var(--accent-primary)]"
            >
              <RefreshCw size={13} aria-hidden />
              Retry now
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
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              {t('Flyt til Booket', 'Move to Booked')}
            </button>
            <button
              type="button"
              disabled={pending || uploading}
              onClick={() =>
                void sendMessageText(
                  t(
                    `Send anmeldelseslink til ${selectedContactName || 'kunden'}`,
                    `Send review link to ${selectedContactName || 'customer'}`,
                  ),
                )
              }
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              {t('Send anmeldelseslink', 'Send review link')}
            </button>
            <button
              type="button"
              disabled={pending || uploading}
              onClick={() => {
                setDraft(
                  t(
                    `Lav tilbud til ${selectedContactName || 'kunden'}: `,
                    `Build quote for ${selectedContactName || 'customer'}: `,
                  ),
                );
                textareaRef.current?.focus();
              }}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
            >
              {t('Lav tilbud', 'Build quote')}
            </button>
            <Link
              href={`/portal/leads/${selectedContactId}`}
              className="ml-auto text-[11px] font-medium text-[var(--accent-primary)] hover:underline"
            >
              {t('Åbn profil →', 'Open profile →')}
            </Link>
          </div>
        ) : null}

        {!selectedContactId ? (
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.96 }}
            disabled={pending || uploading}
            onClick={() =>
              void sendMessageText(
                t(
                  'Analyser min pipeline og giv mig min to-do liste',
                  'Analyze my pipeline and give me my to-do list',
                ),
              )
            }
            className="min-h-[34px] rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-1 text-[12px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Dagens to-do liste', "Today's to-do list")}
          </motion.button>
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.96 }}
            disabled={pending || uploading}
            onClick={() =>
              setDraft(
                selectedContactId
                  ? t(
                      `Lav tilbud til ${selectedContactName || 'kunden'}: `,
                      `Build quote for ${selectedContactName || 'customer'}: `,
                    )
                  : t('Lav tilbud til ', 'Create a quote for '),
              )
            }
            className="min-h-[34px] rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-3 py-1 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Lav tilbud', 'Create a quote')}
          </motion.button>
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.96 }}
            disabled={pending || uploading}
            onClick={() => setDraft(t('Opdater priser eller regler: ', 'Update prices or rules: '))}
            className="min-h-[34px] rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-3 py-1 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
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
            className="min-h-[34px] rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-3 py-1 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Lær tilbudsagent', 'Teach quote agent')}
          </motion.button>
          <motion.button
            type="button"
            whileTap={reduceMotion ? undefined : { scale: 0.96 }}
            disabled={pending || uploading}
            onClick={() => void sendMessageText('Onboarding status')}
            className="min-h-[34px] rounded-full border border-[var(--border-subtle)] bg-[var(--panel)] px-3 py-1 text-[12px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            {t('Tjek opsætning', 'Check setup')}
          </motion.button>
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

        {mentionMatches.length > 0 ? (
          <div
            role="listbox"
            aria-label={t('Tag en kunde fra pipeline', 'Tag a pipeline customer')}
            className="mb-2 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--panel)]/95 shadow-xl backdrop-blur-md"
          >
            <div className="border-b border-[var(--border-subtle)] px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {t('Tag kunde fra pipeline (@)', 'Tag customer from pipeline (@)')}
            </div>
            <div className="max-h-48 overflow-y-auto py-1">
              {mentionMatches.map((customer, idx) => {
                const active = idx === mentionIndex % mentionMatches.length;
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
            className="max-h-32 min-h-[40px] flex-1 resize-none overflow-hidden bg-transparent px-1.5 py-2 text-[13px] text-[var(--text)] outline-none"
            onKeyDown={(event) => {
              if (mentionMatches.length > 0) {
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  setMentionIndex((i) => (i + 1) % mentionMatches.length);
                  return;
                }
                if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  setMentionIndex((i) => (i - 1 + mentionMatches.length) % mentionMatches.length);
                  return;
                }
                if (event.key === 'Enter' || event.key === 'Tab') {
                  event.preventDefault();
                  const chosen = mentionMatches[mentionIndex % mentionMatches.length];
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
