import type { AppLocale } from './locale';

/**
 * Locale-aware formatting shared by the client portal.
 *
 * The portal is rendered on the server (often in UTC) and the product is used
 * in Denmark, so date/time output is always pinned to Europe/Copenhagen instead
 * of silently inheriting the server's timezone. Numbers follow the active UI
 * locale instead of always using Danish grouping.
 */

const INTL_LOCALE: Record<AppLocale, string> = { da: 'da-DK', en: 'en-GB' };

export const PORTAL_TIME_ZONE = 'Europe/Copenhagen';

export function intlLocale(locale: AppLocale): string {
  return INTL_LOCALE[locale];
}

export function formatDkk(
  value: number,
  locale: AppLocale,
  options: Intl.NumberFormatOptions = {},
): string {
  return value.toLocaleString(intlLocale(locale), {
    maximumFractionDigits: 0,
    ...options,
  });
}

export function formatDateTime(
  value: string | number | Date,
  locale: AppLocale,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(intlLocale(locale), {
    timeZone: PORTAL_TIME_ZONE,
    ...options,
  });
}

export function formatTime(
  value: string | number | Date,
  locale: AppLocale,
  options: Intl.DateTimeFormatOptions = {},
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(intlLocale(locale), {
    timeZone: PORTAL_TIME_ZONE,
    ...options,
  });
}
