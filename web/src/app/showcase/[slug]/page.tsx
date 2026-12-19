import { Suspense } from 'react';
import { CallerDirectory } from '@/components/portal/CallerDirectory';
import { PageHeader } from '@/components/ui/feedback';
import type { ContactRow, OpenEscalation } from '@/lib/db/queries';
import { notFound, redirect } from 'next/navigation';
import { PortalGuide } from '@/components/portal/PortalGuide';
import { PortalOverview } from '@/components/portal/PortalOverview';
import { AppShell } from '@/components/shell/AppShell';
import { ProspectJourneyAssistant } from '@/components/showcase/ProspectJourneyAssistant';
import { ShowcaseIntroVideo } from '@/components/showcase/ShowcaseIntroVideo';
import { ShowcaseSettingsPreview } from '@/components/showcase/ShowcaseSettingsPreview';
import { ShowcaseExperience } from '@/components/showcase/ShowcaseExperience';
import { getHours, getKnowledge, getOpenState, getShowcaseBySlug } from '@/lib/data';
import { loadShowcasePortfolio } from '@/lib/showcase/showcase-portfolio';
import { getProspectWebsiteFacts } from '@/lib/showcase/public-website-facts';
import { getServerLocale } from '@/lib/i18n/server';
import { LocaleProvider } from '@/lib/i18n/LocaleContext';

export const dynamic = 'force-dynamic';

interface ShowcasePageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ view?: string; p?: string; section?: string; panel?: string }>;
}

export async function generateMetadata({ params }: ShowcasePageProps) {
  const record = await getShowcaseBySlug((await params).slug);
  const locale = await getServerLocale(record?.showcase.language === 'en' ? 'en' : 'da');
  return {
    title: { absolute: record ? `${locale === 'da' ? 'Overblik' : 'Overview'} · ${record.workspace.name}` : 'Showcase' },
    description: locale === 'da' ? 'Prøv receptionisten, se kundehenvendelser og gennemgå tilbud.' : 'Try the receptionist, explore enquiries and review quotes.',
  };
}

async function WebsiteFacts({ workspaceId, isDanish }: { workspaceId: string; isDanish: boolean }) {
  const facts = await getProspectWebsiteFacts(workspaceId).catch(() => []);
  if (!facts.length) return null;
  return (
    <div className="space-y-1 text-[12px] text-[var(--text-secondary)]">
      <p className="font-medium text-[var(--text)]">
        {isDanish ? 'Fra din hjemmeside (udgangspunkt):' : 'From your website (starting point):'}
      </p>
      <ul className="list-disc space-y-1 pl-5">
        {facts.slice(0, 4).map((fact, idx) => <li key={idx} className="break-words">{fact}</li>)}
      </ul>
    </div>
  );
}

const SAMPLE_DATE = '2026-01-15T10:00:00Z';

export default async function ShowcasePage({ params, searchParams }: ShowcasePageProps) {
  const record = await getShowcaseBySlug((await params).slug);
  if (!record?.showcase.enabled) notFound();

  const { showcase, workspace } = record;
  const slug = encodeURIComponent(workspace.slug);
  const loginHref = `/c/${slug}`;
  const { view: requestedView, p, section, panel } = await searchParams;
  if (workspace.kind !== 'demo') redirect(loginHref);

  // The bare demo link is the product itself: open the client portal in
  // read-only demo mode, exactly like the agency's "Preview client app", but
  // without any agency console or preview banner. Explicit views (and a saved
  // personalized `?p=` link) keep the full sales showcase below.
  if (!requestedView && !p && !section && !panel) {
    redirect(`/api/demo/${slug}?next=/portal`);
  }

  const previewRoute = `/showcase/${slug}`;
  const locale = await getServerLocale(showcase.language === 'en' ? 'en' : 'da');

  // Classic voice-first experience (?view=classic), restored from history.
  const [hours, knowledge] = await Promise.all([getHours(workspace.id), getKnowledge(workspace.id)]);
  const openState = getOpenState(hours, workspace.timezone);
  const activeKnowledge = knowledge.filter((item) => item.enabled).length;
  const greetingNameMatch = (workspace.greetingDa || workspace.greetingEn || '').match(
    /(?:mit navn er|jeg hedder|my name is|this is)\s+([A-ZÆØÅ][a-zæøå]+)/i,
  );
  const displayAgentName = greetingNameMatch?.[1] ?? workspace.agentName ?? workspace.name;
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => isDanish ? da : en;
  // Render the question with the page. Video and voice remain explicit choices.
  const view = !requestedView || requestedView === 'overview' ? 'assistant' : requestedView;
  const overviewHref = `${previewRoute}?view=dashboard`;
  // Only use a short, explicitly public place label. Never infer coverage from an address.
  const serviceArea = knowledge.find(item =>
    item.enabled && item.id.startsWith('k_item_') &&
    /^public website:\s*(?:service area|serviceområde|dækningsområde|køreområde|by|city)$/i.test(item.title.trim()) &&
    /^(?:\d{4} )?\p{Lu}[\p{L}-]*(?: \p{Lu}[\p{L}-]*){0,3}$/u.test(item.content.trim()) &&
    item.content.trim().length <= 48
  )?.content.trim();
  const initialSettingsSection = section === 'hours' || section === 'knowledge' ? section : null;
  const leadsHref = `${previewRoute}?view=leads`;
  const chatHref = `${previewRoute}?view=assistant`;
  const editHref = `${chatHref}&panel=chat`;
  const settingsHref = `${previewRoute}?view=settings`;
  const activeHref =
    view === 'leads'
      ? leadsHref
      : view === 'assistant'
        ? chatHref
        : view === 'settings'
          ? settingsHref
          : overviewHref;
  const showsPortfolio = view === 'leads' || (view !== 'assistant' && view !== 'settings' && view !== 'classic');
  const portfolio = showsPortfolio
    ? await loadShowcasePortfolio(workspace.id).catch(() => ({
        contacts: [] as ContactRow[],
        escalations: [] as OpenEscalation[],
        calls: 0,
        messages: 0,
      }))
    : { contacts: [] as ContactRow[], escalations: [] as OpenEscalation[], calls: 0, messages: 0 };
  // One coherent fallback, used only when the demo workspace has no contacts.
  const sampleContact: ContactRow = {
    id: 'sample-1',
    full_name: t('Mette Lindholm · Badeværelse', 'Mette Lindholm · Bathroom renovation'),
    phone_number: '+45 24 81 33 10',
    email: 'mette.lindholm@example.dk',
    pipeline_stage: 'qualified',
    estimated_value_dkk: 65000,
    lead_score: 84,
    shared_memory_summary: t(
      'Ringede om renovering af 7 m² badeværelse i 2800 Lyngby. Ønsker nye fliser, gulvvarme og vådrumssikring. Fleksibel opstart i næste måned — afventer besigtigelse.',
      'Called about renovating a 7 m² bathroom in 2800 Lyngby. Wants new tiles, underfloor heating, and wet-room membrane. Flexible start next month — ready for site visit.',
    ),
    sentiment_score: 0,
    ai_auto_reply_enabled: true,
    preferred_language: locale,
    created_at: SAMPLE_DATE,
    updated_at: SAMPLE_DATE,
  };
  const contacts: ContactRow[] = portfolio.contacts.length ? portfolio.contacts : [sampleContact];
  const escalations = portfolio.escalations;
  const asset = (value?: string) => (value ?? '').replaceAll('{slug}', slug);
  const websiteFacts = view === 'settings'
    ? await getProspectWebsiteFacts(workspace.id).catch(() => [])
    : [];

  const contactPhone = process.env.NEXT_PUBLIC_CONTACT_PHONE?.trim() || '+45 32 33 16 10';
  const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim();
  const contactWhatsapp = process.env.NEXT_PUBLIC_CONTACT_WHATSAPP?.trim() || '';
  const contactTelHref = `tel:${contactPhone.replace(/[^\d+]/g, '')}`;

  return (
    // The root provider defaults to English; this subtree is rendered
    // server-side in the showcase's own language, so pin the client context to
    // the same locale or client components flip language mid-page.
    <LocaleProvider initialLocale={locale}>
      <div>
      <AppShell
        nav={[
          { href: overviewHref, label: t('I dag', 'Today'), icon: 'dashboard', exact: true },
          { href: leadsHref, label: t('Kunder & Pipeline', 'Leads & Pipeline'), icon: 'users' },
          { href: chatHref, label: t('AI Assistent', 'AI Assistant'), icon: 'messages' },
          { href: settingsHref, label: t('Indstillinger', 'Settings'), icon: 'settings' },
        ]}
        activeHref={activeHref}
        whiteLabel
        preview
        showThemeControls={false}
        brandEyebrow={isDanish ? 'Virksomhedsapp' : 'Business App'}
        brandName={workspace.name}
        brandHref={overviewHref}
        toolbar={<PortalGuide tenantName={workspace.name} tenantSlug={workspace.slug} isDanish={isDanish}
          showCaller={false} showLeads={false} showChatbot={false} showSettings
          showIntroVideo previewRoute={previewRoute} />}
        footer={
          <div className="space-y-1.5 text-[12px]">
            <a
              href={contactTelHref}
              className="flex items-center gap-2 font-medium text-[var(--accent-primary)] hover:underline"
            >
              <span>{contactPhone}</span>
            </a>
            {contactEmail && <a
              href={`mailto:${contactEmail}`}
              className="block truncate text-[var(--text-secondary)] hover:text-[var(--text)] hover:underline"
            >
              {contactEmail}
            </a>}
          </div>
        }
      >
        {view !== 'assistant' && view !== 'settings' && view !== 'classic' && (
          <p className="mb-4 text-[13px] text-[var(--text-secondary)]">
            {t('Forhåndsvisning med eksempeldata', 'Preview with sample data')}
          </p>
        )}
        {view === 'classic' ? (
          <div data-guide="showcase-hero">
            <ShowcaseExperience
              slug={showcase.slug}
              workspaceSlug={workspace.slug}
              workspaceName={workspace.name}
              agentName={displayAgentName}
              greetingDa={workspace.greetingDa}
              greetingEn={workspace.greetingEn}
              initialLanguage={locale}
              allowDanish
              allowEnglish
              openState={openState}
              escalationPhone={workspace.escalationPhone}
              knowledgeCount={activeKnowledge}
            />
          </div>
        ) : view === 'leads' ? (
          <div className="space-y-6">
            <PageHeader
              eyebrow={t('Samlede henvendelser', 'Organized enquiries')}
              title={t('Kunder & Pipeline', 'Leads & Pipeline')}
              description={t(
                'Hvert opkald og hver besked lander som en samlet sag med opsummering, anslået værdi og ét klik til opkald eller tilbud. Klik på en sag for at åbne detaljerne.',
                'Every call and message lands as an organized case with a summary, estimated value, and one-tap callback or quote handoff. Click any lead to inspect the dossier.',
              )}
            />
            <CallerDirectory contacts={contacts} isDanish={isDanish} previewHref={loginHref} previewQuoteHref={editHref} />
          </div>
        ) : view === 'settings' ? (
          <ShowcaseSettingsPreview
            slug={workspace.slug}
            companyName={workspace.name}
            isDanish={isDanish}
            websiteFacts={websiteFacts}
            chatHref={editHref}
            loginHref={loginHref}
            initialSection={initialSettingsSection}
          />
        ) : view === 'assistant' ? (
          <div className="mx-auto max-w-3xl">
            <ProspectJourneyAssistant
              slug={workspace.slug}
              companyName={workspace.name}
              language={locale}
              websiteFacts={
                <Suspense fallback={null}>
                  <WebsiteFacts workspaceId={workspace.id} isDanish={isDanish} />
                </Suspense>
              }
              initialToken={p ?? null}
              serviceArea={serviceArea}
              initialPanel={panel === 'call' ? 'prospect-call' : 'prospect-chat'}
            />
          </div>
        ) : (
          <PortalOverview tenant={{ id: workspace.id, name: workspace.name, slug: workspace.slug }} locale={locale}
            previewHref={loginHref} previewLeadsHref={leadsHref} previewChatHref={editHref}
            overview={{
              contacts: contacts.length,
              pipeline_dkk: contacts.reduce((sum, contact) => sum + contact.estimated_value_dkk, 0),
              booked: contacts.filter((contact) => contact.pipeline_stage === 'booked').length,
              dire: escalations.filter((escalation) => escalation.urgency >= 4).length,
              calls: portfolio.calls,
              messages: portfolio.messages,
            }}
            recent={contacts} escalations={escalations} />
        )}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-4 py-3 text-[12.5px]">
          <span className="font-medium text-[var(--text)]">
            {t('Kontakt os direkte', 'Contact us directly')}
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={contactTelHref}
              className="inline-flex min-h-[36px] items-center rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-1.5 font-medium text-[var(--accent-primary)] hover:opacity-90"
            >
              {t(`Ring ${contactPhone}`, `Call ${contactPhone}`)}
            </a>
            {contactEmail && <a
              href={`mailto:${contactEmail}`}
              className="inline-flex min-h-[36px] items-center rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] px-3 py-1.5 text-[var(--text)] hover:border-[var(--border-control)]"
            >
              {contactEmail}
            </a>}
            {contactWhatsapp ? (
              <a
                href={contactWhatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[36px] items-center rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3 py-1.5 font-medium text-[var(--accent-primary)]"
              >
                WhatsApp
              </a>
            ) : null}
          </div>
        </div>
      </AppShell>
      </div>
      <ShowcaseIntroVideo enabled initiallyOpen={false} assistantMounted={view === 'assistant'}
        continueHref={p ? `${editHref}&p=${encodeURIComponent(p)}` : editHref} companyName={workspace.name} language={locale}
        src={asset(process.env.NEXT_PUBLIC_SHOWCASE_VIDEO_URL)}
        poster={asset(process.env.NEXT_PUBLIC_SHOWCASE_VIDEO_POSTER_URL)}
        subtitles={asset(process.env.NEXT_PUBLIC_SHOWCASE_VIDEO_SUBTITLES_URL)} />
    </LocaleProvider>
  );
}
