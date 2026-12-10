"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Play, Video, X } from "lucide-react";

interface ShowcaseIntroVideoProps {
  enabled: boolean;
  initiallyOpen?: boolean;
  src: string;
  poster?: string;
  subtitles?: string;
  language: "da" | "en";
  companyName: string;
  continueHref?: string;
}

export function ShowcaseIntroVideo({ enabled, initiallyOpen = enabled, src, poster, subtitles, language, companyName, continueHref }: ShowcaseIntroVideoProps) {
  const reduceMotion = Boolean(useReducedMotion());
  const videoRef = useRef<HTMLVideoElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openedFromGuide = useRef(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const hasVideo = Boolean(src) && !videoFailed;
  const [open, setOpen] = useState(initiallyOpen);
  const [needsTap, setNeedsTap] = useState(false);
  const isDanish = language === "da";

  useEffect(() => {
    if (open && hasVideo) {
      const id = window.setTimeout(() => videoRef.current?.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true)), 0);
      return () => window.clearTimeout(id);
    }
  }, [open, hasVideo]);

  useEffect(() => {
    if (open) closeButtonRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!enabled) return;
    const openIntro = (event: Event) => {
      openedFromGuide.current = event.type === "nordic:open-showcase-intro-from-guide";
      setVideoFailed(false);
      setOpen(true);
    };
    window.addEventListener("nordic:open-showcase-intro", openIntro);
    window.addEventListener("nordic:open-showcase-intro-from-guide", openIntro);
    return () => {
      window.removeEventListener("nordic:open-showcase-intro", openIntro);
      window.removeEventListener("nordic:open-showcase-intro-from-guide", openIntro);
    };
  }, [enabled]);

  if (!enabled) return null;

  const close = () => {
    videoRef.current?.pause();
    setOpen(false);
  };

  const afterClose = () => {
    if (openedFromGuide.current) {
      openedFromGuide.current = false;
      window.dispatchEvent(new Event("nordic:open-portal-guide"));
    }
  };

  return (
    <>
      <AnimatePresence onExitComplete={afterClose}>
        {open ? (
          <motion.div
            className="showcase-video-scrim"
            role="dialog"
            aria-modal="true"
            aria-label={isDanish ? `Introduktionsvideo for ${companyName}` : `Introduction video for ${companyName}`}
            initial={false}
            animate={{ opacity: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0 }}
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
              if (event.key === "Tab") {
                const focusable = event.currentTarget.querySelectorAll<HTMLElement>('button, a[href], video[controls]');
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
              transition={{ duration: reduceMotion ? 0 : 0.22 }}
            >
              <div className="showcase-video-heading">
                <div>
                  <p className="showcase-video-kicker">{isDanish ? "PERSONLIG DEMO" : "PERSONALIZED DEMO"}</p>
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
                      autoPlay
                      playsInline
                      controls
                      preload="auto"
                      poster={poster || undefined}
                      onEnded={close}
                      onError={() => setVideoFailed(true)}
                      aria-label={isDanish ? "Introduktionsvideo" : "Introduction video"}
                    >
                      <source src={src} type="video/mp4" onError={() => setVideoFailed(true)} />
                      {subtitles ? <track kind="captions" src={subtitles} srcLang={language} label={isDanish ? "Dansk" : "English"} default /> : null}
                    </video>
                    {needsTap ? <button type="button" className="showcase-video-tap" onClick={() => { videoRef.current?.play().then(() => setNeedsTap(false)).catch(() => setNeedsTap(true)); }}><Play size={16} fill="currentColor" />{isDanish ? "Tryk for at afspille" : "Tap to play"}</button> : null}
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
              <div className="showcase-video-footer">
                {hasVideo ? <span>{isDanish ? "Videoen kan lukkes når som helst" : "Close the video whenever you’re ready"}</span> : null}
                {continueHref ? (
                  <Link href={continueHref} className="showcase-video-skip" onClick={() => { openedFromGuide.current = false; close(); }}>
                    {isDanish ? "Fortsæt til demoen" : "Continue to demo"}<ArrowRight size={14} aria-hidden="true" />
                  </Link>
                ) : (
                  <button type="button" className="showcase-video-skip" onClick={close}>
                    {isDanish ? "Fortsæt til demoen" : "Continue to demo"}<ArrowRight size={14} aria-hidden="true" />
                  </button>
                )}
              </div>
            </motion.section>
          </motion.div>
        ) : null}
      </AnimatePresence>

    </>
  );
}
