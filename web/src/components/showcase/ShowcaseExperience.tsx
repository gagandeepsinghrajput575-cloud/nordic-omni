"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, Sparkles } from "lucide-react";
import { OrbVisualizer } from "@/components/audio/OrbVisualizer";
import { Waveform } from "@/components/audio/Waveform";
import { Icon, Pill } from "@/components/ui/primitives";
import { VoicePlayground } from "@/components/showcase/VoicePlayground";
import { GLASS_CARD_STYLE, GLASS_SUBTLE_STYLE } from "@/components/portal/TheaterPrimitives";
import { SPRING, SPRING_SOFT, springFor } from "@/lib/motion/springs";
import { useBrowserVoice } from "@/hooks/useBrowserVoice";
import { streamReceptionistChat } from "@/lib/chat-client";
import { formatClock } from "@/lib/format";
import type { ChatTurn, Language, OpenState, TranscriptMessage, VoiceState } from "@/lib/types";

interface ShowcaseExperienceProps {
  slug: string;
  workspaceSlug: string;
  workspaceName: string;
  agentName: string;
  greetingDa: string;
  greetingEn: string;
  initialLanguage: Language;
  allowDanish: boolean;
  allowEnglish: boolean;
  openState: OpenState;
  escalationPhone: string;
  knowledgeCount: number;
}

function messageId(): string {
  return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function ShowcaseExperience({
  slug,
  workspaceSlug,
  workspaceName,
  agentName,
  greetingDa,
  greetingEn,
  initialLanguage,
  allowDanish,
  allowEnglish,
  openState,
  escalationPhone,
  knowledgeCount,
}: ShowcaseExperienceProps) {
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [input, setInput] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const [status, setStatus] = useState<VoiceState>("idle");
  const [mode, setMode] = useState<"live" | "local">("local");
  const [providerLabel, setProviderLabel] = useState("grounded brain");
  const [latencyMs, setLatencyMs] = useState(150);
  const [toolNotes, setToolNotes] = useState<string[]>([]);
  const [bargeIns, setBargeIns] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [leadCaptured, setLeadCaptured] = useState(false);

  const [leadName, setLeadName] = useState("");
  const [leadPhone, setLeadPhone] = useState("");
  const [leadChannel, setLeadChannel] = useState<"browser" | "phone">("phone");
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadResult, setLeadResult] = useState<{ reference: string; message: string } | null>(null);
  const [leadError, setLeadError] = useState<string | null>(null);
  const reduceMotion = Boolean(useReducedMotion());

  const scrollRef = useRef<HTMLDivElement | null>(null);
  /** Anchor for the playground's "hear the real voice" jump. */
  const consoleRef = useRef<HTMLDivElement | null>(null);
  const sessionStartedAt = useRef<number | null>(null);
  const showcaseSessionIdRef = useRef<string>(`sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`);
  const callSavedRef = useRef(false);
  const conversationCounted = useRef(false);
  const speakRef = useRef<(text: string, spokenLanguage?: Language) => Promise<void>>(async () => undefined);

  const greeting = language === "da" ? greetingDa : greetingEn;

  const pushMessage = useCallback((role: "agent" | "caller", text: string): void => {
    setMessages((previous) => [...previous, { id: messageId(), role, text, at: new Date().toISOString() }]);
  }, []);

  const sendMessage = useCallback(
    async (raw: string): Promise<void> => {
      const text = raw.trim();
      if (!text || busy) return;
      setError(null);
      setBusy(true);
      const userMessage: TranscriptMessage = { id: messageId(), role: "caller", text, at: new Date().toISOString() };
      const nextMessages = [...messages, userMessage];
      setMessages(nextMessages);
      setInput("");
      setStatus("thinking");
      setStreamingText("");

      const history: ChatTurn[] = nextMessages.map((message) => ({
        role: message.role === "agent" ? "assistant" : "user",
        content: message.text,
      }));

      try {
        const result = await streamReceptionistChat({
          workspaceSlug,
          messages: history,
          language,
          channel: "browser",
          callerName: leadName || undefined,
          callerPhone: leadPhone || undefined,
          sessionId: showcaseSessionIdRef.current,
          onDelta: (delta) => setStreamingText((previous) => previous + delta),
          onTool: (name, summary) => {
            setToolNotes((previous) => [...previous.slice(-3), `${name} · ${summary}`]);
            if (name === "capture_lead" && /saved|captured|already|live in crm/i.test(summary)) {
              setLeadCaptured(true);
            }
          },
          onMeta: (nextMode, provider) => {
            setMode(nextMode);
            if (provider) setProviderLabel(provider);
          },
          onError: (message) => setError(message),
        });

        setStreamingText("");
        const reply = result.text.trim() || greeting;
        pushMessage("agent", reply);
        if (result.leadCaptured) setLeadCaptured(true);
        setLatencyMs(result.latencyMs);
        setStatus("speaking");
        await speakRef.current(reply, language);
        setStatus(started ? "listening" : "idle");
      } catch (caught) {
        setStreamingText("");
        setError(caught instanceof Error ? caught.message : "The receptionist could not respond");
        setStatus(started ? "listening" : "idle");
      } finally {
        setBusy(false);
      }
    },
    [busy, greeting, language, leadName, leadPhone, messages, pushMessage, started, workspaceSlug],
  );

  const voice = useBrowserVoice({
    language,
    onUtterance: (text) => {
      void sendMessage(text);
    },
    onBargeIn: () => {
      setBargeIns((previous) => previous + 1);
      setToolNotes((previous) => [...previous.slice(-3), "barge-in · caller interrupted the agent"]);
    },
  });

  useEffect(() => {
    speakRef.current = voice.speak;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [voice.speak, messages, streamingText, busy]);

  useEffect(() => {
    if (!started) return;
    const interval = window.setInterval(() => setElapsed((previous) => previous + 1), 1000);
    return () => window.clearInterval(interval);
  }, [started]);

  const trackEvent = useCallback(
    (action: "view" | "conversation"): void => {
      void fetch("/api/showcases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, slug }),
      }).catch(() => undefined);
    },
    [slug],
  );

  useEffect(() => {
    trackEvent("view");
  }, [trackEvent]);

  const startConversation = async (): Promise<void> => {
    if (started) return;
    if (callSavedRef.current) {
      // Rotate session ID when starting a fresh 2nd demo call in the same tab
      showcaseSessionIdRef.current = `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      callSavedRef.current = false;
      setMessages([]);
      setToolNotes([]);
      setLeadCaptured(false);
      setElapsed(0);
    }
    setError(null);
    setStarted(true);
    sessionStartedAt.current = Date.now();
    const opening = language === "da" ? greetingDa : greetingEn;
    pushMessage("agent", opening);
    setStatus("speaking");
    // Speak the opening greeting BEFORE starting the mic so speaker bleed never self-interrupts the greeting.
    await voice.speak(opening, language);
    const granted = await voice.startListening();
    setStatus(granted ? "listening" : "idle");
    if (!conversationCounted.current) {
      conversationCounted.current = true;
      trackEvent("conversation");
    }
  };

  const saveCall = async (): Promise<void> => {
    if (callSavedRef.current) return;
    const duration = sessionStartedAt.current
      ? Math.round((Date.now() - sessionStartedAt.current) / 1000)
      : elapsed;
    try {
      const res = await fetch("/api/calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceSlug,
          sessionId: showcaseSessionIdRef.current,
          callerName: leadName.trim() || "Browser visitor",
          callerPhone: leadPhone.trim() || undefined,
          language,
          channel: "browser",
          outcome: leadCaptured ? "qualified" : "info",
          durationSeconds: duration,
          transcript: messages.map((message) => ({
            role: message.role,
            text: message.text,
            at: message.at,
            lang: language,
          })),
          summary: `Public showcase conversation (${slug}) · ${messages.filter((m) => m.role === "caller").length} caller turns`,
        }),
      });
      if (res.ok) {
        callSavedRef.current = true;
      } else {
        setError("Could not save call summary to CRM. Please retry.");
      }
    } catch {
      setError("Network error while saving call summary.");
    }
  };

  const endConversation = (): void => {
    if (!started) return;
    void saveCall();
    voice.endSession();
    setStarted(false);
    setStatus("idle");
    sessionStartedAt.current = null;
  };

  const toggleMute = async (): Promise<void> => {
    if (status === "muted" || voice.listening) {
      voice.stopListening();
      setStatus("muted");
      return;
    }
    const granted = await voice.startListening();
    setStatus(granted ? "listening" : "muted");
  };

  const submitLead = async (): Promise<void> => {
    setLeadSubmitting(true);
    setLeadError(null);
    try {
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceSlug,
          sessionId: showcaseSessionIdRef.current,
          name: leadName,
          phone: leadPhone,
          channel: leadChannel,
          language,
          intent: leadChannel === "phone" ? "Instant qualification callback" : "Browser demo follow-up",
          notes: `Captured on showcase /${slug}`,
        }),
      });
      const payload = (await response.json()) as { reference?: string; message?: string; error?: string };
      if (!response.ok || !payload.reference) {
        setLeadError(payload.error ?? "Could not submit your details");
        return;
      }
      setLeadResult({ reference: payload.reference, message: payload.message ?? "Saved." });
      setLeadCaptured(true);
    } catch (caught) {
      setLeadError(caught instanceof Error ? caught.message : "Could not submit your details");
    } finally {
      setLeadSubmitting(false);
    }
  };

  const switchLanguage = (next: Language): void => {
    if (next === language) return;
    setLanguage(next);
    voice.cancelSpeech();
    setStatus(started ? "listening" : "idle");
  };

  const stateLabel: Record<VoiceState, string> = {
    idle: "Ready when you are",
    listening: "Listening — go ahead",
    speaking: `${agentName} is speaking`,
    thinking: "Thinking through your question",
    muted: "Microphone muted",
  };
  const playgroundPresets = language === "da"
    ? [
        greetingDa,
        `Hvad koster det at få renset mit tag?`,
        `Jeg vil gerne bestille en tid i næste uge.`,
      ]
    : [
        greetingEn,
        `How much does it cost to clean my roof?`,
        `I would like to book an appointment next week.`,
      ];

  const scrollToConsole = (): void => {
    consoleRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
        {/* ---- The live console (immediately above the fold) ----------------- */}
        <div ref={consoleRef} className="grid items-start gap-5 lg:grid-cols-[1.02fr_0.98fr]">
          <motion.section
            initial={reduceMotion ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={springFor(reduceMotion, SPRING_SOFT)}
            style={{
              ...GLASS_CARD_STYLE,
              backgroundImage:
                "radial-gradient(circle at 50% 0%, color-mix(in srgb, var(--accent-primary) 14%, transparent), transparent 62%)",
            }}
            className="overflow-hidden rounded-3xl border border-[var(--line)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--el-line)] px-4 py-3">
              <div className="flex items-center gap-3">
                <Pill tone={mode === "live" ? "live" : "warn"}>
                  <span className={mode === "live" ? "dot-live" : "dot-thinking"} />
                  {mode === "live" ? "Live" : "Demo"}
                </Pill>
                <span className="font-mono text-[11px] text-[var(--text-muted)]">
                  {knowledgeCount} sources
                </span>
              </div>
              <div className="flex items-center gap-1">
                {allowDanish ? (
                  <button
                    type="button"
                    className={`pill ${language === "da" ? "pill-accent" : ""}`}
                    onClick={() => switchLanguage("da")}
                  >
                    Dansk
                  </button>
                ) : null}
                {allowEnglish ? (
                  <button
                    type="button"
                    className={`pill ${language === "en" ? "pill-accent" : ""}`}
                    onClick={() => switchLanguage("en")}
                  >
                    English
                  </button>
                ) : null}
              </div>
            </div>

            <div className="px-4 pt-4">
              <div className="mx-auto w-full max-w-[300px]">
                <OrbVisualizer
                  state={status === "muted" || status === "thinking" ? "idle" : status}
                  audioStream={voice.micStream}
                />
              </div>
              <p className="mt-2 text-center font-mono text-[11px] text-[var(--text-secondary)]">
                {stateLabel[status]}
              </p>
            </div>

            <div className="px-4 pb-4 pt-2">
              <Waveform
                active={status === "listening" || status === "speaking"}
                bars={56}
                className="h-10"
                audioStream={voice.micStream}
                tone={status === "muted" ? "muted" : "accent"}
              />

              <p className="mt-3 text-center font-mono text-[11px] text-[var(--text-muted)]">
                {status === "idle" ? "Ready" : status} · ~{latencyMs}ms
                {bargeIns > 0 ? ` · ${bargeIns} barge-in${bargeIns === 1 ? "" : "s"}` : ""}
              </p>

              {voice.interim ? (
                <p className="mt-3 rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] px-3 py-2 text-center text-[13px] text-[var(--text-secondary)]">
                  “{voice.interim}”
                </p>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {!started ? (
                  <button type="button" className="btn btn-accent px-5" onClick={() => void startConversation()}>
                    <Icon name="mic" className="h-4 w-4" />
                    Start conversation
                  </button>
                ) : (
                  <>
                    <button type="button" className="btn btn-primary" onClick={() => void toggleMute()}>
                      <Icon name={status === "muted" ? "mic" : "wave"} className="h-4 w-4" />
                      {status === "muted" ? "Unmute" : "Mute"}
                    </button>
                    <button type="button" className="btn btn-danger" onClick={endConversation}>
                      End · {formatClock(elapsed)}
                    </button>
                  </>
                )}
                {started || voice.speaking ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      voice.cancelSpeech();
                      setStatus(started ? "listening" : "idle");
                    }}
                  >
                    Stop audio
                  </button>
                ) : null}
              </div>

              <p className="mt-3 text-center text-[11px] leading-relaxed text-[var(--el-ink-muted)]">
                {openState.isOpen ? "Open now" : "After hours · AI active"} · Emergency line {escalationPhone}. Audio stays right in your browser.
              </p>

              {/* Simple customer benefits strip */}
              <div
                style={GLASS_SUBTLE_STYLE}
                className="mt-4 rounded-2xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3.5"
              >
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                  <Sparkles size={12} aria-hidden />
                  {language === "da" ? "Derfor elsker kunderne det" : "Why customers love this"}
                </p>
                <ul className="space-y-1.5 text-[12px] text-[var(--text)]">
                  {(language === "da"
                    ? [
                        "Svarer på under 1 sekund — dag & nat, nul ventemusik.",
                        "Spørger om de rigtige mål til netop din opgave.",
                        "Gemmer navn, telefon & detaljer direkte til dig.",
                      ]
                    : [
                        "Answers in under 1 second — day & night, zero hold music.",
                        "Asks the exact measurements needed for your project type.",
                        "Saves every caller's details straight into your pipeline.",
                      ]
                  ).map((item) => (
                    <li key={item} className="flex items-start gap-2 leading-snug">
                      <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {voice.error ? (
                <p className="mt-2 rounded-lg border border-[color-mix(in_srgb,var(--el-amber)_30%,transparent)] bg-[color-mix(in_srgb,var(--el-amber)_10%,transparent)] px-3 py-2 text-center text-[11.5px] text-[var(--el-amber)]">
                  {voice.error}
                </p>
              ) : null}
              {error ? (
                <p className="mt-2 rounded-lg border border-[color-mix(in_srgb,var(--el-rose)_30%,transparent)] bg-[color-mix(in_srgb,var(--el-rose)_10%,transparent)] px-3 py-2 text-center text-[11.5px] text-[var(--el-rose)]">
                  {error}
                </p>
              ) : null}
            </div>
          </motion.section>

          <div className="space-y-4">
            <motion.section
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: 0.06 }}
              style={GLASS_CARD_STYLE}
              className="flex flex-col overflow-hidden rounded-3xl border border-[var(--line)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--el-line)] px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className={started ? "dot-live" : "dot-thinking"} />
                  <p className="text-[12.5px] font-medium text-[var(--el-ink)]">Live transcript</p>
                  <Pill>{language === "da" ? "da-DK" : "en-GB"}</Pill>
                </div>
                <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--el-ink-muted)]">
                  {providerLabel}
                </span>
              </div>

              <div ref={scrollRef} className="transcript-scroll h-[264px] space-y-3 overflow-y-auto px-4 py-4">
                {messages.length === 0 && !streamingText ? (
                  <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                    <p className="text-[13px] text-[var(--el-ink-secondary)]">{greeting}</p>
                    <p className="max-w-[260px] text-[11px] leading-relaxed text-[var(--el-ink-muted)]">
                      Press start and ask about opening hours, prices or an appointment. You can interrupt {agentName} at
                      any time.
                    </p>
                  </div>
                ) : null}
                {messages.map((message) => (
                  <motion.div
                    key={message.id}
                    initial={reduceMotion ? false : { opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={springFor(reduceMotion, SPRING)}
                    className={`flex ${message.role === "caller" ? "justify-end" : "justify-start"}`}
                  >
                    <div className="max-w-[85%]">
                      <p className="mb-1 font-mono text-[11px] text-[var(--muted)]">
                        {message.role === "agent" ? agentName : "Caller"} ·{" "}
                        {new Date(message.at).toLocaleTimeString("da-DK", { hour: "2-digit", minute: "2-digit" })}
                      </p>
                      <div
                        className={`rounded-xl px-3 py-2 text-[12.5px] leading-relaxed ${
                          message.role === "caller"
                            ? "bg-[color-mix(in_srgb,var(--el-cyan)_12%,transparent)] text-[var(--el-ink)]"
                            : "border border-[var(--el-line)] bg-[var(--wash-1)] text-[var(--el-ink-secondary)]"
                        }`}
                      >
                        {message.text}
                      </div>
                    </div>
                  </motion.div>
                ))}
                {streamingText ? (
                  <div className="flex justify-start">
                    <div className="max-w-[85%] rounded-xl border border-[color-mix(in_srgb,var(--el-accent)_28%,transparent)] bg-[color-mix(in_srgb,var(--el-accent)_8%,transparent)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--el-ink)]">
                      {streamingText}
                      <motion.span
                        animate={reduceMotion ? undefined : { opacity: [1, 0.25, 1] }}
                        transition={{ duration: 0.9, repeat: Infinity }}
                        className="ml-0.5 inline-block h-3 w-[2px] bg-[var(--el-accent)] align-middle"
                      />
                    </div>
                  </div>
                ) : null}
                {busy && !streamingText ? (
                  <div className="flex items-center gap-2 text-[11px] text-[var(--el-ink-muted)]">
                    <span className="dot-thinking" /> {agentName} is retrieving the answer…
                  </div>
                ) : null}
              </div>

              {toolNotes.length > 0 ? (
                <div className="border-t border-[var(--el-line)] px-4 py-2">
                  {toolNotes.map((note, index) => (
                    <p key={`${note}-${index}`} className="truncate font-mono text-[10px] uppercase tracking-[0.06em] text-[var(--el-ink-muted)]">
                      ↳ {note}
                    </p>
                  ))}
                </div>
              ) : null}

              <div className="border-t border-[var(--el-line)] p-3">
                {/* 1-tap sample project questions to test project-aware measurements */}
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {(language === "da"
                    ? [
                        ["Badeværelse", "Jeg vil gerne have renoveret mit badeværelse"],
                        ["Tagrensning", "Hvad koster det at få renset mit tag?"],
                        ["Åbningstider?", "Hvornår har I åbent?"],
                      ]
                    : [
                        ["Bathroom quote", "I need a bathroom renovation"],
                        ["Roof cleaning", "How much to clean my roof?"],
                        ["Opening hours?", "What are your opening hours?"],
                      ]
                  ).map(([label, promptText]) => (
                    <button
                      key={label}
                      type="button"
                      disabled={busy}
                      onClick={() => void sendMessage(promptText)}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--surface-raised)]/80 px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--text)] disabled:opacity-50"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    className="input"
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void sendMessage(input);
                      }
                    }}
                    placeholder="Or type your question here…"
                    aria-label="Type a message to the receptionist"
                  />
                  <button
                    type="button"
                    className="btn btn-primary btn-sm h-[36px]"
                    onClick={() => void sendMessage(input)}
                    disabled={busy || input.trim().length === 0}
                  >
                    Send
                  </button>
                </div>
              </div>
            </motion.section>

            <motion.section
              initial={reduceMotion ? false : { opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...springFor(reduceMotion, SPRING_SOFT), delay: 0.12 }}
              style={GLASS_CARD_STYLE}
              className="rounded-3xl border border-[var(--line)] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="label">Instant lead-to-call</p>
                  <p className="mt-1 text-[12px] text-[var(--el-ink-secondary)]">
                    Test a browser call now, or have {agentName} call you back.
                  </p>
                </div>
                {leadCaptured ? <Pill tone="live">Lead captured</Pill> : null}
              </div>

              {leadResult ? (
                <div className="mt-3 rounded-lg border border-[color-mix(in_srgb,var(--el-mint)_30%,transparent)] bg-[color-mix(in_srgb,var(--el-mint)_10%,transparent)] px-3 py-3">
                  <p className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--el-mint)]">
                    <Icon name="check" className="h-3.5 w-3.5" />
                    Reference {leadResult.reference}
                  </p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-[var(--el-ink-secondary)]">{leadResult.message}</p>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm mt-2"
                    onClick={() => {
                      setLeadResult(null);
                      setLeadName("");
                      setLeadPhone("");
                    }}
                  >
                    Submit another
                  </button>
                </div>
              ) : (
                <>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    <input
                      className="input"
                      value={leadName}
                      onChange={(event) => setLeadName(event.target.value)}
                      placeholder="Full name"
                      autoComplete="name"
                    />
                    <input
                      className="input"
                      value={leadPhone}
                      onChange={(event) => setLeadPhone(event.target.value)}
                      placeholder="+45 20 00 00 00"
                      type="tel"
                      autoComplete="tel"
                    />
                  </div>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setLeadChannel("phone")}
                      aria-pressed={leadChannel === "phone"}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                        leadChannel === "phone"
                          ? "border-[color-mix(in_srgb,var(--el-accent)_50%,transparent)] bg-[color-mix(in_srgb,var(--el-accent)_12%,transparent)]"
                          : "border-[var(--el-line)] bg-[var(--wash-1)]"
                      }`}
                    >
                      <Icon name="phone" className="h-3.5 w-3.5 text-[var(--el-accent)]" />
                      <span>
                        <span className="block text-[12px] text-[var(--el-ink)]">Automated callback</span>
                        <span className="block text-[10.5px] text-[var(--el-ink-muted)]">Qualify by phone</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeadChannel("browser")}
                      aria-pressed={leadChannel === "browser"}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                        leadChannel === "browser"
                          ? "border-[color-mix(in_srgb,var(--el-accent)_50%,transparent)] bg-[color-mix(in_srgb,var(--el-accent)_12%,transparent)]"
                          : "border-[var(--el-line)] bg-[var(--wash-1)]"
                      }`}
                    >
                      <Icon name="wave" className="h-3.5 w-3.5 text-[var(--el-cyan)]" />
                      <span>
                        <span className="block text-[12px] text-[var(--el-ink)]">Browser test call</span>
                        <span className="block text-[10.5px] text-[var(--el-ink-muted)]">No telephony</span>
                      </span>
                    </button>
                  </div>
                  {leadError ? <p className="mt-2 text-[11.5px] text-[var(--el-rose)]">{leadError}</p> : null}
                  <button
                    type="button"
                    className="btn btn-accent mt-2 w-full"
                    onClick={() => void submitLead()}
                    disabled={leadSubmitting || leadName.trim().length < 2 || leadPhone.trim().length < 6}
                  >
                    {leadSubmitting ? "Saving…" : leadChannel === "phone" ? "Queue my qualification call" : "Link this browser session"}
                    <Icon name="arrow" className="h-3.5 w-3.5" />
                  </button>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-[var(--el-ink-muted)]">
                    We store your details with the {workspaceName} workspace and hand the lead to the on-call team. No phone
                    system required for the demo.
                  </p>
                </>
              )}
            </motion.section>
          </div>
        </div>
        <details className="rounded-2xl border border-[var(--el-line)] bg-[var(--panel)] p-4">
          <summary className="cursor-pointer text-[12.5px] font-medium text-[var(--el-ink-secondary)]">
            Voice script preview (simulated)
          </summary>
          <div className="mt-4">
            <VoicePlayground
              agentName={agentName}
              presets={playgroundPresets}
              initialText={playgroundPresets[0]}
              language={language}
              onRequestLive={scrollToConsole}
            />
          </div>
        </details>
    </div>
  );
}
