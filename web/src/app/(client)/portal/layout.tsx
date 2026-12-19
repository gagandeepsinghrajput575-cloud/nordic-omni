import type { Metadata } from 'next';
import { ArrowLeft, Eye, Phone, PhoneOff } from 'lucide-react';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantFacts } from '@/lib/db/queries';
import { aiAnswersCalls, receptionModeOrDefault } from '@/lib/db/telephony';
import { AppShell, type NavItem } from '@/components/shell/AppShell';
import { CapturePortalInstallPrompt } from '@/components/portal/PwaInstallPrompt';
import { ReceptionistToggle } from '@/components/portal/ReceptionistToggle';
import { ShowcaseIntroVideo } from '@/components/showcase/ShowcaseIntroVideo';
import { PortalGuide } from '@/components/portal/PortalGuide';
import { GlobalPortalAiDock } from '@/components/portal/GlobalPortalAiDock';
import { Badge } from '@/components/ui/core';
import { getServerLocale } from '@/lib/i18n/server';
import { LocaleProvider } from '@/lib/i18n/LocaleContext';
import { getDictionary } from '@/lib/i18n/locale';
import { filterClientNavigation, isFeatureEnabled, type FeatureKey } from '@/lib/features/provisioning';
import { setPreviewReceptionistAction } from './reception-actions';

export async function generateMetadata(): Promise<Metadata> {
  try {
    const session = await requireUser();
    const { tenantId } = await resolvePortalTenant(session);
    const tenant = await getTenantFacts(session.userId, tenantId);
    if (tenant?.name) {
      return {
        title: {
          default: tenant.name,
          template: `%s · ${tenant.name}`,
        },
      };
    }
  } catch {
    // Fallback to neutral title
  }
  return {
    title: {
      default: 'Workspace',
      template: '%s · Workspace',
    },
  };
}

export default async function ClientLayout({ children }: { children: React.ReactNode }) {
  const session = await requireUser();
  const { tenantId, isAgencyPreview, isDemoView } = await resolvePortalTenant(session);
  const tenant = await getTenantFacts(session.userId, tenantId);
  if (!tenant) redirect(isAgencyPreview ? '/agency' : '/no-access');

  const showIntroVideo = isAgencyPreview && tenant.workspace_type === 'demo';
  // The receptionist switch is the one write a demo audience may make. It is
  // offered in both agency preview and the public demo link, but only for demo
  // workspaces; the server action and DB write re-check all of that.
  const canToggleReceptionist =
    tenant.workspace_type === 'demo' &&
    (isAgencyPreview || Boolean(isDemoView)) &&
    !session.isLocalViewerFallback;
  const receptionistOn = aiAnswersCalls(receptionModeOrDefault(tenant.reception_mode));
  const videoAsset = (value?: string) => (value ?? '').replaceAll('{slug}', encodeURIComponent(tenant.slug));
  const tenantDefault = tenant.default_language === 'da-DK' ? 'da' : 'en';
  const locale = await getServerLocale(tenantDefault);
  const dict = getDictionary(locale);
  const isDanish = locale === 'da';
  const showSettings = isFeatureEnabled(tenant, 'settings');
  const showCaller = isFeatureEnabled(tenant, 'ai_caller');
  const showLeads = isFeatureEnabled(tenant, 'leads_crm');
  const showChatbot = isFeatureEnabled(tenant, 'chatbot');

  const allNav: Array<NavItem & { featureKey?: FeatureKey }> = [
    { href: '/portal', label: isDanish ? 'I dag' : 'Today', icon: 'dashboard', exact: true },
    { href: '/portal/leads', label: isDanish ? 'Kunder & Pipeline' : 'Leads & Pipeline', icon: 'users', featureKey: 'leads_crm' },
    { href: '/portal/chat', label: isDanish ? 'AI Assistent' : 'AI Assistant', icon: 'messages', featureKey: 'chatbot' },
    { href: '/portal/simulator', label: isDanish ? 'AI-receptionist' : 'AI receptionist', icon: 'bot', featureKey: 'ai_caller' },
    { href: '/portal/settings', label: isDanish ? 'Indstillinger' : 'Settings', icon: 'settings', featureKey: 'settings' },
  ];
  const nav: NavItem[] = filterClientNavigation(allNav, tenant);
  const phoneTabs: NavItem[] = [
    { href: '/portal', label: isDanish ? 'Hjem' : 'Home', icon: 'dashboard', exact: true },
    ...(showLeads
      ? [
          { href: '/portal/leads', label: isDanish ? 'Kunder' : 'Callers', icon: 'users' as const },
          ...(showChatbot
            ? [{ href: '/portal/chat', label: isDanish ? 'Assistent' : 'Assistant', icon: 'messages' as const }]
            : []),
          // Quotes are built and approved on the booked lead, so the tab
          // opens that existing surface filtered to booked jobs.
          { href: '/portal/leads?stage=booked', label: isDanish ? 'Tilbud' : 'Quotes', icon: 'quotes' as const },
        ]
      : showChatbot
        ? [{ href: '/portal/chat', label: isDanish ? 'Assistent' : 'Assistant', icon: 'messages' as const }]
        : []),
  ];

  const previewBanner = isAgencyPreview ? (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 py-2 text-[12px] text-[var(--text)]">
      <span className="inline-flex items-center gap-2 font-medium">
        <Eye size={14} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
        <span>
          {isDanish ? (
            <>Forhåndsvisning fra agenturet - du ser <strong>{tenant.name}</strong>s selvstændige kundeapp (/c/{tenant.slug})</>
          ) : (
            <>Agency Preview — Viewing <strong>{tenant.name}</strong>&apos;s standalone client app (/c/{tenant.slug})</>
          )}
        </span>
      </span>
      <a
        href={`/api/agency/preview-portal?exit=1&returnTo=${tenant.id}`}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-raised)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]"
      >
        <ArrowLeft size={12} aria-hidden />
        {isDanish ? 'Tilbage til agenturet' : 'Exit to Agency Console'}
      </a>
    </div>
  ) : undefined;

  return (
    // The root provider defaults to English; this workspace renders in the
    // tenant's language on the server, so pin the client context to match.
    <LocaleProvider initialLocale={locale}>
    <>
      <link rel="manifest" href={`/c/${encodeURIComponent(tenant.slug)}/manifest.webmanifest`} />
      {showIntroVideo ? (
        <ShowcaseIntroVideo enabled initiallyOpen={false} companyName={tenant.name} language={locale}
          src={videoAsset(process.env.NEXT_PUBLIC_SHOWCASE_VIDEO_URL)}
          poster={videoAsset(process.env.NEXT_PUBLIC_SHOWCASE_VIDEO_POSTER_URL)}
          subtitles={videoAsset(process.env.NEXT_PUBLIC_SHOWCASE_VIDEO_SUBTITLES_URL)} />
      ) : null}
      <CapturePortalInstallPrompt />
      <AppShell
        nav={nav}
        phoneTabs={phoneTabs}
        whiteLabel
        banner={previewBanner}
        brandEyebrow={isDanish ? 'Virksomhedsapp' : 'Business App'}
        brandName={tenant.name}
        brandHref="/portal"
        accountEmail={session.email}
        canSignOut={!session.isDemoViewer}
        toolbar={
          <div className="flex items-center gap-2">
            {isDemoView ? (
              <Badge tone="neutral">{isDanish ? 'Demodata' : 'Demo data'}</Badge>
            ) : null}
            <PortalGuide
              tenantName={tenant.name}
              tenantSlug={tenant.slug}
              isDanish={isDanish}
              showCaller={showCaller}
              showLeads={showLeads}
              showChatbot={showChatbot}
              showSettings={showSettings}
              showIntroVideo={showIntroVideo}
            />
            {canToggleReceptionist ? (
              <ReceptionistToggle
                tenantId={tenant.id}
                enabled={receptionistOn}
                isDanish={isDanish}
                action={setPreviewReceptionistAction}
              />
            ) : (
              <Badge tone={receptionistOn ? 'success' : 'neutral'} dot>
                {isDanish ? (receptionistOn ? 'AI-receptionist aktiv' : 'AI-receptionist fra') : (receptionistOn ? 'AI Receptionist Live' : 'AI Receptionist Off')}
              </Badge>
            )}
          </div>
        }
        footer={
          <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--text-secondary)]">
            <div className="flex min-w-0 items-center gap-2">
              {tenant.flynumber_did ? (
                <Phone size={14} strokeWidth={1.7} className="shrink-0" aria-hidden />
              ) : (
                <PhoneOff size={14} strokeWidth={1.7} className="shrink-0" aria-hidden />
              )}
              <span className="truncate">
                {tenant.flynumber_did || dict.shell.browserCallsOnly}
              </span>
            </div>
          </div>
        }
      >
        {children}
      </AppShell>
      {showChatbot ? (
        <GlobalPortalAiDock
          tenantId={tenant.id}
          tenantName={tenant.name}
          isDanish={isDanish}
        />
      ) : null}
    </>
    </LocaleProvider>
  );
}
