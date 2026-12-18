import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantOverview, listContacts, getTenantFacts, listOpenEscalations } from '@/lib/db/queries';
import {
  ensureReviewInvitationsRecord,
  listDueReviewInvitationsRecord,
  type ReviewInvitationRecord,
} from '@/lib/db/review-invitations';
import { getPortalMetadataContext, getServerLocale } from '@/lib/i18n/server';
import { aiAnswersCalls, receptionModeOrDefault } from '@/lib/db/telephony';
import { PortalOverview } from '@/components/portal/PortalOverview';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { locale, tenantName } = await getPortalMetadataContext();
  const title = locale === 'da' ? 'Overblik' : 'Overview';
  return { title: { absolute: tenantName ? `${title} · ${tenantName}` : title } };
}
export default async function PortalOverviewPage() {
  const session = await requireUser();
  const { tenantId, isAgencyPreview, isDemoView } = await resolvePortalTenant(session);
  const [overview, tenant, all, escalations] = await Promise.all([
    getTenantOverview(session.userId, tenantId),
    getTenantFacts(session.userId, tenantId),
    listContacts(session.userId, tenantId, 200),
    listOpenEscalations(session.userId, tenantId, 5),
  ]);
  const recent = all.slice(0, 5);
  if (!tenant) redirect('/no-access');
  // Queue invitations for completed jobs, then show what is due. Owner views
  // only: a demo or preview session can never send a customer SMS.
  let reviewNudges: ReviewInvitationRecord[] = [];
  if (!isAgencyPreview && !isDemoView) {
    await ensureReviewInvitationsRecord(tenantId);
    reviewNudges = await listDueReviewInvitationsRecord(tenantId);
  }
  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  return (
    <PortalOverview
      tenant={tenant}
      locale={locale}
      overview={overview}
      recent={recent}
      escalations={escalations}
      ownerName={tenant.owner_name}
      receptionistOn={aiAnswersCalls(receptionModeOrDefault(tenant.reception_mode))}
      reviewNudges={reviewNudges}
    />
  );
}
