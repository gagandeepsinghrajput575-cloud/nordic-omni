import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantFacts } from '@/lib/db/queries';
import { PageHeader } from '@/components/ui/feedback';
import { buttonClass } from '@/components/ui/form';
import { CreateCallerForm } from './CreateCallerForm';
import { getPortalMetadataContext, getServerLocale } from '@/lib/i18n/server';
import { isFeatureEnabled } from '@/lib/features/provisioning';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPortalMetadataContext();
  return { title: locale === 'da' ? 'Ny kunde' : 'New caller' };
}

export default async function NewCallerPage() {
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);
  const tenant = await getTenantFacts(session.userId, tenantId);
  if (!tenant) redirect('/no-access');
  if (!isFeatureEnabled(tenant, 'leads_crm')) redirect('/portal');
  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => isDanish ? da : en;
  return (
    <div className="space-y-7">
      <PageHeader eyebrow={t('Ny kunde', 'New caller')} title={t('Opret en kunde', 'Create a caller')} description={t('Tilføj kontaktoplysninger og kontekst, så AI-receptionisten kan hjælpe kunden personligt.', 'Add contact details and context so the AI receptionist can help this caller personally.')} actions={<Link href="/portal/leads" className={buttonClass('ghost', 'sm')}><ArrowLeft size={13} />{t('Alle kunder', 'All callers')}</Link>} />
      <CreateCallerForm isDanish={isDanish} />
    </div>
  );
}
