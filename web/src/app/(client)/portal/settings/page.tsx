import { Suspense } from 'react';
import type { Metadata } from 'next';
import { TranslatableText } from '@/components/portal/TranslatableText';
import { PwaInstallPrompt } from '@/components/portal/PwaInstallPrompt';
import Link from 'next/link';
import { receptionistKnowledgeTitles, receptionistTopics } from '@/lib/receptionist-onboarding';
import { redirect } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getAgentConfig, getTenantFacts, listKnowledge } from '@/lib/db/queries';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { Term } from '@/components/ui/Term';
import { PageHeader } from '@/components/ui/feedback';
import { SettingsPanels } from '@/components/portal/SettingsPanels';
import { CostLedgerPanel } from '@/components/portal/CostLedgerPanel';
import { QuotePreferencesPanel } from '@/components/portal/QuotePreferencesPanel';
import { parseCustomQuotePrefContent } from '@/lib/copilot/tenant-actions';
import { BusinessDetailsForm } from './BusinessDetailsForm';
import { HoursForm, type HoursValue } from './HoursForm';
import { PricingForm, type PriceRow } from './PricingForm';
import { getPortalMetadataContext, getServerLocale } from '@/lib/i18n/server';
import { localizeReceptionistProfile } from '@/lib/i18n/receptionist-profile';
import { isFeatureEnabled } from '@/lib/features/provisioning';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPortalMetadataContext();
  return { title: locale === 'da' ? 'Indstillinger' : 'Settings' };
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const { view } = await searchParams;
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);
  const [tenant, config, knowledge] = await Promise.all([
    getTenantFacts(session.userId, tenantId),
    getAgentConfig(session.userId, tenantId),
    listKnowledge(session.userId, tenantId),
  ]);
  if (!tenant) redirect('/no-access');
  const canViewSettings = isFeatureEnabled(tenant, 'settings');
  if (!canViewSettings && view !== 'knowledge') redirect('/portal');
  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => isDanish ? da : en;
  const hours = (tenant.business_hours ?? {}) as Record<string, HoursValue>;
  const prices = (tenant.pricing_catalog ?? []) as PriceRow[];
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

  const knowledgePanel = (
    <Card>
      <CardHeader
        title={<Term k="knowledgeBase">{t('Vidensbase', 'Knowledge Base')}</Term>}
        hint={t('Her kan du se de oplysninger, der er gemt til din AI.', 'See the information saved for your AI.')}
        action={<Badge tone="accent">{knowledge.length}</Badge>}
      />
      {knowledge.length === 0 ? (
        <p className="p-5 text-sm text-[var(--muted)]">{t('Der er endnu ingen gemte oplysninger.', 'No knowledge has been saved yet.')}</p>
      ) : (
        <ul className="divide-y divide-[var(--line)]">
          {knowledge.map((item) => {
            const topic = receptionistTopics[receptionistKnowledgeTitles.indexOf(item.title)];
            return (
              <li key={item.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">{topic ? topic[isDanish ? 0 : 1] : item.title}</p>
                  {!item.is_active && <Badge tone="neutral">{t('Inaktiv', 'Inactive')}</Badge>}
                  {topic && isFeatureEnabled(tenant, 'chatbot') && (
                    <Link className="text-sm text-[var(--accent-primary)] underline underline-offset-4" href={`/portal/chat?view=chat&editKnowledge=${item.id}`}>
                      {t('Ret i chat', 'Edit in chat')}
                    </Link>
                  )}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[var(--text-secondary)]"><TranslatableText text={item.content} /></p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );

  if (!canViewSettings) return knowledgePanel;

  return (
    <div className="space-y-7">
      <PageHeader actions={<PwaInstallPrompt appName={tenant.name} isDanish={isDanish} settingsAction />} eyebrow={tenant.name} title={t('Manuelle indstillinger & priser', 'Manual settings & pricing')} description={t('Du kan styre det meste i AI-chatten — brug denne side, når du vil tjekke eller rette manuelt.', 'You can control most things in AI chat — use this page whenever you want to inspect or edit manually.')} />
      <div className="notice notice-info"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden /><p className="text-[12px]">{t('Opdatér dine åbningstider, priser, prisark og meddelelser her — ændringer træder i kraft med det samme for din AI-receptionist.', 'Update your opening hours, prices, cost sheets, and notices here — changes take effect immediately for your AI receptionist.')}</p></div>
      <SettingsPanels isDanish={isDanish} initialSection={view === 'knowledge' ? 'knowledge' : 'business'} knowledge={knowledgePanel}
        business={<BusinessDetailsForm isDanish={isDanish} ownerName={tenant.owner_name} ownerPhone={tenant.owner_phone} ownerEmail={tenant.owner_email} broadcast={tenant.active_broadcast_message ?? ''} autoReviewEnabled={Boolean(tenant.auto_review_enabled)} />}
        hours={<HoursForm isDanish={isDanish} hours={hours} />}
        pricing={<PricingForm isDanish={isDanish} rows={prices} />}
        economics={<CostLedgerPanel tenantId={tenantId} isDanish={isDanish} />}
        agent={
          <div className="space-y-5">
            <QuotePreferencesPanel initialPreferences={quotePreferences} isDanish={isDanish} tenantId={tenantId} />
            <Suspense key={locale} fallback={<p role="status" className="p-5 text-sm text-[var(--text-secondary)]">
              {t('Indlæser receptionistens profil…', 'Loading receptionist profile…')}
            </p>}>
              <ReceptionistProfile locale={locale} config={config} />
            </Suspense>
          </div>
        }
      />
    </div>
  );
}


async function ReceptionistProfile({
  locale,
  config,
}: {
  locale: Awaited<ReturnType<typeof getServerLocale>>;
  config: Awaited<ReturnType<typeof getAgentConfig>>;
}) {
  const receptionistProfile = await localizeReceptionistProfile(locale, config);
  const t = (da: string, en: string) => locale === 'da' ? da : en;
  return (
    <Card><CardHeader title={t('Receptionistens profil', 'Receptionist profile')} hint={t('Skriv i AI Assistent-chatten, hvis du ønsker ændringer i hilsen eller svarmønster.', 'Message the AI Assistant chat anytime if you want changes to your greeting or script.')} action={<Badge tone="neutral">{t('Aktiv profil', 'Active profile')}</Badge>} /><div className="space-y-5 p-5"><div><h3 className="mb-2 text-[13px] font-medium">{t('Hilsen', 'Greeting')}</h3><p className="surface-raised p-4 text-[13px] leading-6 text-[var(--text-secondary)]">{receptionistProfile?.greeting ?? t('Ingen hilsen sat.', 'No greeting set.')}</p></div><div><h3 className="mb-2 text-[13px] font-medium">{t('Instruktion', 'Instructions')}</h3><p className="surface-raised max-h-[480px] overflow-y-auto whitespace-pre-wrap p-4 text-[13px] leading-6 text-[var(--text-secondary)]">{receptionistProfile?.instructions ?? t('Ingen instruktion sat.', 'No instructions set.')}</p></div></div></Card>
  );
}
