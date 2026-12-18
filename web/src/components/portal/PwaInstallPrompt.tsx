'use client';

import { useEffect, useState } from 'react';
import { buttonClass } from '@/components/ui/form';
import { Download, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let pendingPortalInstall: BeforeInstallPromptEvent | null = null;

export function CapturePortalInstallPrompt() {
  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault();
      pendingPortalInstall = event as BeforeInstallPromptEvent;
    };
    window.addEventListener('beforeinstallprompt', capture);
    return () => window.removeEventListener('beforeinstallprompt', capture);
  }, []);
  return null;
}

const MANUAL_TIP = {
  da: 'På iPhone: Del → Føj til hjemmeskærm. Ellers: Åbn browsermenuen, og vælg Installer app eller Føj til hjemmeskærm.',
  en: 'On iPhone: Share → Add to Home Screen. Otherwise, open the browser menu and choose Install app or Add to Home Screen.',
};

/**
 * Tier 1 White-Label PWA Install Prompt.
 * - On Android / Chrome / Edge: triggers the native "Install App" dialog.
 * - On iOS Safari (when not already standalone): shows a 1-line Share -> Add to Home Screen tip.
 * - Hides automatically when already running as an installed Home Screen app.
 *
 * `variant="card"` is the Today card: it stays visible until the app is
 * installed or the owner dismisses it (the dismissal is persisted per key).
 */
export function PwaInstallPrompt({
  appName,
  isDanish = false,
  settingsAction = false,
  variant = 'inline',
  dismissKey,
}: {
  appName: string;
  isDanish?: boolean;
  settingsAction?: boolean;
  variant?: 'inline' | 'card';
  dismissKey?: string;
}) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosTip, setShowIosTip] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (dismissKey) {
      try {
        if (window.localStorage.getItem(dismissKey) === '1') setDismissed(true);
      } catch {
        // Storage can be unavailable in private mode; the card then simply stays.
      }
    }
    if (isStandalone) {
      setInstalled(true);
      setReady(true);
      return;
    }

    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua) && !/crios|fxios/.test(ua);
    if (isIos && !settingsAction) {
      setShowIosTip(true);
    }

    if (settingsAction || variant === 'card') setDeferredPrompt(pendingPortalInstall);

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      pendingPortalInstall = null;
      setInstalled(true);
      setDeferredPrompt(null);
      setShowIosTip(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    setReady(true);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [settingsAction, dismissKey, variant]);

  const dismiss = () => {
    setDismissed(true);
    if (!dismissKey) return;
    try {
      window.localStorage.setItem(dismissKey, '1');
    } catch {
      // Ignore storage access errors.
    }
  };

  const install = async () => {
    if (deferredPrompt) {
      const prompt = deferredPrompt;
      pendingPortalInstall = null;
      setDeferredPrompt(null);
      try {
        await prompt.prompt();
        if ((await prompt.userChoice).outcome === 'accepted') {
          setInstalled(true);
          return;
        }
      } catch {
        // Fall through to the manual instructions.
      }
    }
    setShowIosTip(true);
  };

  if (installed || dismissed) return null;

  if (variant === 'card') {
    if (!ready) return null;
    return (
      <div className="flex items-start gap-3 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-4">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--panel)] text-[var(--accent-primary)]" aria-hidden>
          <Smartphone size={17} strokeWidth={1.6} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-[var(--text)]">
            {isDanish ? `Få ${appName}-appen` : `Get the ${appName} app`}
          </p>
          <p className="mt-0.5 text-[12px] leading-5 text-[var(--text-secondary)]">
            {isDanish ? 'Føj den til hjemmeskærmen for hurtig adgang.' : 'Add it to your home screen for one-tap access.'}
          </p>
          <button type="button" onClick={() => void install()} className={`${buttonClass('primary', 'sm')} mt-2.5 min-h-11`}>
            <Download size={14} aria-hidden />
            {isDanish ? 'Installer' : 'Install'}
          </button>
          {showIosTip ? (
            <p role="status" className="mt-2 text-[11.5px] leading-5 text-[var(--text-secondary)]">
              {isDanish ? MANUAL_TIP.da : MANUAL_TIP.en}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label={isDanish ? 'Skjul installationskortet' : 'Dismiss install card'}
          className="grid size-9 shrink-0 place-items-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--panel)] hover:text-[var(--text)]"
        >
          <X size={15} aria-hidden />
        </button>
      </div>
    );
  }

  if (settingsAction) {
    return (
      <div className="flex flex-col items-start gap-2">
        <button type="button" className={buttonClass('primary', 'md', 'min-h-11')} onClick={() => void install()}>
          <Download size={15} aria-hidden />
          {isDanish ? 'Installer appen' : 'Install app'}
        </button>
        {showIosTip && <p role="status" className="max-w-xs text-xs text-[var(--text-secondary)]">
          {isDanish ? MANUAL_TIP.da : MANUAL_TIP.en}
        </p>}
      </div>
    );
  }

  if (deferredPrompt) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--accent-primary)] transition-opacity hover:opacity-90"
      >
        <Download size={13} aria-hidden />
        <span>{isDanish ? `Installer ${appName}` : `Install ${appName}`}</span>
      </button>
    );
  }

  if (showIosTip) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
        <Smartphone size={13} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
        <span className="truncate">
          {isDanish
            ? `Tilføj ${appName} til hjemmeskærm: Tryk Del → Føj til hjemmeskærm`
            : `Install ${appName}: tap Share → Add to Home Screen`}
        </span>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss install tip"
          className="ml-1 shrink-0 text-[var(--text-muted)] hover:text-[var(--text)]"
        >
          <X size={13} aria-hidden />
        </button>
      </div>
    );
  }

  return null;
}
