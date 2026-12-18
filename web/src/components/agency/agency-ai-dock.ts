/**
 * Pure routing helpers for the agency-wide AI launcher.
 *
 * Kept free of React/Next imports so the rules can be unit tested directly.
 */

export interface AgencyAiDockContext {
  /** Whether the launcher belongs on this route at all. */
  visible: boolean;
  /** Tenant id when the route is a client workspace, otherwise null. */
  clientId: string | null;
}

/** Routes that render without the agency console shell. */
const SHELL_LESS_PREFIXES = ['/agency/login'];

function isAgencyShellPath(pathname: string): boolean {
  if (!(pathname === '/agency' || pathname.startsWith('/agency/'))) return false;
  return !SHELL_LESS_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function readClientId(pathname: string): string | null {
  const match = pathname.match(/^\/agency\/clients\/([^/?#]+)/);
  if (!match) return null;
  const segment = match[1];
  if (segment === 'new') return null;
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function resolveAgencyAiDock(pathname: string | null | undefined): AgencyAiDockContext {
  const path = pathname ?? '';
  if (!isAgencyShellPath(path)) return { visible: false, clientId: null };
  return { visible: true, clientId: readClientId(path) };
}
