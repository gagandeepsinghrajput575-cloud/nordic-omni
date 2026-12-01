'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Check,
  Command,
  Copy,
  ExternalLink,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type { AgencyCommandResponse } from '@/lib/agency/command-engine';

interface AgencyCommandCenterProps {
  mode: 'inline' | 'modal';
  defaultSlug?: string;
}

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const QUICK_CHIPS = [
  { label: 'Portfolio Pulse', command: '/stats' },
  { label: 'Open Emergencies', command: '/emergencies' },
  { label: 'Spin Up Client', command: '/new Nordisk VVS ApS owner "Søren Holm" phone +4522334455 email soren@nordiskvvs.dk' },
  { label: 'Create Demo Lead', command: '/lead dansk-byg Henrik Demo +4520112233 utæt tagrende' },
  { label: 'Switch Hybrid Mode', command: '/mode dansk-byg hybrid phone +4520112233' },
  { label: 'Pause Client', command: '/pause dansk-byg' },
  { label: 'Update Greeting', command: '/greeting dansk-byg Hej, du har ringet til Dansk Byg. Hvordan kan vi hjælpe?' },
  { label: 'Append Prompt Rule', command: '/prompt dansk-byg Vi reparerer ikke hvidevarer.' },
] as const;

export function AgencyCommandCenter({ mode, defaultSlug }: AgencyCommandCenterProps) {
  const router = useRouter();
  const [open, setOpen] = useState(mode === 'inline');
  const [command, setCommand] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [result, setResult] = useState<AgencyCommandResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<SpeechRecLike | null>(null);

  useEffect(() => {
    if (mode !== 'modal') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((prev) => !prev);
      } else if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode]);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // Ignore cleanup stop errors
      }
    };
  }, []);

  const execute = useCallback(
    async (raw: string, confirmed = false) => {
      const trimmed = raw.trim();
      if (!trimmed || busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch('/api/agency/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ command: trimmed, confirmed }),
        });
        const payload = (await res.json()) as AgencyCommandResponse & { error?: string };
        if (!res.ok) {
          setError(payload.error || 'Command failed');
          return;
        }
        setResult(payload);
        if (payload.ok && payload.action.startsWith('tenant.')) {
          router.refresh();
        }
      } catch {
        setError('Could not reach the Agency Command Engine.');
      } finally {
        setBusy(false);
      }
    },
    [busy, router],
  );

  const toggleVoice = useCallback(() => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Voice input is not supported in this browser. Type your command instead.');
      return;
    }
    setError(null);
    const rec = new SpeechRec();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
      if (transcript) {
        setCommand(transcript);
        void execute(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }, [execute, listening]);

  const copyText = useCallback(async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedValue(value);
      window.setTimeout(() => setCopiedValue((cur) => (cur === value ? null : cur)), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }, []);

  const panel = (
    <div
      className="card overflow-hidden border border-[var(--border-control)] bg-[var(--panel)] p-4 sm:p-5"
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2">
          <span className="dot-live" />
          <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--accent-primary)]">
            Personal Agency AI
          </span>
          <span className="pill font-mono text-[10px]">RLS Verified</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
            <Command size={11} /> K
          </span>
          {mode === 'modal' ? (
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="btn btn-ghost btn-sm"
              aria-label="Close agency command center"
            >
              <X size={15} />
            </button>
          ) : null}
        </div>
      </div>

      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void execute(command);
        }}
      >
        <div className="relative flex-1">
          <input
            ref={inputRef}
            className="input pr-10 font-mono text-[12.5px]"
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            placeholder={
              defaultSlug
                ? `Say or type: /new Nordisk VVS ApS · /mode ${defaultSlug} hybrid · /stats`
                : 'Say or type: /new Nordisk VVS ApS · /stats · /mode <slug> hybrid · /notice all ...'
            }
            aria-label="Agency AI command input"
          />
          <button
            type="button"
            onClick={toggleVoice}
            className={`absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 transition-colors ${
              listening
                ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
            aria-label={listening ? 'Stop voice dictation' : 'Speak a command'}
            title={listening ? 'Listening... click to stop' : 'Speak a command'}
          >
            {listening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
        </div>
        <button
          type="submit"
          className="btn btn-primary btn-sm shrink-0"
          disabled={busy || !command.trim()}
        >
          {busy ? 'Running…' : 'Execute'}
          <Send size={13} />
        </button>
      </form>

      {/* Quick-Action Chips */}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip.label}
            type="button"
            className="quick-action"
            onClick={() => {
              const nextCmd =
                defaultSlug && chip.command.includes('dansk-byg')
                  ? chip.command.replace('dansk-byg', defaultSlug)
                  : chip.command;
              setCommand(nextCmd);
              if (chip.command === '/stats' || chip.command === '/emergencies') {
                void execute(nextCmd);
              } else {
                inputRef.current?.focus();
              }
            }}
          >
            <Sparkles size={11} className="text-[var(--accent-primary)]" />
            {chip.label}
          </button>
        ))}
      </div>

      {error ? (
        <div className="notice notice-danger mt-3 text-[12.5px]">{error}</div>
      ) : null}

      {/* Polymorphic Result Card */}
      {result ? (
        <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[14px] font-semibold text-[var(--text-primary)]">{result.card.title}</p>
              {result.card.subtitle ? (
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">{result.card.subtitle}</p>
              ) : null}
            </div>
            <span className="pill font-mono text-[10px]">{result.action}</span>
          </div>

          {result.card.metrics && result.card.metrics.length > 0 ? (
            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {result.card.metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] p-2.5"
                >
                  <dt className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--text-muted)]">
                    {m.label}
                  </dt>
                  <dd className="num mt-1 font-mono text-[15px] font-semibold text-[var(--text-primary)]">
                    {m.value}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}

          {result.card.details && result.card.details.length > 0 ? (
            <div className="mt-3 space-y-1.5">
              {result.card.details.map((row) => (
                <div
                  key={`${row.label}-${row.value}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] px-3 py-2 text-[12px]"
                >
                  <span className="text-[var(--text-muted)] shrink-0">{row.label}</span>
                  <code className="truncate font-mono text-[11.5px] text-[var(--text-primary)]">
                    {row.value}
                  </code>
                  {row.copyable ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm shrink-0"
                      onClick={() => void copyText(row.value)}
                      aria-label={`Copy ${row.label}`}
                    >
                      {copiedValue === row.value ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {result.card.kind === 'confirm' && result.card.confirmCommand ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--warning-line)] bg-[var(--warning-soft)] p-3">
              <div className="flex items-center gap-2 text-[12px] text-[var(--warning)]">
                <ShieldAlert size={15} />
                <span>Confirm agency-wide change across {result.card.affectedCount ?? 'all'} workspaces</span>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => void execute(result.card.confirmCommand!, true)}
              >
                Confirm & Publish
              </button>
            </div>
          ) : null}

          {result.card.links && result.card.links.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {result.card.links.map((link) =>
                link.external ? (
                  <a
                    key={link.href}
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-sm"
                  >
                    {link.label}
                    <ExternalLink size={12} />
                  </a>
                ) : (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="btn btn-sm"
                    onClick={() => {
                      if (mode === 'modal') setOpen(false);
                    }}
                  >
                    {link.label}
                    <ArrowRight size={12} />
                  </Link>
                ),
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  if (mode === 'inline') {
    return panel;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn btn-sm"
        aria-label="Open Agency AI Command Center (Cmd+K)"
      >
        <Sparkles size={13} className="text-[var(--accent-primary)]" />
        <span className="hidden sm:inline">AI Command</span>
        <kbd className="font-mono text-[10px] text-[var(--text-muted)]">⌘K</kbd>
      </button>

      {open ? (
        <div
          className="overlay-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Agency Owner Personal AI Command Center"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="w-full max-w-2xl">{panel}</div>
        </div>
      ) : null}
    </>
  );
}
