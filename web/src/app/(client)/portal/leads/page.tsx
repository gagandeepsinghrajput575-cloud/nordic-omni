import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import {
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Clock,
  MessageSquare,
  Phone,
  Plus,
  TrendingUp,
  Users,
} from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantFacts, listContacts, listOpenEscalations, pipelineValueDkk } from '@/lib/db/queries';
import { PageHeader } from '@/components/ui/feedback';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { buttonClass } from '@/components/ui/form';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { CallerDirectory } from '@/components/portal/CallerDirectory';
import { resolveEscalationAction } from '@/app/(client)/portal/escalation-actions';
import { getPortalMetadataContext, getServerLocale } from '@/lib/i18n/server';
import { formatDkk } from '@/lib/i18n/format';
import { isFeatureEnabled } from '@/lib/features/provisioning';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPortalMetadataContext();
  return { title: locale === 'da' ? 'Kunder' : 'Callers' };
}

export default async function PortalLeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; q?: string; contact?: string; escalations?: string }>;
}) {
  const { stage, q, contact, escalations: escalationsView } = await searchParams;
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);

  const [contacts, tenant] = await Promise.all([
    listContacts(session.userId, tenantId, 200),
    getTenantFacts(session.userId, tenantId),
  ]);
  if (!tenant) redirect('/no-access');
  if (!isFeatureEnabled(tenant, 'leads_crm')) redirect('/portal');

  const showingEscalations = escalationsView === 'open' || stage === 'dire_escalated';
  const openEscalations = showingEscalations
    ? await listOpenEscalations(session.userId, tenantId, 500)
    : [];
  // The banner counts open urgency>=4 escalations, so the filtered view uses
  // the same predicate instead of the contact pipeline stage.
  const shownEscalations =
    stage === 'dire_escalated'
      ? openEscalations.filter((escalation) => escalation.urgency >= 4)
      : openEscalations;
  const emergencyContactIds = Array.from(
    new Set(
      shownEscalations
        .map((escalation) => escalation.contact_id)
        .filter((contactId): contactId is string => Boolean(contactId)),
    ),
  );

  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => (isDanish ? da : en);
  const dkk = (value: number) => formatDkk(value, isDanish ? 'da' : 'en');

  // Compute pipeline intelligence metrics
  const totalPipelineValue = pipelineValueDkk(contacts);
  const activeOpportunities = contacts.filter((c) =>
    ['new_lead', 'contacted', 'qualified', 'booked'].includes(c.pipeline_stage),
  ).length;
  const closedWonCount = contacts.filter((c) => c.pipeline_stage === 'closed_won').length;

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow={t('Arbejdsrum', 'Workspace')}
        title={t('Dine kunder & pipeline', 'Your callers & pipeline')}
        description={
          t(
            'Følg samtalerne, vurder mulighederne med AI-overslag, og find det næste skridt for hver kunde.',
            'Follow conversations, qualify opportunities with AI estimates, and find the next step for every caller.',
          )
        }
        actions={
          <Link href="/portal/leads/new" className={buttonClass('primary')}>
            <Plus size={15} />
            {t('Ny kunde', 'New caller')}
          </Link>
        }
      />

      {/* Pipeline Intelligence Overview Stats: each tile opens the board. */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Link
          href="/portal/leads"
          className="card-interactive block min-h-11 rounded-2xl border border-[var(--line)] bg-[var(--surface-raised)] p-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
        >
          <div className="mb-2 flex items-center justify-between text-xs text-[var(--muted)]">
            <span>{t('Samlet pipeline værdi', 'Total Pipeline Value')}</span>
            <TrendingUp className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
            {dkk(totalPipelineValue)} DKK
          </div>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {t('Vejledende estimater fra samtaler og henvendelser', 'Estimates based on call scoping and inquiries')}
          </p>
        </Link>

        <Link
          href="/portal/leads"
          className="card-interactive block min-h-11 rounded-2xl border border-[var(--line)] bg-[var(--surface-raised)] p-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
        >
          <div className="mb-2 flex items-center justify-between text-xs text-[var(--muted)]">
            <span>{t('Aktive sager i spil', 'Active Opportunities')}</span>
            <Clock className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
            {activeOpportunities}
          </div>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {t('Nye henvendelser, kvalificerede og bookede sager', 'New leads, qualified, and booked inspections')}
          </p>
        </Link>

        <Link
          href="/portal/leads?stage=closed_won"
          className="card-interactive block min-h-11 rounded-2xl border border-[var(--line)] bg-[var(--surface-raised)] p-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent-primary)]"
        >
          <div className="mb-2 flex items-center justify-between text-xs text-[var(--muted)]">
            <span>{t('Vundne opgaver', 'Closed Won Jobs')}</span>
            <CheckCircle className="h-4 w-4 text-[var(--accent-primary)]" />
          </div>
          <div className="text-2xl font-bold tracking-tight text-[var(--text-primary)] tabular-nums">
            {closedWonCount}
          </div>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {t('Gennemførte sager klar til Google-anmeldelse', 'Completed jobs ready for review follow-up')}
          </p>
        </Link>
      </div>

      {showingEscalations ? (
        <Card className="overflow-hidden">
          <CardHeader
            title={t('Åbne sager', 'Open cases')}
            hint={
              stage === 'dire_escalated'
                ? t('Akutte henvendelser', 'Emergency enquiries')
                : t('Alle åbne henvendelser', 'All open enquiries')
            }
            action={
              <Badge tone={shownEscalations.length > 0 ? 'danger' : 'neutral'}>
                {shownEscalations.length}
              </Badge>
            }
          />
          {shownEscalations.length === 0 ? (
            <p className="px-5 py-6 text-[12.5px] text-[var(--muted)]">
              {t('Ingen åbne sager. God ro på.', 'No open cases. All clear.')}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--line)]">
              {shownEscalations.map((escalation) => {
                const channelIcon =
                  escalation.channel === 'web_chat' ? (
                    <MessageSquare size={16} />
                  ) : (
                    <Phone size={16} />
                  );
                const body = (
                  <>
                    <span className="mt-0.5 shrink-0 text-[var(--danger)]">{channelIcon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-[var(--text)]">
                          {escalation.contact_name || t('Ukendt kunde', 'Unknown caller')}
                        </span>
                        <Badge tone="danger">{escalation.reason.replaceAll('_', ' ')}</Badge>
                      </span>
                      <span className="mt-1 block truncate text-[12px] text-[var(--text-secondary)]">
                        {escalation.briefing}
                      </span>
                    </span>
                  </>
                );
                return (
                  <li key={escalation.id}>
                    {escalation.contact_id ? (
                      <Link
                        href={`/portal/leads/${escalation.contact_id}?escalation=${escalation.id}#customer-conversation`}
                        className="flex min-h-11 items-start gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--surface-raised)]"
                      >
                        {body}
                        <span className="mt-0.5 flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-[var(--text-secondary)]">
                          {t('Åbn sag', 'Open case')}
                          <ChevronRight size={16} className="text-[var(--muted)]" aria-hidden />
                        </span>
                      </Link>
                    ) : (
                      <details className="group">
                        <summary className="flex min-h-11 cursor-pointer list-none items-start gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--surface-raised)] [&::-webkit-details-marker]:hidden">
                          {body}
                          <span className="mt-0.5 flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-[var(--text-secondary)]">
                            {t('Åbn sag', 'Open case')}
                            <ChevronDown
                              size={16}
                              className="text-[var(--muted)] transition-transform group-open:rotate-180"
                              aria-hidden
                            />
                          </span>
                        </summary>
                        <div className="border-t border-[var(--line)] bg-[var(--surface-raised)] px-5 py-4">
                          <p className="text-[12px] leading-5 text-[var(--text-secondary)]">
                            {escalation.briefing || t('Ingen yderligere detaljer.', 'No further details.')}
                          </p>
                          <form action={resolveEscalationAction} className="mt-3 space-y-2.5">
                            <input type="hidden" name="escalationId" value={escalation.id} />
                            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
                              <input
                                type="checkbox"
                                name="confirm"
                                required
                                className="h-4 w-4 accent-[var(--accent-primary)]"
                              />
                              {t(
                                'Jeg har håndteret sagen og vil markere den klaret.',
                                "I've handled this case and want to mark it resolved.",
                              )}
                            </label>
                            <SubmitButton variant="secondary" size="sm" pendingLabel={t('Gemmer…', 'Saving…')}>
                              {t('Marker klaret', 'Mark resolved')}
                            </SubmitButton>
                          </form>
                        </div>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      ) : null}

      <CallerDirectory
        contacts={contacts}
        isDanish={isDanish}
        initialStage={stage}
        initialQuery={q}
        initialSelectedId={contact}
        emergencyContactIds={emergencyContactIds}
      />
    </div>
  );
}
