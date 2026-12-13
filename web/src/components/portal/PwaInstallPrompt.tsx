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

/**
 * Tier 1 White-Label PWA Install Prompt.
 * - On Android / Chrome / Edge: triggers the native "Install App" dialog.
 * - On iOS Safari (when not already standalone): shows a 1-line Share -> Add to Home Screen tip.
 * - Hides automatically when already running as an installed Home Screen app.
 */
export function PwaInstallPrompt({
  appName,
  isDanish = false,
  settingsAction = false,
}: {
  appName: string;
  isDanish?: boolean;
  settingsAction?: boolean;
}) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosTip, setShowIosTip] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    if (isStandalone) {
      setInstalled(true);
      return;
    }

    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua) && !/crios|fxios/.test(ua);
    if (isIos && !settingsAction) {
      setShowIosTip(true);
    }

    if (settingsAction) setDeferredPrompt(pendingPortalInstall);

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
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [settingsAction]);

  if (installed || dismissed) return null;

  if (settingsAction) {
    return (
      <div className="flex flex-col items-start gap-2">
        <button type="button" className={buttonClass('primary', 'md', 'min-h-11')} onClick={async () => {
          if (deferredPrompt) {
            pendingPortalInstall = null;
            setDeferredPrompt(null);
            try {
              await deferredPrompt.prompt();
              if ((await deferredPrompt.userChoice).outcome === 'accepted') {
                setInstalled(true);
                return;
              }
            } catch {
              // Fall back to manual installation.
            }
          }
          setShowIosTip(true);
        }}>
          <Download size={15} aria-hidden />
          {isDanish ? 'Installer appen' : 'Install app'}
        </button>
        {showIosTip && <p role="status" className="max-w-xs text-xs text-[var(--text-secondary)]">
          {isDanish ? 'På iPhone: Del → Føj til hjemmeskærm. Ellers: Åbn browsermenuen, og vælg Installer app eller Føj til hjemmeskærm.' : 'On iPhone: Share → Add to Home Screen. Otherwise, open the browser menu and choose Install app or Add to Home Screen.'}
        </p>}
      </div>
    );
  }

  if (deferredPrompt) {
    return (
      <button
        type="button"
        onClick={async () => {
          await deferredPrompt.prompt();
          const choice = await deferredPrompt.userChoice.catch(() => null);
          if (choice?.outcome === 'accepted') setInstalled(true);
          setDeferredPrompt(null);
        }}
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
