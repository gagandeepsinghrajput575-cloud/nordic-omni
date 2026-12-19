'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { AlertTriangle, Loader2, Minus, RefreshCw, Sparkles } from 'lucide-react';
import type { AgencyClientMessage, ChatState } from '@/contracts/schemas';
import type { ChatThreadSummary } from '@/lib/db/client-chat';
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

/**
 * Persistent floating AI Assistant launcher on every `/portal/*` route
 * (hidden on `/portal/chat` where the full-page assistant is already open).
 * Expands into a compact chat drawer and minimizes back to a small icon.
 */
export function GlobalPortalAiDock({
  tenantId,
  tenantName,
  isDanish,
}: {
  tenantId: string;
  tenantName: string;
  isDanish: boolean;
}) {
  const pathname = usePathname();
  const effectiveDanish = useEffectiveDanish(isDanish);
  const [open, setOpen] = useState(false);
  const [hasOpened, setHasOpened] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [messages, setMessages] = useState<AgencyClientMessage[]>([]);
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [chatState, setChatState] = useState<ChatState>(() => DEFAULT_CHAT_STATE(tenantId));
  const abortRef = useRef<AbortController | null>(null);
  const autoOpened = useRef(false);

  const loadWorkspaceChat = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({ tenantId, limit: '100' });
      const res = await fetch(`/api/portal/chat?${params.toString()}`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(
          effectiveDanish
            ? 'Assistenten kunne ikke indlæses. Prøv igen.'
            : 'Could not load the Assistant. Please try again.',
        );
      }
      const data = (await res.json()) as {
        messages?: AgencyClientMessage[];
        state?: ChatState;
        threads?: ChatThreadSummary[];
      };
      if (controller.signal.aborted) return;
      const nextThreads = Array.isArray(data.threads) ? data.threads : [];
      setThreads(nextThreads);
      setChatState(data.state ?? DEFAULT_CHAT_STATE(tenantId));

      if (nextThreads[0]?.id) {
        const threadParams = new URLSearchParams({
          tenantId,
          threadId: nextThreads[0].id,
          limit: '100',
        });
        const threadRes = await fetch(`/api/portal/chat?${threadParams.toString()}`, {
          method: 'GET',
          signal: controller.signal,
        });
        if (threadRes.ok) {
          const threadData = (await threadRes.json()) as { messages?: AgencyClientMessage[] };
          if (!controller.signal.aborted) {
            setMessages(Array.isArray(threadData.messages) ? threadData.messages : []);
          }
        }
      } else {
        setMessages(Array.isArray(data.messages) ? data.messages : []);
      }
      setLoaded(true);
    } catch (cause) {
      if (controller.signal.aborted) return;
      // An auto-opened drawer that cannot load is worse than no drawer.
      if (autoOpened.current) setOpen(false);
      setLoadError(
        cause instanceof Error
          ? cause.message
          : effectiveDanish
            ? 'Assistenten kunne ikke indlæses. Prøv igen.'
            : 'Could not load the Assistant. Please try again.',
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [tenantId, effectiveDanish]);

  const label = effectiveDanish ? 'Åbn AI-assistent' : 'Open AI Assistant';

  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const lastPath = useRef(pathname);
  // Close on navigation only - never on mount, or the auto-open below is
  // immediately undone (React also double-invokes effects in development).
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    setOpen(false);
  }, [pathname]);
  useEffect(() => { if (open) closeButton.current?.focus(); }, [open]);

  const handleOpen = useCallback(() => {
    setHasOpened(true);
    setOpen(true);
    if (!loaded && !loading) {
      void loadWorkspaceChat();
    }
  }, [loaded, loading, loadWorkspaceChat]);

  useEffect(() => {
    if (pathname?.startsWith('/portal/chat')) return;
    const onEnterDemo = () => {
      setOpen(false);
    };
    const onExitDemo = () => {
      handleOpen();
    };
    window.addEventListener('scalix:demo-mode-enter', onEnterDemo);
    window.addEventListener('scalix:demo-mode-exit', onExitDemo);
    return () => {
      window.removeEventListener('scalix:demo-mode-enter', onEnterDemo);
      window.removeEventListener('scalix:demo-mode-exit', onExitDemo);
    };
  }, [handleOpen, pathname]);

  // Auto-engage once per session: a client opening the app should be met by a
  // question, not by a button. Skipped on the full-page assistant, when the
  // guide is already open, and after the first auto-open in this session.
  useEffect(() => {
    if (pathname?.startsWith('/portal/chat')) return;
    if (autoOpened.current) return;
    if (sessionStorage.getItem('omni-ai-dock-auto') === '1') return;
    if (document.getElementById('portal-guide-dock')?.childElementCount) return;
    autoOpened.current = true;
    sessionStorage.setItem('omni-ai-dock-auto', '1');
    handleOpen();
  }, [handleOpen, pathname]);

  // Keep the drawer above the on-screen keyboard on phones.
  const [keyboardInset, setKeyboardInset] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = window.innerHeight - vv.height - vv.offsetTop;
      setKeyboardInset(inset > 120 ? Math.round(inset) : 0);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  if (pathname?.startsWith('/portal/chat')) return null;

  return (
    <>
      {!open ? (
        <button
          type="button"
          ref={launcher}
          onClick={handleOpen}
          aria-label={label}
          title={label}
          className="max-xl:[body:has(#portal-guide-dock:not(:empty))_&]:hidden fixed bottom-5 right-5 z-40 inline-flex h-14 w-14 items-center justify-center rounded-full border border-[var(--accent-line)] bg-[var(--accent-primary)] text-white shadow-lg transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          style={{ bottom: keyboardInset ? keyboardInset + 20 : 'calc(max(var(--portal-tabbar-h, 0px), env(safe-area-inset-bottom)) + 16px)' }}
        >
          <Sparkles size={24} strokeWidth={1.85} aria-hidden />
        </button>
      ) : null}

      {hasOpened ? (
        <div
          role="dialog"
          aria-modal="false"
          aria-label={effectiveDanish ? 'AI-assistent' : 'AI Assistant'}
          aria-hidden={!open}
          className={`fixed inset-x-0 bottom-0 z-50 w-full max-w-none overflow-y-auto pb-[env(safe-area-inset-bottom)] shadow-2xl max-h-[calc(100dvh-0.5rem)] max-lg:!bottom-[var(--portal-tabbar-h)] max-lg:max-h-[calc(100dvh-var(--portal-tabbar-h)-0.5rem)] sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[calc(100vw-2rem)] sm:max-w-md sm:max-h-[calc(100dvh-2.5rem)] sm:pb-0 ${
            open ? 'block' : 'hidden'
          }`}
          style={{
            ...(keyboardInset
              ? { bottom: keyboardInset + 12, maxHeight: `calc(100dvh - ${keyboardInset + 24}px)`, '--dock-avail': `calc(100dvh - ${keyboardInset + 112}px)` }
              : {}),
          } as CSSProperties}
        >
          <div className="relative">
            <button
              type="button"
              ref={closeButton}
              onClick={() => { setOpen(false); requestAnimationFrame(() => launcher.current?.focus()); }}
              aria-label={effectiveDanish ? 'Minimer AI-assistent' : 'Minimize AI Assistant'}
              title={effectiveDanish ? 'Minimer' : 'Minimize'}
              className="ml-auto mb-1 mr-2 flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] text-[var(--text-muted)] transition-colors hover:text-[var(--text)] sm:mr-0"
            >
              <Minus size={14} />
            </button>

            {loaded ? (
              <LazyClientDirectChatPanel
                key={`global:${tenantId}`}
                compact
                tenantId={tenantId}
                tenantName={tenantName}
                isDanish={effectiveDanish}
                initialMessages={messages}
                initialThreads={threads}
                initialThreadId={threads[0]?.id ?? null}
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
                      onClick={() => void loadWorkspaceChat()}
                      className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 text-sm font-medium text-[var(--accent-primary)]"
                    >
                      <RefreshCw size={14} aria-hidden />
                      {effectiveDanish ? 'Prøv igen' : 'Try again'}
                    </button>
                  </>
                ) : (
                  <>
                    <Loader2 size={20} className="animate-spin text-[var(--accent-primary)]" aria-hidden />
                    <p className="text-sm text-[var(--text-secondary)]">
                      {effectiveDanish ? 'Indlæser AI-assistent…' : 'Loading AI Assistant…'}
                    </p>
                  </>
                )}
              </section>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
