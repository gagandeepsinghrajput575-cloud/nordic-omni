'use client';

import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, Star, X } from 'lucide-react';
import { buttonClass } from '@/components/ui/form';
import { useFocusTrap } from '@/components/ui/overlay';

export function AskReviewButton({
  customerName,
  businessName,
  reviewUrl,
  googleReviewUrl = null,
  autoReviewEnabled = false,
  isDanish,
}: {
  customerName: string;
  businessName: string;
  reviewUrl: string | null;
  googleReviewUrl?: string | null;
  autoReviewEnabled?: boolean;
  isDanish: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, open, () => setOpen(false));
  const t = (da: string, en: string) => (isDanish ? da : en);

  const shareUrl = open && reviewUrl ? new URL(reviewUrl, window.location.origin).href : null;
  const politeMessage = shareUrl
    ? isDanish
      ? `Hej ${customerName || 'du'}, tusind tak for samarbejdet med ${businessName}! Linket her fører til vores side, hvor du kan skrive en ærlig anmeldelse — den hjælper os med at nå flere som dig og med at være nemme at finde og stole på i vores område. Det tager cirka 30 sekunder: ${shareUrl}${
          googleReviewUrl ? `\n\nVores side: ${googleReviewUrl}` : ''
        }`
      : `Hi ${customerName || 'there'}, thank you so much for choosing ${businessName}! This link takes you to our page where you can leave an honest review — it helps us reach more people like you and stay easy to find and trust in our area. It takes about 30 seconds: ${shareUrl}${
          googleReviewUrl ? `\n\nOur page: ${googleReviewUrl}` : ''
        }`
    : '';

  const copyMessage = async () => {
    if (!politeMessage) return;
    try {
      await navigator.clipboard.writeText(politeMessage);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={buttonClass('secondary', 'sm')}
      >
        <Star size={13} aria-hidden />
        {t('Bed om anmeldelse', 'Ask for review')}
      </button>

      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={dialogRef}
              tabIndex={-1}
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
              role="dialog"
              aria-modal="true"
              aria-label={t('Bed om anmeldelse', 'Ask for review')}
            >
              <div className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-5 shadow-2xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[15px] font-semibold text-[var(--text)]">
                      {t('Bed om en ærlig anmeldelse', 'Ask for an honest review')}
                    </h3>
                    <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                      {t(
                        'Forbereder en høflig besked med dit anmeldelseslink. Du sender eller deler den selv.',
                        'Prepares a polite message with your review link. You send or share it yourself.',
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label={t('Luk', 'Close')}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-raised)] hover:text-[var(--text)]"
                  >
                    <X size={15} />
                  </button>
                </div>

                {reviewUrl ? (
                  <div className="mt-4 space-y-4">
                    {autoReviewEnabled ? (
                      <p className="rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-2 text-[11.5px] font-medium text-[var(--accent-primary)]">
                        {t(
                          'Auto-Review er slået TIL — beskeden gøres klar, når en opgave afsluttes. Der sendes intet, før du selv sender eller deler den.',
                          'Auto-Review Mode is ON — the message is prepared when a job is completed. Nothing is sent until you send or share it yourself.',
                        )}
                      </p>
                    ) : null}
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-3.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                      {politeMessage}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void copyMessage()}
                        className={buttonClass('primary', 'sm', 'flex-1')}
                      >
                        {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                        {copied ? t('Kopieret', 'Copied') : t('Kopiér besked', 'Copy message')}
                      </button>
                      <a
                        href={`https://wa.me/?text=${encodeURIComponent(politeMessage)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonClass('secondary', 'sm', 'flex-1')}
                      >
                        <ExternalLink size={13} aria-hidden />
                        WhatsApp
                      </a>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-raised)] p-4 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                    {t(
                      'Anmeldelseslinket bliver tilgængeligt, når der findes en afsluttet opgave på kundens profil.',
                      'The review link becomes available once a job is completed on this customer’s profile.',
                    )}
                  </div>
                )}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
