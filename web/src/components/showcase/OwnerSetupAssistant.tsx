'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Mic, MicOff, Send, ShieldCheck, Sparkles } from 'lucide-react';
import { GLASS_CARD_STYLE, GLASS_SUBTLE_STYLE } from '@/components/portal/TheaterPrimitives';
import {
  advanceOwnerAssistant,
  createInitialDossier,
  getTurnPromptAndChips,
  type OwnerAssistantDossier,
  type OwnerAssistantTurn,
} from '@/lib/showcase/owner-assistant-engine';

interface OwnerSetupAssistantProps {
  workspaceSlug: string;
  companyName: string;
  language: 'da' | 'en';
}

interface ChatEntry {
  id: string;
  role: 'assistant' | 'owner';
  text: string;
}

type SpeechRecognitionCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function makeId(): string {
  return `oa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function OwnerSetupAssistant({
  workspaceSlug,
  companyName,
  language,
}: OwnerSetupAssistantProps) {
  const [turn, setTurn] = useState<OwnerAssistantTurn>('opener');
  const [dossier, setDossier] = useState<OwnerAssistantDossier>(() => createInitialDossier());
  const initialPrompt = getTurnPromptAndChips('opener', companyName, createInitialDossier());

  const [messages, setMessages] = useState<ChatEntry[]>([
    { id: 'oa_init', role: 'assistant', text: initialPrompt.text },
  ]);
  const [chips, setChips] = useState<string[]>(initialPrompt.chips);
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);

  const [prospectName, setProspectName] = useState('');
  const [preferredChannel, setPreferredChannel] = useState<'sms' | 'call' | 'email'>('sms');
  const [contactValue, setContactValue] = useState('');
  const [preferredTimeWindow, setPreferredTimeWindow] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, turn, submittedRef]);

  const handleSend = useCallback(
    (raw: string) => {
      const text = raw.trim();
      if (!text) return;

      const reply = advanceOwnerAssistant(turn, text, companyName, dossier);
      setMessages((prev) => [
        ...prev,
        { id: makeId(), role: 'owner', text },
        { id: makeId(), role: 'assistant', text: reply.text },
      ]);
      setTurn(reply.nextTurn);
      setChips(reply.chips);
      setDossier(reply.dossier);
      if (reply.dossier.requestCall) setPreferredChannel('call');
      setInput('');
    },
    [companyName, dossier, turn],
  );

  const toggleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) return;

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const recognition = new Ctor();
    recognition.lang = language === 'da' ? 'da-DK' : 'en-GB';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript?.trim();
      if (transcript) {
        handleSend(transcript);
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const submitToGagan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contactValue.trim().length < 4 || submitting) return;
    setSubmitting(true);
    setSubmitError(null);

    const summary = [
      dossier.requestCall ? `${companyName} requested a call; no price accepted.` : `${companyName} owner setup (${dossier.proposedPriceDkk} DKK/mo${dossier.negotiated ? ', starter-floor negotiated' : ''}).`,
      dossier.daytimeHandling ? `Daytime: ${dossier.daytimeHandling}.` : null,
      dossier.afterHoursHandling ? `After 16:00: ${dossier.afterHoursHandling}.` : null,
      dossier.visitFilterRule ? `Filter: ${dossier.visitFilterRule}.` : null,
      dossier.quoteVolumeAndInput ? `Quotes/Admin: ${dossier.quoteVolumeAndInput}.` : null,
      dossier.typicalJobValue ? `Typical job: ${dossier.typicalJobValue}.` : null,
    ]
      .filter(Boolean)
      .join(' ');

    try {
      const res = await fetch('/api/showcases/pricing-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceSlug,
          prospectName: prospectName.trim() || null,
          preferredChannel,
          contactValue: contactValue.trim(),
          preferredTimeWindow: preferredTimeWindow.trim() || null,
          proposedPriceDkk: dossier.proposedPriceDkk,
          negotiated: dossier.negotiated,
          modules: [
            'ai_receptionist',
            'owner_phone_app_toggle',
            'vat_quote_builder',
            'gbp_and_google_reviews',
          ],
          summary,
          dossier,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        reviewId?: string;
        error?: string;
      };

      if (!res.ok || !payload.ok || !payload.reviewId) {
        setSubmitError(
          payload.error ||
            'Could not save your setup dossier right now. Please retry in a moment.',
        );
        return;
      }

      const refCode = payload.reviewId.slice(0, 8).toUpperCase();
      setSubmittedRef(refCode);
      setTurn('submitted');
      setChips([]);
      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: 'assistant',
          text: dossier.requestCall ? `Saved — your request for a call is in Gagan's review queue (Ref ${refCode}).` : `Saved — your ${companyName} setup at ${dossier.proposedPriceDkk.toLocaleString('en-US')} DKK/month is now in Gagan's agency review queue (Ref ${refCode}). Once Gagan reviews it, he can follow up via ${preferredChannel.toUpperCase()}.`,
        },
      ]);
    } catch {
      setSubmitError(
        'Could not confirm whether the request was saved. Please check your connection before retrying.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Your 24/7 Owner Assistant"
      style={GLASS_CARD_STYLE}
      className="mt-8 overflow-hidden rounded-3xl border border-[var(--line)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--el-line)] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]">
            <Sparkles size={15} aria-hidden />
          </span>
          <div>
            <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
              Your 24/7 Owner Assistant
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)]">
              Ask any question by voice or tap below to map {companyName}&apos;s exact setup
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-1 font-mono text-[10.5px] text-[var(--text-secondary)]">
          <ShieldCheck size={12} className="text-[var(--accent-primary)]" aria-hidden />
          Owner side · Private setup
        </span>
      </div>

      <div
        ref={scrollRef}
        className="max-h-[300px] space-y-3 overflow-y-auto px-5 py-4"
      >
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.role === 'owner' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-[13px] leading-relaxed ${
                msg.role === 'owner'
                  ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] border border-[var(--accent-line)]'
                  : 'border border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--text-secondary)]'
              }`}
            >
              {msg.text}
            </div>
          </div>
        ))}
      </div>

      {chips.length > 0 && turn !== 'contact_capture' ? (
        <div className="flex flex-wrap gap-2 border-t border-[var(--el-line)] px-5 py-3">
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => handleSend(chip)}
              className="min-h-[38px] rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)]"
            >
              {chip}
            </button>
          ))}
        </div>
      ) : null}

      {turn === 'contact_capture' && !submittedRef ? (
        <form
          onSubmit={submitToGagan}
          style={GLASS_SUBTLE_STYLE}
          className="space-y-3 border-t border-[var(--el-line)] p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12.5px] font-semibold text-[var(--text-primary)]">
              {preferredChannel === 'call'
                ? 'Request a quick 5-min call with Gagan (no purchase commitment)'
                : `Send ${dossier.proposedPriceDkk.toLocaleString('en-US')} DKK/mo setup to Gagan for approval`}
            </p>
            <div className="flex gap-1.5">
              {(['sms', 'email', 'call'] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setPreferredChannel(ch)}
                  className={`min-h-[34px] rounded-lg border px-3 text-[11.5px] font-medium uppercase transition-colors ${
                    preferredChannel === ch
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--text-muted)]'
                  }`}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              className="input"
              value={prospectName}
              onChange={(e) => setProspectName(e.target.value)}
              placeholder="Your name (optional)"
              autoComplete="name"
            />
            <input
              className="input"
              required
              value={contactValue}
              onChange={(e) => setContactValue(e.target.value)}
              placeholder={
                preferredChannel === 'email' ? 'you@company.dk' : '+45 20 00 00 00'
              }
              type={preferredChannel === 'email' ? 'email' : 'tel'}
            />
          </div>

          {preferredChannel === 'call' ? (
            <input
              className="input"
              value={preferredTimeWindow}
              onChange={(e) => setPreferredTimeWindow(e.target.value)}
              placeholder="Best time for a quick 5-min call (e.g., today after 16:00)"
            />
          ) : null}

          {submitError ? (
            <p className="text-[12px] text-[var(--el-rose)]" role="alert">
              {submitError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={submitting || contactValue.trim().length < 4}
            className="btn btn-accent min-h-[44px] w-full"
          >
            {submitting
              ? 'Saving for Gagan…'
              : preferredChannel === 'call'
                ? 'Send call request to Gagan'
                : `Save ${dossier.proposedPriceDkk.toLocaleString('en-US')} DKK/mo setup for Gagan's review`}
          </button>
        </form>
      ) : null}

      {submittedRef ? (
        <div className="flex items-center gap-2.5 border-t border-[var(--el-line)] bg-[var(--surface-raised)] px-5 py-3.5 text-[12.5px] text-[var(--text-primary)]">
          <CheckCircle2 size={16} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
          <span>
            Saved in Gagan&apos;s agency review queue (Ref <strong className="font-mono">{submittedRef}</strong>) · Offline B2B invoice &amp; Skydo details follow after approval.
          </span>
        </div>
      ) : null}

      <div className="flex items-center gap-2 border-t border-[var(--el-line)] p-3.5">
        {speechSupported ? (
          <button
            type="button"
            onClick={toggleVoiceInput}
            aria-label={listening ? 'Stop voice input' : 'Ask by voice'}
            className={`inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-xl border transition-colors ${
              listening
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                : 'border-[var(--border-subtle)] bg-[var(--surface-raised)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
            }`}
          >
            {listening ? <MicOff size={16} /> : <Mic size={16} />}
          </button>
        ) : null}
        <input
          className="input flex-1"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend(input);
            }
          }}
          placeholder={
            speechSupported
              ? 'Tap the mic or ask anything (GDPR, +45 number, pricing, quoting)…'
              : 'Ask anything (GDPR, +45 number, pricing, quoting)…'
          }
          aria-label="Ask your Owner Assistant a question"
        />
        <button
          type="button"
          className="btn btn-primary btn-sm h-[40px] px-3.5"
          disabled={input.trim().length === 0}
          onClick={() => handleSend(input)}
        >
          <Send size={14} aria-hidden />
        </button>
      </div>
    </section>
  );
}
