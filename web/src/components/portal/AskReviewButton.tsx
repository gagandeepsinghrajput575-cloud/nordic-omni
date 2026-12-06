'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, Star, X } from 'lucide-react';
import { buttonClass } from '@/components/ui/form';

export function AskReviewButton({
  customerName,
  businessName,
  reviewUrl,
  autoReviewEnabled = false,
  isDanish,
}: {
  customerName: string;
  businessName: string;
  reviewUrl: string | null;
  autoReviewEnabled?: boolean;
  isDanish: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const t = (da: string, en: string) => (isDanish ? da : en);

  const politeMessage = reviewUrl
    ? t(
        `Hej ${customerName || 'du'}, tusind tak for samarbejdet med ${businessName}! Vi håber du er rigtig glad for det arbejde vi lavede, og at vores kommunikation var i top. Hvis du har 30 sekunder, vil vi sætte stor pris på din ærlige anmeldelse her: ${reviewUrl}`,
        `Hi ${customerName || 'there'}, thank you so much for choosing ${businessName}! We'd really love an honest review—how was the work we did, and was our communication on point? You can share it in 30 seconds right here: ${reviewUrl}`,
      )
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
                        'Sender en høflig besked med direkte anmeldelses-popup.',
                        'Sends a polite message that opens a quick review popup.',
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
                          'Auto-Review er slået TIL — afsluttede opgaver sender denne besked automatisk.',
                          'Auto-Review Mode is ON — completed jobs send this automatically.',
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
                      'Anmeldelseslinket bliver klar, så snart kundens opgave er markeret som afsluttet.',
                      'The review link unlocks as soon as this customer’s job is marked completed.',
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
