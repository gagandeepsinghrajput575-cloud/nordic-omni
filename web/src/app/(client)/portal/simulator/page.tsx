import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantFacts } from '@/lib/db/queries';
import { getServerLocale } from '@/lib/i18n/server';
import { isFeatureEnabled } from '@/lib/features/provisioning';
import { PageHeader } from '@/components/ui/feedback';
import { OwnerSimulator } from '@/components/portal/OwnerSimulator';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Simulator' };

export default async function SimulatorPage() {
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);
  const tenant = await getTenantFacts(session.userId, tenantId);
  if (!tenant) redirect('/no-access');
  if (!isFeatureEnabled(tenant, 'ai_caller')) redirect('/portal');

  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => (isDanish ? da : en);

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow={tenant.name}
        title={t('Prøv receptionisten i fred', 'Try the receptionist safely')}
        description={t(
          'Skriv som en kunde og se præcis hvad receptionisten hører, husker og ville gøre. Intet gemmes, ringes op eller sendes.',
          'Type as a customer and see exactly what the receptionist hears, remembers, and would do. Nothing is saved, called or sent.',
        )}
      />
      <OwnerSimulator
        tenantId={tenantId}
        isDanish={isDanish}
        catalog={tenant.pricing_catalog.map((item) => ({ id: item.id, service: item.service }))}
      />
    </div>
  );
}
