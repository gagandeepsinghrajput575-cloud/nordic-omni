import Link from 'next/link';
import { ArrowRight, Building2, ExternalLink, Plus } from 'lucide-react';
import { requireAgency } from '@/lib/auth/guard';
import { listTenants } from '@/lib/db/queries';
import { DemoMakerPanel } from '@/components/agency/DemoMakerPanel';
import { PreviewPortalButton } from '@/components/agency/PreviewPortalButton';
import { Pill } from '@/components/ui/primitives';
import { buttonClass } from '@/components/ui/form';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Clients & Demo Maker' };

export default async function AgencyDashboardPage() {
  const session = await requireAgency();
  const tenants = await listTenants(session.userId);

  return (
    <div className="space-y-6">
      {/* Clean Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="display text-[26px] font-medium tracking-[-0.025em] text-[var(--text-primary)] sm:text-[30px]">
            Clients &amp; Demo Maker
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            {tenants.length} active {tenants.length === 1 ? 'client' : 'clients'} · paste prospect websites below to spin up ready-to-pitch demos
          </p>
        </div>
        <Link href="/agency/clients/new" className={buttonClass('ghost', 'sm')}>
          <Plus size={15} />
          Manual New Client
        </Link>
      </div>

      {/* Swarm-Powered Demo Maker */}
      <DemoMakerPanel />

      {/* Current Clients */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-medium text-[var(--text-primary)]">
            Current Clients ({tenants.length})
          </h2>
          <Link
            href="/agency/clients"
            className="flex items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            All clients <ArrowRight size={13} />
          </Link>
        </div>

        {tenants.length === 0 ? (
          <div className="card p-8 text-center">
            <Building2 size={24} className="mx-auto text-[var(--text-muted)]" />
            <p className="mt-3 text-[14px] font-medium text-[var(--text-primary)]">
              No clients yet
            </p>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]">
              Paste a website in Demo Maker above or add a client manually.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {tenants.map((tenant) => (
              <div
                key={tenant.id}
                className="card flex flex-col justify-between gap-4 border border-[var(--line)] bg-[var(--panel)] p-4 transition-colors hover:border-[var(--border-control)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-[15px] font-medium text-[var(--text-primary)]">
                        {tenant.name}
                      </h3>
                      <Pill tone={tenant.status === 'active' ? 'live' : 'warn'}>
                        {tenant.status}
                      </Pill>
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
                    <Link
                      href={`/showcase/${tenant.slug}`}
                      target="_blank"
                      className={buttonClass('ghost', 'sm')}
                    >
                      Showcase
                      <ExternalLink size={13} strokeWidth={1.5} />
                    </Link>
                    <PreviewPortalButton tenantId={tenant.id} />
                  </div>
                  <Link
                    href={`/agency/clients/${tenant.id}`}
                    className={buttonClass('primary', 'sm')}
                  >
                    Open
                    <ArrowRight size={13} />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
