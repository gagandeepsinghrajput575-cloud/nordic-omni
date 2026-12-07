import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft, Eye, Phone, PhoneOff, Settings } from 'lucide-react';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantFacts } from '@/lib/db/queries';
import { AppShell, type NavItem } from '@/components/shell/AppShell';
import { PwaInstallPrompt } from '@/components/portal/PwaInstallPrompt';
import { PortalGuide } from '@/components/portal/PortalGuide';
import { Badge } from '@/components/ui/core';
import { getServerLocale } from '@/lib/i18n/server';
import { getDictionary } from '@/lib/i18n/locale';
import { filterClientNavigation, isFeatureEnabled, type FeatureKey } from '@/lib/features/provisioning';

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
  const { tenantId, isAgencyPreview } = await resolvePortalTenant(session);
  const tenant = await getTenantFacts(session.userId, tenantId);
  if (!tenant) redirect(isAgencyPreview ? '/agency' : '/no-access');

  const tenantDefault = tenant.default_language === 'da-DK' ? 'da' : 'en';
  const locale = await getServerLocale(tenantDefault);
  const dict = getDictionary(locale);
  const isDanish = locale === 'da';
  const showSettings = isFeatureEnabled(tenant, 'settings');
  const showCaller = isFeatureEnabled(tenant, 'ai_caller');
  const showLeads = isFeatureEnabled(tenant, 'leads_crm');
  const showChatbot = isFeatureEnabled(tenant, 'chatbot');

  // Keep daily navigation focused on the 3 core screens; manual edits live behind the subtle Settings gear.
  const allNav: Array<NavItem & { featureKey?: FeatureKey }> = [
    { href: '/portal', label: isDanish ? 'I dag' : 'Today', icon: 'dashboard', exact: true },
    { href: '/portal/leads', label: isDanish ? 'Kunder & Pipeline' : 'Leads & Pipeline', icon: 'users', featureKey: 'leads_crm' },
    { href: '/portal/chat', label: isDanish ? 'AI Assistent' : 'AI Assistant', icon: 'messages', featureKey: 'chatbot' },
  ];
  const nav: NavItem[] = filterClientNavigation(allNav, tenant);

  const previewBanner = isAgencyPreview ? (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--accent-line)] bg-[var(--accent-soft)] px-4 py-2 text-[12px] text-[var(--text)]">
      <span className="inline-flex items-center gap-2 font-medium">
        <Eye size={14} className="shrink-0 text-[var(--accent-primary)]" aria-hidden />
        <span>
          Agency Preview — Viewing <strong>{tenant.name}</strong>&apos;s standalone client app (/c/{tenant.slug})
        </span>
      </span>
      <a
        href={`/api/agency/preview-portal?exit=1&returnTo=${tenant.id}`}
        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-raised)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text)] transition-colors hover:border-[var(--accent-primary)]"
      >
        <ArrowLeft size={12} aria-hidden />
        Exit to Agency Console
      </a>
    </div>
  ) : undefined;

  return (
    <>
      <link rel="manifest" href={`/c/${encodeURIComponent(tenant.slug)}/manifest.webmanifest`} />
      <AppShell
        nav={nav}
        whiteLabel
        banner={previewBanner}
        brandEyebrow={isDanish ? 'Virksomhedsapp' : 'Business App'}
        brandName={tenant.name}
        brandHref="/portal"
        accountEmail={session.email}
        toolbar={
          <div className="flex items-center gap-2">
            <PortalGuide
              tenantName={tenant.name}
              tenantSlug={tenant.slug}
              isDanish={isDanish}
              showCaller={showCaller}
              showLeads={showLeads}
              showChatbot={showChatbot}
              showSettings={showSettings}
            />
            <PwaInstallPrompt appName={tenant.name} isDanish={isDanish} />
            <Badge tone="success" dot>
              {isDanish ? 'AI-receptionist aktiv' : 'AI Receptionist Live'}
            </Badge>
            {showSettings ? (
              <Link
                href="/portal/settings"
                title={isDanish ? 'Manuelle indstillinger & priser' : 'Manual settings & pricing'}
                aria-label={isDanish ? 'Manuelle indstillinger & priser' : 'Manual settings & pricing'}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-[var(--muted)] transition-colors hover:border-[var(--line)] hover:bg-[var(--bg-raised)] hover:text-[var(--text)]"
              >
                <Settings size={15} strokeWidth={1.7} aria-hidden />
              </Link>
            ) : null}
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
            {showSettings ? (
              <Link
                href="/portal/settings"
                title={isDanish ? 'Manuelle indstillinger & priser' : 'Manual settings & pricing'}
                aria-label={isDanish ? 'Manuelle indstillinger & priser' : 'Manual settings & pricing'}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--bg-raised)] hover:text-[var(--text)]"
              >
                <Settings size={14} strokeWidth={1.7} aria-hidden />
              </Link>
            ) : null}
          </div>
        }
      >
        {children}
      </AppShell>
    </>
  );
}
