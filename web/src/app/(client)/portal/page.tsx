import { getSavedReceptionistAnswers } from '@/lib/receptionist-onboarding';
import { listKnowledge } from '@/lib/db/queries';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantOverview, listContacts, getTenantFacts, listOpenEscalations } from '@/lib/db/queries';
import { getServerLocale } from '@/lib/i18n/server';
import { PortalOverview } from '@/components/portal/PortalOverview';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  try {
    const session = await requireUser();
    const { tenantId } = await resolvePortalTenant(session);
    const tenant = await getTenantFacts(session.userId, tenantId);
    if (tenant?.name) {
      return { title: { absolute: `Overview · ${tenant.name}` } };
    }
  } catch {
    // Fallback to neutral title
  }
  return { title: { absolute: 'Overview' } };
}
export default async function PortalOverviewPage() {
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);
  const [overview, recent, tenant, all, escalations] = await Promise.all([
    getTenantOverview(session.userId, tenantId), listContacts(session.userId, tenantId, 5),
    getTenantFacts(session.userId, tenantId), listContacts(session.userId, tenantId, 200), listOpenEscalations(session.userId, tenantId, 5),
  ]);
  if (!tenant) redirect('/no-access');
  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const needsOnboarding = tenant.workspace_type === 'demo' &&
    !getSavedReceptionistAnswers(await listKnowledge(session.userId, tenantId)).every(Boolean);
  return <PortalOverview receptionistOnboarding={needsOnboarding} tenant={tenant} locale={locale} overview={overview} recent={recent} all={all} escalations={escalations} />;
}
