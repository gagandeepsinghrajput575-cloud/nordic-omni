'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  RefreshCw,
  Send,
  Sparkles,
  Store,
  UserRound,
  Video,
  WifiOff,
} from 'lucide-react';
import type { AgencyClientMessage, ChatState } from '@/contracts/schemas';

interface ClientDirectChatPanelProps {
  tenantId: string;
  tenantName: string;
  contactId?: string | null;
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
 * The client's own conversation with their agency.
 *
 * Mobile-first: full-width bubbles, 44px minimum tap targets, and the composer
 * pinned to the bottom of the card so it stays reachable with a thumb.
 *
 * The client never sees a send control that posts as anyone but themselves —
 * the server stamps the role, and this UI has no concept of another actor.
 */
export function ClientDirectChatPanel({
  tenantId,
  tenantName,
  contactId = null,
  initialMessages,
  initialState,
}: ClientDirectChatPanelProps) {
  const reduceMotion = useReducedMotion();
  const [messages, setMessages] = useState<AgencyClientMessage[]>(initialMessages);
  const [state, setState] = useState<ChatState>(initialState);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<string[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
        const response = await fetch('/api/portal/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tenantId, contactId, body }),
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as { error?: string };
          throw new Error(payload.error ?? 'Beskeden kunne ikke sendes');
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
          setError(cause instanceof Error ? cause.message : 'Beskeden kunne ikke sendes');
        }
      } finally {
        setPending(false);
        setThinking(false);
      }
    },
    [pending, uploading, tenantId, contactId],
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
      if (contactId) formData.append('contactId', contactId);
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
          throw new Error(payload.error ?? 'Filen kunne ikke uploades');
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
        setError(cause instanceof Error ? cause.message : 'Filen kunne ikke uploades');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
        setUploading(false);
        setThinking(false);
      }
    },
    [pending, uploading, tenantId, contactId, draft],
  );

  return (
    <section
      className="flex min-h-[60vh] flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-raised)]"
      aria-label={`Samtale med ${tenantName}`}
    >
      <header className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Store size={16} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold">{tenantName}</p>
            <p className="text-[10.5px] text-[var(--text-muted)]">
              {state.aiEnabled ? 'Assistenten svarer med det samme' : 'En medarbejder svarer dig'}
            </p>
          </div>
        </div>
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${
            state.aiEnabled ? 'bg-[var(--studio-mint)]' : 'bg-[var(--studio-amber)]'
          }`}
          aria-hidden
        />
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto px-3 py-4">
        {messages.length === 0 ? (
          <p className="px-3 py-10 text-center text-[12.5px] text-[var(--text-muted)]">
            Skriv din første besked, klik &ldquo;Start onboarding&rdquo;, eller upload prisliste (CSV/PDF), billeder eller video.
          </p>
        ) : (
          messages.map((message) => {
            const mine = message.senderRole === 'client';
            const isCopilot = message.senderRole === 'ai_copilot';
            const attachments = Array.isArray(message.attachments) ? message.attachments : [];

            return (
              <motion.div
                key={message.id}
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.18 }}
                className={`flex gap-2 ${mine ? 'justify-end' : 'justify-start'}`}
              >
                {!mine ? (
                  <span
                    className={`mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                      isCopilot
                        ? 'bg-[color-mix(in_srgb,var(--accent-secondary)_20%,transparent)]'
                        : 'bg-[color-mix(in_srgb,var(--accent-primary)_20%,transparent)]'
                    }`}
                    aria-hidden
                  >
                    {isCopilot ? <Sparkles size={12} /> : <UserRound size={12} />}
                  </span>
                ) : null}
                <div
                  className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 ${
                    mine
                      ? 'rounded-br-md border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--text)]'
                      : 'rounded-bl-md border border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--text)]'
                  }`}
                >
                  {!mine ? (
                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--text-muted)]">
                      {isCopilot ? 'Assistent' : 'Team'}
                    </p>
                  ) : null}
                  <p className="whitespace-pre-wrap text-[13px] leading-relaxed">{message.body}</p>

                  {attachments.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {attachments.map((att, index) => {
                        const name = typeof att.name === 'string' ? att.name : 'Vedhæftning';
                        const type = typeof att.type === 'string' ? att.type : 'document';
                        const url = typeof att.url === 'string' ? att.url : '';
                        const chipClass =
                          'inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-raised)] px-2.5 py-1 text-[11px] text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]';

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

                  <p className="mt-1 text-right text-[10px] text-[var(--text-muted)]">
                    {clockOf(message.createdAt)}
                  </p>
                </div>
              </motion.div>
            );
          })
        )}

        {thinking ? (
          <div className="flex items-center gap-2 px-1 text-[11.5px] text-[var(--text-muted)]" role="status">
            <span className="flex gap-1" aria-hidden>
              {[0, 1, 2].map((index) => (
                <motion.span
                  key={index}
                  className="h-1.5 w-1.5 rounded-full bg-[var(--accent-secondary)]"
                  animate={reduceMotion ? undefined : { opacity: [0.3, 1, 0.3] }}
                  transition={{ duration: 1.1, repeat: Infinity, delay: index * 0.15 }}
                />
              ))}
            </span>
            {uploading ? 'Uploader og gennemgår filer…' : 'Assistenten skriver…'}
          </div>
        ) : null}
        <div ref={endRef} />
      </div>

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
              className="inline-flex min-h-[48px] items-center gap-1.5 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 text-[12px] font-medium text-[var(--accent-primary)]"
            >
              <RefreshCw size={13} aria-hidden />
              Retry now
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="flex items-start gap-2 px-4 pb-1 text-[11.5px] text-[var(--danger)]">
          <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
          {error}
        </p>
      ) : null}

      <div className="border-t border-[var(--border-subtle)] p-3">
        <div className="mb-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={pending || uploading}
            onClick={() => setDraft('Lav tilbud til ')}
            className="min-h-[34px] rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-1 text-[11.5px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            Byg tilbud
          </button>
          <button
            type="button"
            disabled={pending || uploading}
            onClick={() => setDraft('Brug dette: ')}
            className="min-h-[34px] rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-1 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            Gem i regelbog
          </button>
          <button
            type="button"
            disabled={pending || uploading}
            onClick={() => void sendMessageText('Vis min bog')}
            className="min-h-[34px] rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-1 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            Vis regelbog
          </button>
          <button
            type="button"
            disabled={pending || uploading}
            onClick={() => void sendMessageText('Start onboarding')}
            className="min-h-[34px] rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-1 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            Start onboarding
          </button>
          <button
            type="button"
            disabled={pending || uploading}
            onClick={() => void sendMessageText('Onboarding status')}
            className="min-h-[34px] rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-1 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)] disabled:opacity-50"
          >
            Onboarding status
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".csv,.pdf,.jpg,.jpeg,.png,.webp,.heic,.mp4,.mov,.webm"
          className="hidden"
          onChange={(event) => void handleFileUpload(event.target.files)}
        />

        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={pending || uploading}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--text-muted)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--text)] disabled:opacity-50"
            aria-label="Upload filer (CSV, PDF, billeder eller video)"
            title="Upload CSV, PDF, billeder eller video"
          >
            {uploading ? (
              <Loader2 size={16} className="animate-spin" aria-hidden />
            ) : (
              <Paperclip size={16} aria-hidden />
            )}
          </button>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={1}
            placeholder="Skriv en besked eller fortæl om dine priser, tider og områder…"
            aria-label="Din besked"
            className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--input)] px-3 py-2.5 text-[13px] text-[var(--text)] outline-none transition-[border-color,box-shadow] focus:border-[var(--accent-primary)] focus:shadow-[0_0_0_3px_var(--focus-ring)]"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <button
            type="button"
            onClick={() => void send()}
            disabled={pending || uploading || draft.trim().length === 0}
            className="btn btn-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-xl p-0 disabled:opacity-50"
            aria-label="Send besked"
          >
            {pending ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Send size={16} aria-hidden />}
          </button>
        </div>
      </div>
    </section>
  );
}
