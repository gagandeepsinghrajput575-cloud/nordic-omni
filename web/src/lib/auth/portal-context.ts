import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { SessionUser } from './session';
import { DEMO_TENANT_COOKIE, verifyDemoTenantToken } from './demo-access';

export const AGENCY_PREVIEW_COOKIE = 'omni_preview_tenant';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PortalTenantContext {
  tenantId: string;
  isAgencyPreview: boolean;
  /** True when the portal is being viewed through a public demo capability. */
  isDemoView?: boolean;
}

export interface PortalTenantDecision extends PortalTenantContext {}

type PortalTenantIds = {
  /** Raw `omni_preview_tenant` value (agency preview). */
  previewTenantId?: string;
  /** Raw `omni_demo_tenant` value (public demo capability). */
  demoTenantCookie?: string;
};

export function decidePortalTenant(
  session: Pick<SessionUser, 'isAgency' | 'tenantIds' | 'isDemoViewer'>,
  ids: PortalTenantIds,
): PortalTenantDecision | { redirectTo: '/agency' | '/no-access' } {
  // A demo viewer is always pinned to the workspace named by the capability.
  if (session.isDemoViewer) {
    const tenantId = session.tenantIds[0];
    return tenantId
      ? { tenantId, isAgencyPreview: false, isDemoView: true }
      : { redirectTo: '/no-access' };
  }

  // Client accounts are ALWAYS pinned to their own tenant. Cookies are ignored.
  if (!session.isAgency) {
    const tenantId = session.tenantIds[0];
    if (!tenantId) return { redirectTo: '/no-access' };
    return { tenantId, isAgencyPreview: false };
  }

  // Agency staff: a public demo view takes precedence over a stale preview, so
  // opening the demo link never re-opens the agency console/banner.
  const demoId = verifyDemoTenantToken(ids.demoTenantCookie);
  if (demoId) {
    return { tenantId: demoId, isAgencyPreview: false, isDemoView: true };
  }

  const previewId = ids.previewTenantId?.trim() ?? '';
  if (UUID_RE.test(previewId)) {
    return { tenantId: previewId, isAgencyPreview: true };
  }

  return { redirectTo: '/agency' };
}

/**
 * Resolves the active tenant for `/portal/*` pages.
 *
 * Security invariant:
 * - Non-agency client users are ALWAYS pinned to `session.tenantIds[0]`.
 *   Cookies or query parameters are completely ignored for client accounts.
 * - Agency staff can preview a specific client's standalone portal via the
 *   HttpOnly `omni_preview_tenant` cookie set by `/api/agency/preview-portal`.
 *   If no preview tenant is active, agency staff are routed back to `/agency`.
 * - A signed `omni_demo_tenant` capability opens the same portal in read-only
 *   demo mode for one workspace; it never grants agency access.
 */
export async function resolvePortalTenant(session: SessionUser): Promise<PortalTenantContext> {
  const jar = await cookies();
  const decision = decidePortalTenant(session, {
    previewTenantId: jar.get(AGENCY_PREVIEW_COOKIE)?.value,
    demoTenantCookie: jar.get(DEMO_TENANT_COOKIE)?.value,
  });

  if ('redirectTo' in decision) {
    if (
      decision.redirectTo === '/agency' &&
      process.env.LOCAL_VIEWER_NO_AUTH === '1' &&
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(process.env.NEXT_PUBLIC_APP_URL ?? '')
    ) {
      return {
        tenantId: '11111111-1111-4111-8111-111111111111',
        isAgencyPreview: true,
        isDemoView: false,
      };
    }
    redirect(decision.redirectTo);
  }

  return decision;
}
