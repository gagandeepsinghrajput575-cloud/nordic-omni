import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  MessageSquare,
  Phone,
  Plus,
  Users,
} from 'lucide-react';
import { Badge, Card, CardHeader, Stat, StatGroup } from '@/components/ui/core';
import { Avatar, EmptyState, PageHeader, SectionTitle } from '@/components/ui/feedback';
import { buttonClass } from '@/components/ui/form';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { PwaInstallPrompt } from '@/components/portal/PwaInstallPrompt';
import { ReceptionistToggle } from '@/components/portal/ReceptionistToggle';
import { ReviewNudge } from '@/components/portal/ReviewNudge';
import { resolveEscalationAction } from '@/app/(client)/portal/escalation-actions';
import { setPreviewReceptionistAction } from '@/app/(client)/portal/reception-actions';
import { isFeatureEnabled } from '@/lib/features/provisioning';
import { greetingFor } from '@/lib/i18n/greeting';
import { formatDkk, formatTime } from '@/lib/i18n/format';
import type { ContactRow, OpenEscalation, TenantFacts, TenantOverview } from '@/lib/db/queries';
import type { ReviewInvitationRecord } from '@/lib/db/review-invitations';

interface PortalOverviewProps {
  tenant: Pick<TenantFacts, 'id' | 'name' | 'slug' | 'enabled_features' | 'master_opt_out'> &
    // The live portal passes the full tenant row; the public showcase passes only
    // identity. The reception switch only renders when the mode is known.
    Partial<Pick<TenantFacts, 'reception_mode' | 'workspace_type'>>;
  locale: 'da' | 'en';
  overview: TenantOverview;
  recent: ContactRow[];
  escalations: OpenEscalation[];
  ownerName?: string | null;
  receptionistOn?: boolean;
  reviewNudges?: ReviewInvitationRecord[];
  previewHref?: string;
  previewLeadsHref?: string;
  previewChatHref?: string;
}

const REASON_DA: Record<string, string> = {
  angry_customer: 'Frustreret kunde',
  high_value_emergency: 'Akut / høj værdi',
  ai_unanswered_question: 'AI kunne ikke svare',
  human_requested: 'Kunden bad om en person',
};

export function PortalOverview({
  tenant,
  locale,
  overview,
  recent,
  escalations,
  ownerName,
  receptionistOn = true,
  reviewNudges = [],
  previewHref,
  previewLeadsHref,
  previewChatHref,
}: PortalOverviewProps) {
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => (isDanish ? da : en);
  // The owner switch lives on the Today card. Demo/preview audiences may use
  // it too: the server action allowlists exactly that one demo mutation, and
  // the DB write re-checks workspace type and authorization under a row lock.
  // The public showcase passes only identity (no reception_mode), so it stays
  // a read-only badge there.
  const showReceptionSwitch = !previewHref && tenant.reception_mode !== undefined;
  const dkk = (value: number) => formatDkk(value, locale);
  const showLeads = isFeatureEnabled(tenant, 'leads_crm');
  const greeting = greetingFor(new Date(), locale, ownerName, 'Europe/Copenhagen');
  const leadsHref = previewLeadsHref ?? '/portal/leads';
  // Stat tiles navigate to the board. A preview keeps its own links; the live
  // portal opens the Kanban at the matching stage (?stage=booked) or as-is.
  const boardHref = previewHref ? (previewLeadsHref ?? previewHref) : '/portal/leads';
  const bookedBoardHref = previewHref ? (previewLeadsHref ?? previewHref) : '/portal/leads?stage=booked';
  const notificationsHref = previewHref
    ? (previewLeadsHref ?? previewChatHref ?? previewHref)
    : '/portal/leads?escalations=open';
  // The rows are capped by the query, so the badge shows the real total from the
  // overview count instead of presenting the fetched page as all of them.
  const openNotifications = Math.max(overview.open_escalations ?? escalations.length, escalations.length);
  // urgency >= 4 is what the overview counts as an emergency ("dire"). Either
  // source can be ahead of the other for a moment (capped rows vs. true count),
  // so an urgent case that is visible is never hidden.
  const direEscalations = escalations.filter((escalation) => escalation.urgency >= 4);
  const direCount = Math.max(overview.dire ?? 0, direEscalations.length);
  const singleEmergency = direCount === 1 ? direEscalations[0] : undefined;

  const notificationTarget = (escalation: OpenEscalation) =>
    previewHref
      ? notificationsHref
      : escalation.contact_id
        ? `/portal/leads/${escalation.contact_id}?escalation=${escalation.id}#customer-conversation`
        : `${leadsHref}?stage=dire_escalated`;

  // One emergency goes straight to its case; otherwise the filtered list is the
  // only place that shows every emergency.
  const emergencyHref = previewHref
    ? leadsHref
    : singleEmergency?.contact_id
      ? notificationTarget(singleEmergency)
      : `${leadsHref}?stage=dire_escalated`;

  const notificationBody = (escalation: OpenEscalation) => {
    const reason = isDanish
      ? (REASON_DA[escalation.reason] ?? escalation.reason)
      : escalation.reason.replaceAll('_', ' ');
    return (
      <>
        <span className="mt-0.5 shrink-0 text-[var(--danger)]">
          {escalation.channel === 'web_chat' ? <MessageSquare size={16} /> : <Phone size={16} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="truncate text-[13px] font-semibold text-[var(--text)]">
              {escalation.contact_name || t('Ukendt kunde', 'Unknown caller')}
            </span>
            <Badge tone="danger">{reason}</Badge>
          </span>
          {escalation.briefing ? (
            <span className="mt-1 block truncate text-[12px] text-[var(--text-secondary)]">
              {escalation.briefing}
            </span>
          ) : null}
          <span className="mt-1 flex items-center gap-2 text-[11px] text-[var(--muted)]">
            <span className="tabular-nums">
              {formatTime(escalation.created_at, locale, { hour: '2-digit', minute: '2-digit' })}
            </span>
            <span aria-hidden>·</span>
            <span>
              {escalation.n8n_status === 'delivered'
                ? t('Sendt til arbejdsgang', 'Sent to workflow')
                : t('Registreret til opfølgning', 'Recorded for follow-up')}
            </span>
          </span>
        </span>
      </>
    );
  };

  return (
    <div data-guide="portal-overview" className="space-y-6">
      <div className="today-greeting">
        <PageHeader
          title={greeting.text}
          description={t(
            'Her er det, der kræver din opmærksomhed i dag.',
            "Here's what needs your attention today.",
          )}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        {/* Install card: first on phones, top of the desktop rail. */}
        {!previewHref ? (
          <div className="xl:col-start-2 xl:row-start-1">
            <PwaInstallPrompt
              appName={tenant.name}
              isDanish={isDanish}
              variant="card"
              dismissKey={`nordic_pwa_install_dismissed:${tenant.slug}`}
            />
          </div>
        ) : null}

        <Card className="p-4 xl:col-start-2 xl:row-start-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] text-[var(--accent-primary)]"
                aria-hidden
              >
                <Phone size={16} strokeWidth={1.5} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-[var(--text)]">
                  {t('AI-receptionist', 'AI Receptionist')}
                </p>
                <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">
                  {receptionistOn
                    ? t('Svarer på opkald og tager imod beskeder', 'Answering calls and taking messages')
                    : t('Slået fra lige nu', 'Turned off right now')}
                </p>
              </div>
            </div>
            {showReceptionSwitch ? (
              <ReceptionistToggle
                tenantId={tenant.id}
                enabled={receptionistOn}
                isDanish={isDanish}
                action={setPreviewReceptionistAction}
                variant="card"
              />
            ) : (
              <Badge tone={receptionistOn ? 'success' : 'neutral'} dot>
                {receptionistOn ? t('Aktiv', 'Active') : t('Fra', 'Off')}
              </Badge>
            )}
          </div>
        </Card>

        {reviewNudges.length > 0 ? (
          <Card>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[var(--text)]">
                {t('Anmeldelser klar', 'Reviews ready')}
              </p>
              <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">
                {t('Godkend før der sendes noget.', 'Approve before anything is sent.')}
              </p>
            </div>
            <div className="mt-3 space-y-3">
              {reviewNudges.map((invitation) => (
                <ReviewNudge
                  key={invitation.id}
                  invitation={invitation}
                  locale={locale}
                  daysAgo={Math.max(0, Math.floor((Date.now() - new Date(invitation.completed_at).getTime()) / 86_400_000))}
                />
              ))}
            </div>
          </Card>
        ) : null}

        {direCount > 0 ? (
          singleEmergency && !singleEmergency.contact_id ? (
            // Contact-less emergency: resolve it in place, after confirmation.
            <details
              key={singleEmergency.id}
              className="group rounded-xl border border-[var(--danger-line)] bg-[var(--danger-soft)] xl:col-start-1 xl:row-start-1"
            >
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-3.5 [&::-webkit-details-marker]:hidden">
                <AlertTriangle size={18} className="shrink-0 text-[var(--danger)]" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-semibold text-[var(--danger)]">
                    {t('1 akut henvendelse', '1 emergency enquiry')}
                  </span>
                  <span className="mt-0.5 block truncate text-[12px] text-[var(--text-secondary)]">
                    {isDanish
                      ? (REASON_DA[singleEmergency.reason] ?? singleEmergency.reason.replaceAll('_', ' '))
                      : singleEmergency.reason.replaceAll('_', ' ')}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-[var(--text-secondary)]">
                  {t('Åbn sag', 'Open case')}
                  <ChevronDown
                    size={16}
                    className="text-[var(--muted)] transition-transform group-open:rotate-180"
                    aria-hidden
                  />
                </span>
              </summary>
              <div className="border-t border-[var(--danger-line)] bg-[var(--panel)] px-4 py-4">
                <p className="text-[12px] leading-5 text-[var(--text-secondary)]">
                  {singleEmergency.briefing || t('Ingen yderligere detaljer.', 'No further details.')}
                </p>
                <form action={resolveEscalationAction} className="mt-3 space-y-2.5">
                  <input type="hidden" name="escalationId" value={singleEmergency.id} />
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
          ) : (
            <Link
              href={emergencyHref}
              className="flex items-center gap-3 rounded-xl border border-[var(--danger-line)] bg-[var(--danger-soft)] px-4 py-3.5 transition-colors hover:border-[var(--danger)] xl:col-start-1 xl:row-start-1"
            >
              <AlertTriangle size={18} className="shrink-0 text-[var(--danger)]" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold text-[var(--danger)]">
                  {direCount === 1
                    ? t('1 akut henvendelse', '1 emergency enquiry')
                    : t(`${direCount} akutte henvendelser`, `${direCount} emergency enquiries`)}
                </span>
                <span className="mt-0.5 block text-[12px] text-[var(--text-secondary)]">
                  {t('Kræver øjeblikkelig opmærksomhed', 'Immediate attention required')}
                </span>
              </span>
              <ChevronRight size={17} className="shrink-0 text-[var(--danger)]" aria-hidden />
            </Link>
          )
        ) : null}

        <StatGroup className="!grid-cols-2 xl:col-start-2 xl:row-start-3">
          <Link
            href={bookedBoardHref}
            className="block min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent-primary)] [&_.stat]:transition-transform [&_.stat]:duration-200 hover:[&_.stat]:-translate-y-0.5 motion-reduce:hover:[&_.stat]:translate-y-0"
          >
            <Stat
              label={t('Bookede aftaler', 'Booked appointments')}
              value={overview.booked}
              unit={t('aftaler', 'appointments')}
              icon={<CalendarCheck size={15} />}
            />
          </Link>
          <Link
            href={boardHref}
            className="block min-h-11 border-l border-[var(--line)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--accent-primary)] [&_.stat]:transition-transform [&_.stat]:duration-200 hover:[&_.stat]:-translate-y-0.5 motion-reduce:hover:[&_.stat]:translate-y-0"
          >
            <Stat
              label={t('Kunder i alt', 'Total callers')}
              value={overview.contacts}
              unit={t('kunder', 'callers')}
              icon={<Users size={15} />}
            />
          </Link>
        </StatGroup>

        <Card className="overflow-hidden xl:col-start-1 xl:row-start-2">
          <CardHeader
            title={t('Notifikationer', 'Notifications')}
            action={
              <>
                <Badge tone={openNotifications > 0 ? 'danger' : 'neutral'}>
                  {openNotifications} {t('åbne', 'open')}
                </Badge>
                <Link href={notificationsHref} className="text-[12px] font-medium text-[var(--accent-primary)] hover:underline">
                  {t('Se alle', 'View all')}
                </Link>
              </>
            }
          />
          {openNotifications === 0 ? (
            <p className="px-5 py-6 text-[12.5px] text-[var(--muted)]">
              {t('Ingen åbne notifikationer. God ro på.', 'No open notifications. All clear.')}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--line)]">
              {escalations.map((escalation) => {
                if (escalation.contact_id) {
                  return (
                    <li key={escalation.id}>
                      <Link
                        href={notificationTarget(escalation)}
                        className="flex min-h-11 items-start gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--surface-raised)]"
                      >
                        {notificationBody(escalation)}
                        <span className="mt-0.5 flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-[var(--text-secondary)]">
                          {t('Åbn sag', 'Open case')}
                          <ChevronRight size={16} className="text-[var(--muted)]" aria-hidden />
                        </span>
                      </Link>
                    </li>
                  );
                }
                // No contact to open: the case expands here, and only an
                // explicit confirmation resolves it.
                return (
                  <li key={escalation.id}>
                    <details className="group">
                      <summary className="flex min-h-11 cursor-pointer list-none items-start gap-3 px-5 py-3.5 transition-colors hover:bg-[var(--surface-raised)] [&::-webkit-details-marker]:hidden">
                        {notificationBody(escalation)}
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
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        {showLeads ? (
          <section className="xl:col-start-1 xl:row-start-3">
            <SectionTitle
              action={
                <Link href={leadsHref} className={buttonClass('ghost', 'sm')}>
                  {t('Alle kunder', 'All callers')}
                  <ArrowRight size={13} />
                </Link>
              }
            >
              {t('Seneste kunder', 'Recent callers')}
            </SectionTitle>
            <Card className="overflow-hidden">
              {recent.length === 0 ? (
                <EmptyState
                  icon={<Users size={20} />}
                  title={t('Ingen kunder endnu', 'No callers yet')}
                  description={t('Opret din første kunde for at se pipelinen og prøve AI’en.', 'Create your first caller to see the pipeline and try the AI.')}
                  action={
                    <Link href={previewHref ?? '/portal/leads/new'} className={buttonClass('primary', 'sm')}>
                      <Plus size={14} />
                      {t('Opret kunde', 'Create caller')}
                    </Link>
                  }
                />
              ) : (
                <ul className="divide-y divide-[var(--line)]">
                  {recent.map((contact) => (
                    <li key={contact.id}>
                      <Link href={previewHref ?? `/portal/leads/${contact.id}`} className="list-link">
                        <Avatar name={contact.full_name} size={36} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium">{contact.full_name ?? '—'}</p>
                          <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                            {contact.phone_number ?? contact.email ?? t('Ingen kontaktoplysninger', 'No contact details')}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <span className="text-[11px] tabular-nums text-[var(--muted)]">
                            {dkk(contact.estimated_value_dkk)} DKK
                          </span>
                        </div>
                        <ArrowRight size={14} className="row-arrow hidden sm:block" aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>
        ) : null}
      </div>
    </div>
  );
}
