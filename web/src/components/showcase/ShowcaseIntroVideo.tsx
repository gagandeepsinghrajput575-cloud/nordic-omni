"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, MessageSquare, PhoneCall, Play, Video, X } from "lucide-react";

interface ShowcaseIntroVideoProps {
  enabled: boolean;
  initiallyOpen?: boolean;
  src: string;
  poster?: string;
  subtitles?: string;
  language: "da" | "en";
  companyName: string;
  continueHref?: string;
  assistantMounted?: boolean;
}

export function ShowcaseIntroVideo({ enabled, initiallyOpen = enabled, src, poster, subtitles, language, companyName, continueHref, assistantMounted = false }: ShowcaseIntroVideoProps) {
  const router = useRouter();
  const reduceMotion = Boolean(useReducedMotion());
  const videoRef = useRef<HTMLVideoElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openedFromGuide = useRef(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const hasVideo = Boolean(src) && !videoFailed;
  const [open, setOpen] = useState(initiallyOpen);
  const wasOpenRef = useRef(initiallyOpen);
  const [needsTap, setNeedsTap] = useState(initiallyOpen);
  const [starting, setStarting] = useState(false);
  const handoff = useRef<"chat" | "call" | null>(null);
  const [endingPromptOpen, setEndingPromptOpen] = useState(false);
  const [endingPromptDismissed, setEndingPromptDismissed] = useState(false);
  const isDanish = language === "da";

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      closeButtonRef.current?.focus();
      window.dispatchEvent(new Event("scalix:demo-mode-enter"));
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      window.dispatchEvent(new Event("scalix:demo-mode-exit"));
    }
  }, [open]);

  useEffect(() => {
    if (!open || !enabled) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const shell = scrim.current?.previousElementSibling;
    const background = assistantMounted && shell instanceof HTMLElement ? shell : null;
    const previousInert = background?.inert ?? false;
    if (background) background.inert = true;
    return () => {
      document.body.style.overflow = previousOverflow;
      if (background) background.inert = previousInert;
    };
  }, [open, enabled, assistantMounted]);

  useEffect(() => {
    if (!enabled) return;
    const openIntro = (event: Event) => {
      openedFromGuide.current = event.type === "nordic:open-showcase-intro-from-guide";
      handoff.current = null;
      setEndingPromptDismissed(false);
      setVideoFailed(false);
      setStarting(false);
      setNeedsTap(Boolean(continueHref));
      setOpen(true);
    };
    window.addEventListener("nordic:open-showcase-intro", openIntro);
    window.addEventListener("nordic:open-showcase-intro-from-guide", openIntro);
    return () => {
      window.removeEventListener("nordic:open-showcase-intro", openIntro);
      window.removeEventListener("nordic:open-showcase-intro-from-guide", openIntro);
    };
  }, [enabled, continueHref]);

  if (!enabled) return null;

  const dismiss = (panel: "chat" | "call") => {
    videoRef.current?.pause();
    setOpen(false);
    setEndingPromptOpen(false);
    if (openedFromGuide.current || !continueHref) return;
    if (assistantMounted) {
      // The assistant is already present. Keep resume tokens and campaign parameters.
      const url = new URL(window.location.href);
      url.searchParams.set("view", "assistant");
      url.searchParams.set("panel", panel);
      window.history.replaceState(null, "", url.pathname + url.search);
      handoff.current = panel;
      window.dispatchEvent(new CustomEvent("nordic:prospect-stage", { detail: "prospect-" + panel }));
    } else {
      const url = new URL(continueHref, window.location.origin);
      url.searchParams.set("panel", panel);
      router.push(url.pathname + url.search);
    }
  };

  const close = () => dismiss("chat");
  const navigateFromEndingPrompt = (panel: "chat" | "call") => {
    openedFromGuide.current = false;
    dismiss(panel);
  };

  const afterClose = () => {
    if (openedFromGuide.current) {
      openedFromGuide.current = false;
      window.dispatchEvent(new Event("nordic:open-portal-guide"));
    } else if (handoff.current) {
      const panel = handoff.current;
      handoff.current = null;
      requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("scalix:assistant-reveal", { detail: panel })));
    }
  };

  return (
    <>
      <AnimatePresence onExitComplete={afterClose}>
        {open ? (
          <motion.div
            ref={scrim}
            className="showcase-video-scrim"
            role="dialog"
            aria-modal="true"
            aria-label={isDanish ? `Introduktionsvideo for ${companyName}` : `Introduction video for ${companyName}`}
            initial={false}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.12 }}
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
              if (event.key === "Tab") {
                const focusable = event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], video[controls]');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
              }
            }}
          >
            <motion.section
              className="showcase-video-dialog"
              initial={false}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, scale: 0.99, y: 8 }}
              transition={{ duration: reduceMotion ? 0 : 0.12 }}
            >
              <div className="showcase-video-heading">
                <div>
                  <p className="showcase-video-kicker">{isDanish ? "Personlig demo" : "Personalized demo"}</p>
                  <h2>{isDanish ? `Se hvad vi har bygget til ${companyName}` : `See what we built for ${companyName}`}</h2>
                </div>
                <button ref={closeButtonRef} type="button" className="showcase-video-close" onClick={close} aria-label={isDanish ? "Luk video" : "Close video"}>
                  <X aria-hidden="true" size={20} />
                </button>
              </div>
              <div className={hasVideo ? "showcase-video-frame" : "showcase-video-frame showcase-video-frame-placeholder"}>
                {hasVideo ? (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay={!continueHref}
                      onPlaying={() => {
                        setStarting(false);
                        setNeedsTap(false);
                        if (document.activeElement?.classList.contains("showcase-video-tap")) videoRef.current?.focus();
                      }}
                      playsInline
                      controls={!needsTap || starting}
                      preload="none"
                      poster={poster || undefined}
                      onTimeUpdate={(event) => {
                        const el = event.currentTarget;
                        if (
                          !endingPromptDismissed &&
                          !endingPromptOpen &&
                          Number.isFinite(el.duration) &&
                          el.duration > 35 &&
                          el.duration - el.currentTime <= 30
                        ) {
                          setEndingPromptOpen(true);
                        }
                      }}
                      onEnded={close}
                      onError={() => setVideoFailed(true)}
                      aria-label={isDanish ? "Introduktionsvideo" : "Introduction video"}
                    >
                      <source src={src} type="video/mp4" onError={() => setVideoFailed(true)} />
                      {subtitles ? <track kind="captions" src={subtitles} srcLang={language} label={isDanish ? "Dansk" : "English"} default /> : null}
                    </video>
                    {needsTap && !poster && <div className="showcase-video-cover" aria-hidden="true"><span>{companyName}</span></div>}
                    {needsTap && (
                      <button type="button" className="showcase-video-tap" aria-busy={starting}
                        onClick={() => {
                          const video = videoRef.current;
                          if (!video || starting) return;
                          setStarting(true);
                          void video.play().catch(() => {
                            if (videoRef.current === video) setStarting(false);
                          });
                        }}>
                        <Play size={16} fill="currentColor" aria-hidden />
                        {starting ? (isDanish ? "Indlæser…" : "Loading…") : (isDanish ? "Afspil video" : "Play video")}
                      </button>
                    )}
                  </>
                ) : (
                  <div className="showcase-video-placeholder">
                    <span className="showcase-video-placeholder-icon"><Video size={28} aria-hidden="true" /></span>
                    <p>
                      {isDanish
                        ? "Introduktionsvideoen er ikke tilgængelig endnu"
                        : "Your intro video isn’t available yet"}
                    </p>
                    <p>
                      {isDanish
                        ? "Du kan allerede nu se, hvordan løsningen fungerer i guiden."
                        : "You can still see how it works in the interactive guide."}
                    </p>
                  </div>
                )}
              </div>
              {endingPromptOpen ? (
                <div
                  role="region"
                  aria-label={isDanish ? "Næste skridt" : "Next step"}
                  className="mt-3 rounded-xl border border-[var(--accent-line)] bg-[var(--panel)] p-3.5 shadow-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-[13px] font-medium text-[var(--text)]">
                        {isDanish
                          ? `Vent lige — du behøver ikke tro på videoen. Jeg har allerede sat hele systemet op til ${companyName} bagved.`
                          : `Hold on — don’t take the video’s word for it. I’ve already set up ${companyName}’s live system behind this window.`}
                      </p>
                      <p className="text-[12px] text-[var(--text-secondary)]">
                        {isDanish
                          ? "Prøv at teste mig som den mest besværlige kunde, I får i røret — eller spørg mig ligeud, om det overhovedet kan betale sig for jer."
                          : "Test me as the toughest customer you normally get on the phone — or ask me straight up whether this even pays off for you."}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEndingPromptOpen(false);
                        setEndingPromptDismissed(true);
                      }}
                      aria-label={isDanish ? "Luk forslag" : "Dismiss prompt"}
                      className="text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigateFromEndingPrompt("call")}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-2 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90"
                    >
                      <PhoneCall size={14} aria-hidden="true" />
                      {isDanish ? "Se hvordan det føles for dine kunder" : "See how it feels for your customers"}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateFromEndingPrompt("chat")}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] px-3 py-2 text-[12.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--border-control)]"
                    >
                      <MessageSquare size={14} aria-hidden="true" />
                      {isDanish ? "Spørg AI-assistenten" : "Ask the AI assistant"}
                    </button>
                  </div>
                </div>
              ) : null}
              <div className="showcase-video-footer">
                {hasVideo ? <span>{isDanish ? "Videoen kan lukkes når som helst" : "Close the video whenever you’re ready"}</span> : null}
                <button type="button" className="showcase-video-skip" onClick={() => navigateFromEndingPrompt("chat")}>
                  {continueHref ? (isDanish ? "Spørg assistenten" : "Ask the assistant") : (isDanish ? "Fortsæt til demoen" : "Continue to demo")}
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
            </motion.section>
          </motion.div>
        ) : null}
      </AnimatePresence>

    </>
  );
}
