import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getAgentConfig, getTenantFacts, listKnowledge } from '@/lib/db/queries';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { PageHeader } from '@/components/ui/feedback';
import { SettingsPanels } from '@/components/portal/SettingsPanels';
import { CostLedgerPanel } from '@/components/portal/CostLedgerPanel';
import { QuotePreferencesPanel } from '@/components/portal/QuotePreferencesPanel';
import { parseCustomQuotePrefContent } from '@/lib/copilot/tenant-actions';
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
  const [tenant, config, knowledge] = await Promise.all([
    getTenantFacts(session.userId, tenantId),
    getAgentConfig(session.userId, tenantId),
    listKnowledge(session.userId, tenantId).catch(() => []),
  ]);
  if (!tenant) redirect('/no-access');
  if (!isFeatureEnabled(tenant, 'settings')) redirect('/portal');
  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => isDanish ? da : en;
  const hours = (tenant.business_hours ?? {}) as Record<string, HoursValue>;
  const prices = (tenant.pricing_catalog ?? []) as PriceRow[];
  const savedBook = knowledge.filter(
    (item) => item.is_active && (item.category === 'owner_preference' || item.category === 'researched_resource'),
  );
  const quotePreferences = knowledge
    .filter((item) => item.is_active && item.category === 'quote_measurement_preference')
    .map((item) => {
      const parsed = parseCustomQuotePrefContent(item.content, item.title);
      return {
        id: item.id,
        projectType: parsed.projectType,
        questions: parsed.questions,
      };
    });

  return (
    <div className="space-y-7">
      <PageHeader eyebrow={tenant.name} title={t('Manuelle indstillinger & priser', 'Manual settings & pricing')} description={t('Du kan styre det meste i AI-chatten — brug denne side, når du vil tjekke eller rette manuelt.', 'You can control most things in AI chat — use this page whenever you want to inspect or edit manually.')} />
      <div className="notice notice-info"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden /><p className="text-[12px]">{t('Opdatér dine åbningstider, priser, prisark og meddelelser her — ændringer træder i kraft med det samme for din AI-receptionist.', 'Update your opening hours, prices, cost sheets, and notices here — changes take effect immediately for your AI receptionist.')}</p></div>
      <SettingsPanels isDanish={isDanish}
        business={<BusinessDetailsForm isDanish={isDanish} ownerName={tenant.owner_name} ownerPhone={tenant.owner_phone} ownerEmail={tenant.owner_email} broadcast={tenant.active_broadcast_message ?? ''} autoReviewEnabled={Boolean(tenant.auto_review_enabled)} />}
        hours={<HoursForm isDanish={isDanish} hours={hours} />}
        pricing={<PricingForm isDanish={isDanish} rows={prices} />}
        economics={<CostLedgerPanel tenantId={tenantId} isDanish={isDanish} />}
        agent={
          <div className="space-y-5">
            <QuotePreferencesPanel initialPreferences={quotePreferences} isDanish={isDanish} />
            <Card>
              <CardHeader
                title={t('Din faste AI-regelbog', 'Your saved AI rulebook')}
                hint={t('Skriv "Brug dette: ..." eller "Glem regel ..." i AI Assistent-chatten for at opdatere.', 'Say "Use this: ..." or "Forget rule ..." in AI Assistant chat to update anytime.')}
                action={<Badge tone="accent">{savedBook.length}</Badge>}
              />
              {savedBook.length === 0 ? (
                <p className="p-5 text-[13px] text-[var(--muted)]">
                  {t('Ingen faste regler gemt endnu. Fortæl din AI-assistent en regel én gang, så dukker den op her.', 'No standing rules saved yet. Tell your AI Assistant a rule once and it will appear here.')}
                </p>
              ) : (
                <ul className="divide-y divide-[var(--line)]">
                  {savedBook.map((item) => (
                    <li key={item.id} className="px-5 py-3.5">
                      <p className="text-[12.5px] font-medium text-[var(--text)]">{item.title.replace(/^Preference:\s*/i, '')}</p>
                      <p className="mt-1 whitespace-pre-wrap text-[12px] leading-5 text-[var(--text-secondary)]">{item.content}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card><CardHeader title={t('Receptionistens profil', 'Receptionist profile')} hint={t('Skriv i AI Assistent-chatten, hvis du ønsker ændringer i hilsen eller svarmønster.', 'Message the AI Assistant chat anytime if you want changes to your greeting or script.')} action={<Badge tone="neutral">{t('Aktiv profil', 'Active profile')}</Badge>} /><div className="space-y-5 p-5"><div><h3 className="mb-2 text-[13px] font-medium">{t('Hilsen', 'Greeting')}</h3><p className="surface-raised p-4 text-[13px] leading-6 text-[var(--text-secondary)]">{config?.greeting_script || t('Ingen hilsen sat.', 'No greeting set.')}</p></div><div><h3 className="mb-2 text-[13px] font-medium">{t('Instruktion', 'Instructions')}</h3><p className="surface-raised max-h-[480px] overflow-y-auto whitespace-pre-wrap p-4 text-[13px] leading-6 text-[var(--text-secondary)]">{config?.customer_system_prompt || t('Ingen instruktion sat.', 'No instructions set.')}</p></div></div></Card>
          </div>
        }
      />
    </div>
  );
}
