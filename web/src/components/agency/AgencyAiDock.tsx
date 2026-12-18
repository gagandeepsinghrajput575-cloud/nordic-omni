'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Sparkles } from 'lucide-react';
import { AgencyCommandCenter } from './AgencyCommandCenter';
import { resolveAgencyAiDock } from './agency-ai-dock';

const COMMAND_DIALOG_SELECTOR =
  '[role="dialog"][aria-label="Agency Owner Personal AI Command Center"]';

/**
 * Agency-wide floating AI launcher.
 *
 * Reuses the single AgencyCommandCenter instance (rendered in the toolbar) by
 * triggering its global Cmd/Ctrl+K shortcut, so there is no second assistant
 * implementation. On a client workspace route the tenant id is handed to the
 * command center as its default target.
 */
export function AgencyAiDock() {
  const pathname = usePathname();
  const { visible, clientId } = resolveAgencyAiDock(pathname);
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    if (!visible) {
      setDialogOpen(false);
      return;
    }
    const sync = () =>
      setDialogOpen(Boolean(document.querySelector(COMMAND_DIALOG_SELECTOR)));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [visible]);

  const openCommandCenter = useCallback(() => {
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true }),
    );
  }, []);

  return (
    <>
      <AgencyCommandCenter mode="modal" defaultSlug={clientId ?? undefined} />
      {visible && !dialogOpen ? (
        <button
          type="button"
          onClick={openCommandCenter}
          aria-label="Ask anything with the Agency AI"
          aria-haspopup="dialog"
          title="Ask anything"
          className="fixed right-5 z-40 inline-flex h-12 w-12 items-center justify-center rounded-full border border-[var(--accent-line)] bg-[var(--accent-primary)] text-[var(--accent-contrast)] shadow-lg transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
          style={{ bottom: 'max(20px, env(safe-area-inset-bottom))' }}
        >
          <Sparkles size={20} strokeWidth={1.85} aria-hidden />
        </button>
      ) : null}
    </>
  );
}
