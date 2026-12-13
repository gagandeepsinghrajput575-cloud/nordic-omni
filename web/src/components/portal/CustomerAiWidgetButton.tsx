'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, RefreshCw, Sparkles, X } from 'lucide-react';
import type { AgencyClientMessage, ChatState } from '@/contracts/schemas';
import { useEffectiveDanish } from '@/lib/i18n/LocaleContext';

const LazyClientDirectChatPanel = dynamic(
  () => import('@/components/portal/ClientDirectChatPanel').then((mod) => mod.ClientDirectChatPanel),
  { ssr: false },
);

const DEFAULT_CHAT_STATE = (tenantId: string): ChatState => ({
  tenantId,
  aiEnabled: true,
  pausedReason: null,
  updatedAt: new Date(0).toISOString(),
});

export function CustomerAiWidgetButton({
  tenantId,
  tenantName,
  contactId,
  contactName,
  isDanish,
  initialMessages,
  initialState,
}: {
  tenantId: string;
  tenantName: string;
  contactId: string;
  contactName: string;
  isDanish: boolean;
  initialMessages?: AgencyClientMessage[];
  initialState?: ChatState;
}) {
  const effectiveDanish = useEffectiveDanish(isDanish);
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(initialMessages && initialState));
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [messages, setMessages] = useState<AgencyClientMessage[]>(initialMessages ?? []);
  const [chatState, setChatState] = useState<ChatState>(() => initialState ?? DEFAULT_CHAT_STATE(tenantId));
  const abortRef = useRef<AbortController | null>(null);

  const label = effectiveDanish ? `Tal med AI om ${contactName}` : `Talk to AI about ${contactName}`;

  const loadThread = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setLoadError(null);

    try {
      const params = new URLSearchParams({
        tenantId,
        contactId,
        limit: '50',
      });
      const response = await fetch(`/api/portal/chat?${params.toString()}`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(
          effectiveDanish
            ? 'Assistenten kunne ikke indlæses. Prøv igen.'
            : 'Could not load the Assistant. Please try again.',
        );
      }
      const data = (await response.json()) as {
        messages?: AgencyClientMessage[];
        state?: ChatState;
      };
      if (controller.signal.aborted) return;
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      setChatState(data.state ?? DEFAULT_CHAT_STATE(tenantId));
      setLoaded(true);
    } catch (cause) {
      if (controller.signal.aborted) return;
      setLoadError(
        cause instanceof Error
          ? cause.message
          : effectiveDanish
            ? 'Assistenten kunne ikke indlæses. Prøv igen.'
            : 'Could not load the Assistant. Please try again.',
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [tenantId, contactId, effectiveDanish]);

  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setOpen(false);
    setHasOpened(false);
    setLoaded(Boolean(initialMessages && initialState));
    setLoading(false);
    setLoadError(null);
    setMessages(initialMessages ?? []);
    setChatState(initialState ?? DEFAULT_CHAT_STATE(tenantId));
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [tenantId, contactId]);

  const handleOpen = () => {
    setHasOpened(true);
    setOpen(true);
    if (!loaded && !loading) {
      void loadThread();
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        aria-label={label}
        aria-expanded={open}
        title={label}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] px-3 text-sm font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)]"
      >
        <Sparkles size={15} strokeWidth={1.8} aria-hidden />
        {effectiveDanish ? 'Spørg AI om kunden' : 'Ask AI about this lead'}
      </button>

      {hasOpened && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="dialog"
              aria-modal="false"
              aria-label={label}
              aria-hidden={!open}
              className={`fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-md shadow-2xl ${
                open ? 'block' : 'hidden'
              }`}
            >
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={effectiveDanish ? 'Luk chatvindue' : 'Close chat widget'}
                  className="absolute right-3 top-3 z-10 inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                >
                  <X size={14} />
                </button>

                {loaded ? (
                  <LazyClientDirectChatPanel
                    key={`${tenantId}:${contactId}`}
                    compact
                    tenantId={tenantId}
                    tenantName={tenantName}
                    contactId={contactId}
                    contactName={contactName}
                    isDanish={effectiveDanish}
                    initialMessages={messages}
                    initialState={chatState}
                  />
                ) : (
                  <section
                    aria-label={label}
                    role={loadError ? 'alert' : 'status'}
                    aria-busy={!loadError}
                    className="flex h-[470px] flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6 text-center shadow-sm"
                  >
                    {loadError ? (
                      <>
                        <AlertTriangle size={20} className="text-[var(--danger)]" aria-hidden />
                        <p className="text-sm text-[var(--text)]">{loadError}</p>
                        <button
                          type="button"
                          onClick={() => void loadThread()}
                          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 text-sm font-medium text-[var(--accent-primary)]"
                        >
                          <RefreshCw size={14} aria-hidden />
                          {effectiveDanish ? 'Prøv igen' : 'Try again'}
                        </button>
                      </>
                    ) : (
                      <>
                        <Loader2 size={20} className="animate-spin text-[var(--accent-primary)]" aria-hidden />
                        <p className="text-sm font-medium text-[var(--text)]">
                          {effectiveDanish ? `Åbner AI-assistent for ${contactName}…` : `Opening AI Assistant for ${contactName}…`}
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {effectiveDanish
                            ? 'Privat assistent — skriver ikke direkte til kunden.'
                            : 'Private assistant — does not message the customer directly.'}
                        </p>
                      </>
                    )}
                  </section>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
