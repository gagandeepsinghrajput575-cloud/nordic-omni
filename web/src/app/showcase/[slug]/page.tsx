import { CallerDirectory } from '@/components/portal/CallerDirectory';
import { PageHeader } from '@/components/ui/feedback';
import type { ContactRow, OpenEscalation } from '@/lib/db/queries';
import { notFound, redirect } from 'next/navigation';
import { PortalGuide } from '@/components/portal/PortalGuide';
import { PortalOverview } from '@/components/portal/PortalOverview';
import { AppShell } from '@/components/shell/AppShell';
import { ProspectEstimateCard } from '@/components/showcase/ProspectEstimateCard';
import { ProspectReceptionistPreview } from '@/components/showcase/ProspectReceptionistPreview';
import { OwnerAssistantPreview } from '@/components/showcase/OwnerAssistantPreview';
import { ShowcaseIntroVideo } from '@/components/showcase/ShowcaseIntroVideo';
import { getShowcaseBySlug } from '@/lib/data';
import { getServerLocale } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

interface ShowcasePageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ view?: string }>;
}

export async function generateMetadata({ params }: ShowcasePageProps) {
  const record = await getShowcaseBySlug((await params).slug);
  return { title: record ? `Overview · ${record.workspace.name}` : 'Showcase' };
}

export default async function ShowcasePage({ params, searchParams }: ShowcasePageProps) {
  const record = await getShowcaseBySlug((await params).slug);
  if (!record?.showcase.enabled) notFound();

  const { showcase, workspace } = record;
  const slug = encodeURIComponent(workspace.slug);
  const loginHref = `/c/${slug}`;
  if (workspace.kind !== 'demo') redirect(loginHref);

  const previewRoute = `/showcase/${slug}`;
  const locale = await getServerLocale(showcase.language === 'en' ? 'en' : 'da');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => isDanish ? da : en;
  const { view } = await searchParams;
  const leadsHref = `${previewRoute}?view=leads`;
  const chatHref = `${previewRoute}?view=assistant`;
  const activeHref = view === 'leads' ? leadsHref : view === 'assistant' ? chatHref : previewRoute;
  const date = '2026-01-15T10:00:00Z';
  const contacts: ContactRow[] = [
    { id: 'sample-1', full_name: t('Badeværelsesrenovering', 'Bathroom renovation'), pipeline_stage: 'qualified', estimated_value_dkk: 65000 },
    { id: 'sample-2', full_name: t('Køkkenbesigtigelse', 'Kitchen site visit'), pipeline_stage: 'booked', estimated_value_dkk: 28000 },
    { id: 'sample-3', full_name: t('Akut vandlækage', 'Urgent water leak'), pipeline_stage: 'dire_escalated', estimated_value_dkk: 4500 },
  ].map((contact) => ({
    ...contact, phone_number: null, email: null, lead_score: 70, sentiment_score: 0,
    ai_auto_reply_enabled: true, shared_memory_summary: '', preferred_language: locale,
    created_at: date, updated_at: date,
  }));
  const escalations: OpenEscalation[] = [{
    id: 'sample-follow-up', contact_id: null, contact_name: contacts[2].full_name,
    channel: 'phone', reason: 'high_value_emergency', urgency: 3,
    briefing: t('Kunden har lukket for vandet og afventer et opkald.', 'The caller shut off the water and is waiting for a call back.'),
    n8n_status: 'pending', created_at: date,
  }];
  const asset = (value?: string) => (value ?? '').replaceAll('{slug}', slug);

  return (
    <>
      <AppShell
        nav={[
          { href: previewRoute, label: t('I dag', 'Today'), icon: 'dashboard', exact: true },
          { href: leadsHref, label: t('Kunder & Pipeline', 'Leads & Pipeline'), icon: 'users' },
          { href: chatHref, label: t('AI Assistent', 'AI Assistant'), icon: 'messages' },
        ]}
        activeHref={activeHref}
        whiteLabel
        preview
        brandEyebrow={isDanish ? 'Virksomhedsapp' : 'Business App'}
        brandName={workspace.name}
        brandHref={previewRoute}
        toolbar={<PortalGuide tenantName={workspace.name} tenantSlug={workspace.slug} isDanish={isDanish}
          showCaller={false} showLeads={false} showChatbot={false} showSettings={false}
          showIntroVideo previewRoute={previewRoute} />}
      >
        <p className="mb-4 text-[13px] text-[var(--text-secondary)]">
          {t('Forhåndsvisning med eksempeldata', 'Preview with sample data')}
        </p>
        {view === 'leads' ? (
          <div className="space-y-6">
            <PageHeader title={t('Kunder & Pipeline', 'Leads & Pipeline')} />
            <CallerDirectory contacts={contacts} isDanish={isDanish} previewHref={loginHref} />
          </div>
        ) : view === 'assistant' ? (
          <div className="mx-auto max-w-2xl space-y-5">
            <PageHeader title={t('Din AI-assistent', 'Your AI Assistant')} />
            <ProspectReceptionistPreview slug={workspace.slug} language={locale} />
            <OwnerAssistantPreview slug={workspace.slug} language={locale} />
            <ProspectEstimateCard language={locale} />
          </div>
        ) : (
          <PortalOverview tenant={{ id: workspace.id, name: workspace.name, slug: workspace.slug }} locale={locale}
            previewHref={loginHref} previewLeadsHref={leadsHref} previewChatHref={chatHref}
            overview={{ contacts: contacts.length, pipeline_dkk: contacts.reduce((sum, contact) => sum + contact.estimated_value_dkk, 0), booked: 1, dire: 1, calls: 3, messages: 0 }}
            recent={contacts} all={contacts} escalations={escalations} />
        )}
      </AppShell>
      <ShowcaseIntroVideo enabled initiallyOpen={view !== 'assistant'} continueHref={chatHref} companyName={workspace.name} language={locale}
        src={asset(process.env.NEXT_PUBLIC_SHOWCASE_VIDEO_URL)}
        poster={asset(process.env.NEXT_PUBLIC_SHOWCASE_VIDEO_POSTER_URL)}
        subtitles={asset(process.env.NEXT_PUBLIC_SHOWCASE_VIDEO_SUBTITLES_URL)} />
    </>
  );
}
