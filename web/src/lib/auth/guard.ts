import { redirect } from 'next/navigation';
import { getSession, type SessionUser } from './session';

/**
 * Authorization guards.
 *
 * IMPORTANT: these are the ONLY correct way to authorize a page or server
 * action. RLS is the second line of defence; this is the first.
 */

/** Any signed-in user (agency staff or a client's staff). */
export async function requireUser(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) redirect('/login');
  if (session.mustChangePassword) redirect('/account/password');
  if (!session.isAgency && session.tenantIds.length === 0) redirect('/no-access');
  return session;
}

/** Agency staff only. This is the "God mode" gate. */
export async function requireAgency(): Promise<SessionUser> {
  const session = await requireUser();
  if (!session.isAgency) redirect('/portal');
  return session;
}

/**
 * Resolves which tenant the current viewer is acting on.
 *
 * Clients are pinned to their own tenant and cannot influence it from the URL.
 * Agency staff may pass an explicit tenantId (that is what impersonation is).
 */
export async function resolveTenant(
  requestedTenantId?: string
): Promise<{ session: SessionUser; tenantId: string; isImpersonating: boolean }> {
  const session = await requireUser();

  if (session.isAgency) {
    if (!requestedTenantId) redirect('/agency/clients');
    return { session, tenantId: requestedTenantId, isImpersonating: true };
  }

  const tenantId = session.tenantIds[0];
  if (!tenantId) redirect('/no-access');

  // A client may never widen their own scope, even by guessing a UUID.
  if (requestedTenantId && requestedTenantId !== tenantId) {
    redirect('/no-access');
  }

  return { session, tenantId, isImpersonating: false };
}

// --- Route-handler variants (no redirects; return null so callers can 401) -----

/**
 * Sessions synthesized for a viewer that must never write: the local
 * LOCAL_VIEWER_NO_AUTH fallback and the public demo-link viewer. Every mutation
 * path rejects them.
 */
export function isReadOnlySession(
  session: Pick<SessionUser, 'isLocalViewerFallback' | 'isDemoViewer'> | null,
): boolean {
  return Boolean(session?.isLocalViewerFallback || session?.isDemoViewer);
}

/**
 * Narrow, action-scoped allowlist for the ONE mutation a demo audience may
 * perform: turning the AI receptionist on/off inside a `demo` workspace.
 *
 * This deliberately does NOT loosen `isReadOnlySession`: every other mutation
 * path keeps rejecting demo and local-fallback sessions. Callers must still
 * re-check `workspace_type = 'demo'` under a row lock before writing, so this
 * can never be used to touch a real client workspace.
 */
export function canToggleDemoReceptionist(
  session: Pick<SessionUser, 'isAgency' | 'isDemoViewer' | 'isLocalViewerFallback'> | null,
  context: { isAgencyPreview: boolean; isDemoView: boolean },
): boolean {
  if (!session || session.isLocalViewerFallback) return false;
  if (session.isDemoViewer) return context.isDemoView;
  return session.isAgency && (context.isAgencyPreview || context.isDemoView);
}

export async function apiSession(): Promise<SessionUser | null> {
  const session = await getSession();
  if (!session || session.mustChangePassword || isReadOnlySession(session)) return null;
  return session;
}

/**
 * Pure authorization check for formal offer and other sensitive mutations.
 * Rejects unauthenticated callers and read-only LOCAL_VIEWER_NO_AUTH fallback sessions.
 */
export function authorizeAuthenticatedMutation(
  session: SessionUser | null,
  tenantId: string,
): { ok: true; session: SessionUser } | { ok: false; status: 401 | 403; error: string } {
  if (!session || session.mustChangePassword || isReadOnlySession(session)) {
    return {
      ok: false,
      status: 401,
      error: 'Authenticated owner or agency session is required for this action',
    };
  }
  if (!session.isAgency && !session.tenantIds.includes(tenantId)) {
    return {
      ok: false,
      status: 403,
      error: 'Forbidden: workspace mismatch',
    };
  }
  return { ok: true, session };
}

/**
 * Authenticated session guard for write/mutation endpoints (such as formal offer
 * creation, publication, overrun alerts, and completion). Strictly rejects
 * read-only LOCAL_VIEWER_NO_AUTH fallback sessions.
 */
export async function apiMutationSession(): Promise<SessionUser | null> {
  const session = await apiSession();
  if (!session || session.isLocalViewerFallback) return null;
  return session;
}

export async function apiRequireAgency(): Promise<SessionUser | null> {
  const session = await apiSession();
  if (!session || !session.isAgency) return null;
  return session;
}

/**
 * Authenticated agency-only guard for write/mutation endpoints (such as telephony
 * number provisioning, DID assignment, acoustic profiles, and dispatch). Strictly
 * rejects read-only LOCAL_VIEWER_NO_AUTH fallback sessions.
 */
export async function apiRequireAgencyMutation(): Promise<SessionUser | null> {
  const session = await apiMutationSession();
  if (!session || !session.isAgency) return null;
  return session;
}

export async function apiRequireTenant(tenantId: string): Promise<SessionUser | null> {
  const session = await apiSession();
  if (!session) return null;
  if (session.isAgency) return session;
  return session.tenantIds.includes(tenantId) ? session : null;
}
