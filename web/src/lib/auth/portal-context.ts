import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { SessionUser } from './session';

export const AGENCY_PREVIEW_COOKIE = 'omni_preview_tenant';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PortalTenantContext {
  tenantId: string;
  isAgencyPreview: boolean;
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
 */
export async function resolvePortalTenant(session: SessionUser): Promise<PortalTenantContext> {
  if (!session.isAgency) {
    const tenantId = session.tenantIds[0];
    if (!tenantId) redirect('/no-access');
    return { tenantId, isAgencyPreview: false };
  }

  const jar = await cookies();
  const previewId = jar.get(AGENCY_PREVIEW_COOKIE)?.value?.trim() ?? '';
  if (!UUID_RE.test(previewId)) {
    if (
      process.env.LOCAL_VIEWER_NO_AUTH === '1' &&
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(process.env.NEXT_PUBLIC_APP_URL ?? '')
    ) {
      return {
        tenantId: '11111111-1111-4111-8111-111111111111',
        isAgencyPreview: true,
      };
    }
    redirect('/agency');
  }

  return { tenantId: previewId, isAgencyPreview: true };
}
