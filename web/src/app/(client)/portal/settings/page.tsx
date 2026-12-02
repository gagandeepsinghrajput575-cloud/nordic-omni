import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getAgentConfig, getTenantFacts } from '@/lib/db/queries';
import { listWebhookDeliveries, listWebhooks } from '@/lib/webhooks';
import { WebhookManager } from '@/components/webhooks/WebhookManager';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { PageHeader } from '@/components/ui/feedback';
import { SettingsPanels } from '@/components/portal/SettingsPanels';
import { CostLedgerPanel } from '@/components/portal/CostLedgerPanel';
import { BusinessDetailsForm } from './BusinessDetailsForm';
import { HoursForm, type HoursValue } from './HoursForm';
import { PricingForm, type PriceRow } from './PricingForm';
import { getServerLocale } from '@/lib/i18n/server';
import { isFeatureEnabled } from '@/lib/features/provisioning';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);
  const [tenant, config] = await Promise.all([getTenantFacts(session.userId, tenantId), getAgentConfig(session.userId, tenantId)]);
  if (!tenant) redirect('/no-access');
  if (!isFeatureEnabled(tenant, 'settings')) redirect('/portal');
  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => isDanish ? da : en;
  const hours = (tenant.business_hours ?? {}) as Record<string, HoursValue>;
  const prices = (tenant.pricing_catalog ?? []) as PriceRow[];

  return (
    <div className="space-y-7">
      <PageHeader eyebrow={tenant.name} title={t('Virksomhed & priser', 'Business & pricing')} description={t('De oplysninger, din AI-receptionist bruger til at svare kunderne præcist.', 'The details your AI receptionist uses to give customers an accurate answer.')} />
      <div className="notice notice-info"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden /><p className="text-[12px]">{t('Opdatér dine åbningstider, priser, prisark og meddelelser her — ændringer træder i kraft med det samme for din AI-receptionist.', 'Update your opening hours, prices, cost sheets, and notices here — changes take effect immediately for your AI receptionist.')}</p></div>
      <SettingsPanels isDanish={isDanish}
        business={<BusinessDetailsForm isDanish={isDanish} ownerName={tenant.owner_name} ownerPhone={tenant.owner_phone} ownerEmail={tenant.owner_email} broadcast={tenant.active_broadcast_message ?? ''} />}
        hours={<HoursForm isDanish={isDanish} hours={hours} />}
        pricing={<PricingForm isDanish={isDanish} rows={prices} />}
        economics={<CostLedgerPanel tenantId={tenantId} isDanish={isDanish} />}
        agent={<Card><CardHeader title={t('Receptionistens profil', 'Receptionist profile')} hint={t('Skriv i AI Assistent-chatten, hvis du ønsker ændringer i hilsen eller svarmønster.', 'Message the AI Assistant chat anytime if you want changes to your greeting or script.')} action={<Badge tone="neutral">{t('Aktiv profil', 'Active profile')}</Badge>} /><div className="space-y-5 p-5"><div><h3 className="mb-2 text-[13px] font-medium">{t('Hilsen', 'Greeting')}</h3><p className="surface-raised p-4 text-[13px] leading-6 text-[var(--text-secondary)]">{config?.greeting_script || t('Ingen hilsen sat.', 'No greeting set.')}</p></div><div><h3 className="mb-2 text-[13px] font-medium">{t('Instruktion', 'Instructions')}</h3><p className="surface-raised max-h-[480px] overflow-y-auto whitespace-pre-wrap p-4 text-[13px] leading-6 text-[var(--text-secondary)]">{config?.customer_system_prompt || t('Ingen instruktion sat.', 'No instructions set.')}</p></div></div></Card>}
      />
    </div>
  );
}
