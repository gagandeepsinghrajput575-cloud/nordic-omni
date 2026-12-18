import Link from 'next/link';
import { AlertTriangle, ArrowRight, Building2, ExternalLink, Plus } from 'lucide-react';
import { requireAgency } from '@/lib/auth/guard';
import {
  listAgencyNotificationFlags,
  listShowcasePricingReviews,
  listTenants,
  type TenantSummary,
} from '@/lib/db/queries';
import { PreviewPortalButton } from '@/components/agency/PreviewPortalButton';
import { AgencyOutreachBuilder } from '@/components/agency/AgencyOutreachBuilder';
import { setWorkspaceTypeFormAction } from './control-actions';
import { Pill } from '@/components/ui/primitives';
import { buttonClass } from '@/components/ui/form';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clients & Demos' };

function TenantCard({ tenant }: { tenant: TenantSummary }) {
  const isClient = tenant.workspace_type === 'client';
  return (
    <div className="card flex flex-col justify-between gap-4 border border-[var(--line)] bg-[var(--panel)] p-4 transition-colors hover:border-[var(--border-control)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[15px] font-medium text-[var(--text-primary)]">
              {tenant.name}
            </h2>
            <Pill tone={isClient ? 'live' : 'warn'}>
              {isClient ? 'Client' : 'Demo'}
            </Pill>
            {tenant.status !== 'active' ? (
              <Pill tone="warn">{tenant.status}</Pill>
            ) : null}
          </div>
          <p className="mt-0.5 font-mono text-[12px] text-[var(--muted)]">
            /{tenant.slug} · {tenant.default_language.startsWith('da') ? 'Dansk' : 'English'}
            {tenant.flynumber_did ? ` · ${tenant.flynumber_did}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-4 text-right font-mono text-[12px]">
          <div>
            <span className="block text-[10px] text-[var(--text-muted)]">Leads</span>
            <span className="font-semibold text-[var(--text-primary)]">{tenant.contact_count}</span>
          </div>
          <div>
            <span className="block text-[10px] text-[var(--text-muted)]">Calls</span>
            <span className="font-semibold text-[var(--text-primary)]">{tenant.call_count}</span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/showcase/${tenant.slug}`} className={buttonClass('ghost', 'sm')}>
            Showcase
            <ExternalLink size={13} strokeWidth={1.5} />
          </Link>
          <PreviewPortalButton tenantId={tenant.id} />
          {!isClient ? (
            <form action={setWorkspaceTypeFormAction}>
              <input type="hidden" name="tenantId" value={tenant.id} />
              <input type="hidden" name="workspaceType" value="client" />
              <button type="submit" className={buttonClass('ghost', 'sm')}>
                Remove video
              </button>
            </form>
          ) : null}
        </div>
        <Link href={`/agency/clients/${tenant.id}`} className={buttonClass('primary', 'sm')}>
          Open
          <ArrowRight size={13} />
        </Link>
      </div>
    </div>
  );
}

export default async function AgencyDashboardPage() {
  const session = await requireAgency();
  const [tenants, pricingReviews, flags] = await Promise.all([
    listTenants(session.userId),
    listShowcasePricingReviews(session.userId).catch((error: unknown) => {
      console.error('Unable to load pricing review queue', error);
      return null;
    }),
    listAgencyNotificationFlags(session.userId).catch(() => []),
  ]);
  const clients = tenants.filter((t) => t.workspace_type === 'client');
  const demos = tenants.filter((t) => t.workspace_type !== 'client');

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="display text-[26px] font-medium tracking-[-0.025em] text-[var(--text-primary)] sm:text-[30px]">
            Clients &amp; Demos
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            {clients.length} paying {clients.length === 1 ? 'client' : 'clients'} · {demos.length} {demos.length === 1 ? 'company' : 'companies'} with a live demo ready
          </p>
        </div>
        <Link href="/agency/clients/new" className={buttonClass('ghost', 'sm')}>
          <Plus size={15} />
          New Client
        </Link>
      </div>

      <AgencyOutreachBuilder
        demos={demos.map((d) => ({ id: d.id, name: d.name, slug: d.slug }))}
      />

      {flags.length > 0 ? (
        <section
          aria-label="Client flags and escalations"
          className="rounded-xl border border-[var(--accent-line)] bg-[var(--accent-soft)] p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle size={16} strokeWidth={1.75} className="text-[var(--accent-primary)]" />
              <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
                Client flags &amp; escalations
              </h2>
              <Pill tone="warn">{flags.length}</Pill>
            </div>
            <span className="text-[12px] text-[var(--text-secondary)]">
              Open escalations and AI-flagged missing capabilities
            </span>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
            {flags.map((flag) => (
              <Link
                key={`${flag.kind}-${flag.id}`}
                href={`/agency/clients/${flag.tenant_id}`}
                className="flex items-start justify-between gap-3 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3.5 py-2.5 transition-colors hover:border-[var(--border-control)]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                      {flag.company_name}
                    </span>
                    <Pill tone={flag.kind === 'capability_gap' ? 'warn' : 'live'}>
                      {flag.kind === 'capability_gap' ? 'Capability gap' : 'Escalation'}
                    </Pill>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[12px] text-[var(--text-secondary)]">
                    {flag.summary}
                  </p>
                </div>
                <ArrowRight size={14} className="mt-1 shrink-0 text-[var(--text-muted)]" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {pricingReviews === null ? (
        <div className="notice notice-info" role="alert">Pricing reviews could not be loaded. Check the database connection and migration 0037 before relying on this queue.</div>
      ) : pricingReviews.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-[15px] font-medium text-[var(--text-primary)]">Pricing review queue</h2>
            <span className="font-mono text-[12px] text-[var(--text-muted)]">{pricingReviews.length}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {pricingReviews.map((item) => (
              <div
                key={item.id}
                className="card flex flex-col justify-between gap-3 border border-[var(--line)] bg-[var(--panel)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                        {item.company_name}
                      </h3>
                      {item.request_type === 'callback' || item.summary.includes('requested a call; no price accepted.') ? (
                        <Pill>Call requested</Pill>
                      ) : (
                        <Pill tone={item.negotiated ? 'warn' : 'live'}>
                          {item.proposed_price_dkk.toLocaleString('en-US')} DKK/mo
                        </Pill>
                      )}
                      <Pill>{item.status}</Pill>
                    </div>
                    <p className="mt-1 font-mono text-[11.5px] text-[var(--muted)]">
                      {item.preferred_channel.toUpperCase()}: {item.contact_value}
                      {item.prospect_name ? ` · ${item.prospect_name}` : ''}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {item.id.slice(0, 8).toUpperCase()}
                  </span>
                </div>
                <p className="text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                  {item.summary}
                </p>
                <div className="flex justify-end border-t border-[var(--border-subtle)] pt-2.5">
                  <Link href={`/agency/clients/${item.tenant_id}`} className={buttonClass('primary', 'sm')}>
                    Open client
                    <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[15px] font-medium text-[var(--text-primary)]">Clients</h2>
          <span className="font-mono text-[12px] text-[var(--text-muted)]">{clients.length}</span>
        </div>
        {clients.length === 0 ? (
          <div className="card p-6 text-center">
            <Building2 size={20} className="mx-auto text-[var(--text-muted)]" />
            <p className="mt-2 text-[14px] font-medium text-[var(--text-primary)]">
              No paying clients yet
            </p>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              When a demo company signs on, open it and switch its workspace type to Client.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {clients.map((tenant) => (
              <TenantCard key={tenant.id} tenant={tenant} />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-[15px] font-medium text-[var(--text-primary)]">Demo for</h2>
          <span className="font-mono text-[12px] text-[var(--text-muted)]">{demos.length}</span>
        </div>
        {demos.length === 0 ? (
          <div className="card p-6 text-center">
            <Building2 size={20} className="mx-auto text-[var(--text-muted)]" />
            <p className="mt-2 text-[14px] font-medium text-[var(--text-primary)]">
              No demos built yet
            </p>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Share a company website in chat and it will appear here once prepped.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {demos.map((tenant) => (
              <TenantCard key={tenant.id} tenant={tenant} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
