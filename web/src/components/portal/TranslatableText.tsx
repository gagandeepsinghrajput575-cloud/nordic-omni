'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { detectActiveChatLanguage } from '@/lib/ai/chat-language';
import { useLocale } from '@/lib/i18n/LocaleContext';
import type { AppLocale } from '@/lib/i18n/locale';
import { getCachedTranslation, requestTranslation, shouldTranslateText } from '@/lib/i18n/translation-cache';

/**
 * Shows stored text in its original language with a manual translate control.
 * `auto` additionally translates once when the text is not already in the
 * active locale (read-time translation); the control stays available to show
 * the original or retry after a provider failure.
 */
export function TranslatableText({ text, auto = false }: { text: string; auto?: boolean }) {
  return <Translation text={text} auto={auto} key={text} />;
}

function Translation({ text, auto }: { text: string; auto: boolean }) {
  const { locale } = useLocale();
  const [translatedByLocale, setTranslatedByLocale] = useState<Partial<Record<AppLocale, string>>>(() => {
    const cached = getCachedTranslation(locale, text);
    return cached ? { [locale]: cached } : {};
  });
  const [showTranslated, setShowTranslated] = useState(false);
  const [pendingLocale, setPendingLocale] = useState<AppLocale | null>(null);
  const [failedLocale, setFailedLocale] = useState<AppLocale | null>(null);

  const activeLocaleRef = useRef<AppLocale>(locale);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const cachedForLocale = translatedByLocale[locale] ?? getCachedTranslation(locale, text) ?? undefined;
  const danish = locale === 'da';
  const pending = pendingLocale === locale;
  const failed = failedLocale === locale;

  const runTranslation = useCallback(
    (targetLocale: AppLocale) => {
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setFailedLocale(null);
      setPendingLocale(targetLocale);
      void requestTranslation({
        locale: targetLocale,
        text,
        signal: controller.signal,
      })
        .then((result) => {
          if (
            controller.signal.aborted ||
            requestSeqRef.current !== seq ||
            activeLocaleRef.current !== targetLocale
          ) {
            return;
          }
          setTranslatedByLocale((current) => ({ ...current, [targetLocale]: result }));
          setPendingLocale(null);
          setShowTranslated(true);
        })
        .catch(() => {
          if (
            controller.signal.aborted ||
            requestSeqRef.current !== seq ||
            activeLocaleRef.current !== targetLocale
          ) {
            return;
          }
          setPendingLocale(null);
          setFailedLocale(targetLocale);
          setShowTranslated(false);
        })
        .finally(() => {
          if (abortRef.current === controller) {
            abortRef.current = null;
          }
        });
    },
    [text],
  );

  useEffect(() => {
    activeLocaleRef.current = locale;
    // Cancel any in-flight request for the previous locale so stale responses never land.
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    requestSeqRef.current += 1;
    setPendingLocale(null);
    setFailedLocale(null);

    // Hydrate instantly from session cache if we already translated this text into the new locale.
    const cached = getCachedTranslation(locale, text);
    if (cached) {
      setTranslatedByLocale((current) => (current[locale] === cached ? current : { ...current, [locale]: cached }));
    } else {
      // Keep source text readable and never auto-fire surprise LLM calls on locale toggle.
      setShowTranslated(false);
    }
  }, [locale, text]);

  useEffect(() => {
    if (!auto || !text.trim()) return;
    if (!shouldTranslateText(text, locale)) return;
    const cached = getCachedTranslation(locale, text);
    if (cached) {
      setShowTranslated(true);
      return;
    }
    if (failedLocale === locale) return;
    runTranslation(locale);
  }, [auto, locale, text, failedLocale, runTranslation]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  if (!text.trim()) return null;

  const handleToggle = () => {
    // Allow cancelling an in-flight translation without blocking interaction.
    if (pending) {
      abortRef.current?.abort();
      abortRef.current = null;
      requestSeqRef.current += 1;
      setPendingLocale(null);
      setShowTranslated(false);
      return;
    }

    if (showTranslated && cachedForLocale) {
      setShowTranslated(false);
      return;
    }

    setFailedLocale(null);

    if (cachedForLocale) {
      setTranslatedByLocale((current) =>
        current[locale] === cachedForLocale ? current : { ...current, [locale]: cachedForLocale },
      );
      setShowTranslated(true);
      return;
    }

    runTranslation(locale);
  };

  if (detectActiveChatLanguage(text, 'da') === locale && detectActiveChatLanguage(text, 'en') === locale) {
    return <span lang={locale}>{text}</span>;
  }
  const showingTranslation = showTranslated && Boolean(cachedForLocale);
  const label = pending
    ? danish
      ? 'Oversætter… (annullér)'
      : 'Translating… (cancel)'
    : danish
      ? showingTranslation
        ? 'Vis original'
        : 'Vis på dansk'
      : showingTranslation
        ? 'Show original'
        : 'Show in English';

  return (
    <span lang={showingTranslation ? locale : undefined}>
      {showingTranslation ? cachedForLocale : text}
      <span className="mt-1 flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          className="inline-flex min-h-11 items-center text-[var(--accent-primary)] underline underline-offset-2"
          onClick={(event) => {
            // The control can sit inside a clickable row/link: never navigate.
            event.preventDefault();
            event.stopPropagation();
            handleToggle();
          }}
        >
          {label}
        </button>
        {failed && (
          <span role="status">
            {danish
              ? 'Oversættelsen er ikke tilgængelig. Prøv igen.'
              : 'Translation unavailable. Try again.'}
          </span>
        )}
      </span>
    </span>
  );
}
