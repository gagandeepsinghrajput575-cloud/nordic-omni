'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { MessageSquare, X } from 'lucide-react';
import type { AgencyClientMessage, ChatState } from '@/contracts/schemas';
import { ClientDirectChatPanel } from '@/components/portal/ClientDirectChatPanel';
import { SPRING_SOFT, springFor } from '@/lib/motion/springs';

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
  initialMessages: AgencyClientMessage[];
  initialState: ChatState;
}) {
  const [open, setOpen] = useState(false);
  const reduceMotion = Boolean(useReducedMotion());
  const label = isDanish ? `Tal med AI om ${contactName}` : `Talk to AI about ${contactName}`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={label}
        title={label}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] text-[var(--accent-primary)] transition-colors hover:border-[var(--accent-primary)]"
      >
        <MessageSquare size={15} strokeWidth={1.8} aria-hidden />
      </button>

      {typeof document !== 'undefined'
        ? createPortal(
            <AnimatePresence>
              {open ? (
                <motion.div
                  initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: 12, scale: 0.97 }}
                  transition={springFor(reduceMotion, SPRING_SOFT)}
                  role="dialog"
                  aria-modal="false"
                  aria-label={label}
                  className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-md shadow-2xl"
                >
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setOpen(false)}
                      aria-label={isDanish ? 'Luk chatvindue' : 'Close chat widget'}
                      className="absolute right-3 top-3 z-10 inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--panel)] text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
                    >
                      <X size={14} />
                    </button>
                    <ClientDirectChatPanel
                      compact
                      tenantId={tenantId}
                      tenantName={tenantName}
                      contactId={contactId}
                      contactName={contactName}
                      isDanish={isDanish}
                      initialMessages={initialMessages}
                      initialState={initialState}
                    />
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>,
            document.body,
          )
        : null}
    </>
  );
}
