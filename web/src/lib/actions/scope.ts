import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import type { SessionUser } from '@/lib/auth/session';

/**
 * Resolves the acting scope for a client-portal server action.
 *
 * For client accounts (`!session.isAgency`), the tenant ALWAYS comes strictly
 * from `session.tenantIds[0]` — cookies and form fields are completely ignored.
 * For agency staff in explicit Agency Preview Mode, `resolvePortalTenant`
 * resolves the HttpOnly preview tenant cookie (or redirects to `/agency`).
 */
export async function clientScope(): Promise<{
  session: SessionUser;
  tenantId: string;
}> {
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);
  return { session, tenantId };
}

/** Agency scope: God mode, but still a real identity for RLS and audit. */
export async function agencyScope(): Promise<{ session: SessionUser }> {
  const session = await requireUser();
  if (!session.isAgency) redirect('/portal');
  return { session };
}
