/**
 * The single origin every generated link uses.
 *
 * Demo links, client-app links, magic links, offers, reviews, calendar
 * invites, SMS and the outreach builder all go through this - so changing
 * NEXT_PUBLIC_APP_URL (and rebuilding) updates every surface at once instead
 * of each one drifting on its own fallback.
 *
 * Deliberately NOT importing lib/env: this module is used by client
 * components, and env validates server-only secrets that do not exist in the
 * browser. NEXT_PUBLIC_APP_URL is inlined at build time for the client.
 */
export function appOrigin(): string {
  const configured = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/+$/, '');
  if (configured) return configured;
  return typeof window !== 'undefined' ? window.location.origin : '';
}

export function appUrl(path: string): string {
  return `${appOrigin()}${path.startsWith('/') ? path : `/${path}`}`;
}
