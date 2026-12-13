import { TranslatableText } from '@/components/portal/TranslatableText';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, MessageSquare, Phone, Plus, Users } from 'lucide-react';
import { Badge, Card, CardHeader, StagePill, Stat, StatGroup } from '@/components/ui/core';
import { Avatar, EmptyState, PageHeader, SectionTitle } from '@/components/ui/feedback';
import { buttonClass } from '@/components/ui/form';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { CallPanel } from '@/components/call/CallPanel';
import { STAGES } from '@/lib/pipeline';
import { resolveEscalationAction } from '@/app/(client)/portal/escalation-actions';
import { isFeatureEnabled } from '@/lib/features/provisioning';
import { formatDkk, formatTime } from '@/lib/i18n/format';
import type { ContactRow, OpenEscalation, TenantFacts, TenantOverview } from '@/lib/db/queries';

interface PortalOverviewProps {
  tenant: Pick<TenantFacts, 'id' | 'name' | 'slug' | 'enabled_features' | 'master_opt_out'>;
  locale: 'da' | 'en';
  overview: TenantOverview;
  recent: ContactRow[];
  all: ContactRow[];
  escalations: OpenEscalation[];
  receptionistOnboarding?: boolean;
  previewHref?: string;
  previewLeadsHref?: string;
  previewChatHref?: string;
}

const STAGE_COLORS: Record<string, string> = {
  new_lead: 'var(--border-strong)', contacted: 'var(--info)', qualified: 'var(--accent-primary)',
  booked: 'var(--success)', dire_escalated: 'var(--danger)', closed_won: 'var(--success)', closed_lost: 'var(--muted)',
};

export function PortalOverview({ tenant, locale, overview, recent, all, escalations, receptionistOnboarding, previewHref, previewLeadsHref, previewChatHref }: PortalOverviewProps) {
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => isDanish ? da : en;
  const dkk = (value: number) => formatDkk(value, locale);
  const showLeads = isFeatureEnabled(tenant, 'leads_crm');
  const showChatbot = isFeatureEnabled(tenant, 'chatbot');
  const showCaller = isFeatureEnabled(tenant, 'ai_caller');
  const byStage = new Map<string, number>();
  for (const contact of all) byStage.set(contact.pipeline_stage, (byStage.get(contact.pipeline_stage) ?? 0) + 1);
  const maxStage = Math.max(1, ...Array.from(byStage.values()));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t('Dit arbejdsrum', 'Your workspace')}
        title={tenant.name}
        description={t(
          'Dit morgenoverblik på 10 sekunder: akutte sager, samlet pipelineværdi, bookede besigtigelser og de seneste opkald samlet ét sted.',
          'Your 10-second morning pulse: urgent cases, total pipeline value, booked site visits, and recent callers in one place.',
        )}
        actions={showLeads ? <Link href={previewHref ?? "/portal/leads/new"} className={buttonClass('primary')}><Plus size={16} strokeWidth={1.5} />{t('Ny kunde', 'New caller')}</Link> : undefined}
      />
      {showChatbot ? (
        <Link
          href={previewChatHref ?? "/portal/chat"}
          className="flex items-center justify-between gap-4 rounded-xl border border-[var(--line)] bg-[var(--panel)] px-5 py-4 transition-colors hover:border-[var(--border-control)]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-raised)] text-[var(--accent-primary)]" aria-hidden>
              <MessageSquare size={16} strokeWidth={1.5} />
            </span>
            <div className="min-w-0">
              <p className="text-[14px] font-medium text-[var(--text)]">
                {t('Tal med din assistent', 'Message your assistant')}
              </p>
              <p className="truncate text-[12px] text-[var(--muted)]">
                {t('Byg tilbud efter besigtigelse, spær kalender, eller gem regler i din bog', 'Build post-visit quotes, block your calendar or save rules to your book')}
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-[var(--accent-primary)]">
            {t('Åbn chat', 'Open chat')}
            <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
          </span>
        </Link>
      ) : null}
      {overview.dire > 0 && showLeads ? <div className="notice notice-danger items-center"><AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden /><p className="flex-1 text-[13px] font-medium">{overview.dire} {overview.dire === 1 ? t('akut sag kræver din opmærksomhed', 'emergency case needs your attention') : t('akutte sager kræver din opmærksomhed', 'emergency cases need your attention')}.</p><Link href={previewLeadsHref ?? "/portal/leads"} className={buttonClass('ghost', 'sm', 'text-[var(--danger)]')}>{t('Se kunder', 'Review')}<ArrowRight size={13} /></Link></div> : null}
      {escalations.length > 0 ? (
        <Card>
          <CardHeader title={t('Kræver opfølgning', 'Needs follow-up')} hint={t('Kunder hvor assistenten har bedt om en person eller markeret en risiko.', 'Customers where the assistant requested a person or flagged a risk.')} action={<Badge tone="danger">{escalations.length} {t('sager', 'open')}</Badge>} />
          <ul className="divide-y divide-[var(--line)]">{escalations.map((escalation) => {
            const reason = isDanish ? ({ angry_customer: 'Frustreret kunde', high_value_emergency: 'Akut / høj værdi', ai_unanswered_question: 'AI kunne ikke svare', human_requested: 'Kunden bad om en person' }[escalation.reason] ?? escalation.reason) : escalation.reason.replaceAll('_', ' ');
            const briefing = escalation.briefing ?? '';
            return (
              <li key={escalation.id} className="flex flex-wrap items-start gap-2 px-5 py-4 sm:flex-nowrap">
                <span className="mt-1 shrink-0 text-[var(--danger)]">{escalation.channel === 'web_chat' ? <MessageSquare size={16} /> : <Phone size={16} />}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {escalation.contact_id ? (
                      <Link href={`/portal/leads/${escalation.contact_id}`} className="text-[13px] font-semibold hover:underline">
                        {escalation.contact_name || t('Ukendt kunde', 'Unknown caller')}
                      </Link>
                    ) : (
                      <span className="text-[13px] font-semibold">{escalation.contact_name || t('Ukendt kunde', 'Unknown caller')}</span>
                    )}
                    <Badge tone="danger">{reason}</Badge>
                  </div>
                  <p className="mt-1.5 text-[12px] leading-5 text-[var(--text-secondary)]">{briefing}</p>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-[var(--muted)]">
                      {escalation.n8n_status === 'delivered' ? t('Sendt til arbejdsgang', 'Sent to workflow') : t('Registreret til opfølgning', 'Recorded for follow-up')} · {formatTime(escalation.created_at, locale, { hour: '2-digit', minute: '2-digit' })}
                    </p>
                    {briefing ? <TranslatableText text={briefing} /> : null}
                  </div>
                </div>
                {!previewHref ? (
                  <form action={resolveEscalationAction} className="shrink-0">
                    <input type="hidden" name="escalationId" value={escalation.id} />
                    <SubmitButton variant="secondary" size="sm" pendingLabel={t('Gemmer…', 'Saving…')}>{t('Marker klaret', 'Resolve')}</SubmitButton>
                  </form>
                ) : null}
              </li>
            );
          })}</ul>
        </Card>
      ) : null}
      <div data-guide="portal-overview">
        <StatGroup>
          <Stat label={t('Pipelineværdi', 'Pipeline value')} value={dkk(overview.pipeline_dkk)} unit="DKK" hint={t('Anslået værdi af alle kunder', 'Estimated value of all callers')} />
          <Stat label={t('Kunder', 'Callers')} value={overview.contacts} unit={t('i alt', 'total')} hint={t('I dit arbejdsrum', 'In your workspace')} />
          <Stat label={t('Booket', 'Booked')} value={overview.booked} unit={t('aftaler', 'appointments')} hint={t('Kunder i booket-stadiet', 'Callers at the booked stage')} />
          <Stat label={t('Opkald', 'Calls')} value={overview.calls} unit={t('sessioner', 'sessions')} hint={`${overview.messages} ${t('beskeder registreret', 'messages recorded')}`} />
        </StatGroup>
      </div>
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <Card>
          <CardHeader title="Pipeline" hint={t('Hvor kunderne står lige nu.', 'Where your callers stand right now.')} action={<Link href={previewLeadsHref ?? "/portal/leads"} className={buttonClass('ghost', 'sm')}>{t('Se kunder', 'View callers')}<ArrowRight size={13} /></Link>} />
          <div className="space-y-4 p-5">{STAGES.map(([key, da, en]) => {
            const count = byStage.get(key) ?? 0;
            const pct = (count / maxStage) * 100;
            return <div key={key} className="flex items-center gap-3"><span className="w-24 shrink-0 text-[12px] text-[var(--text-secondary)]">{t(da, en)}</span><div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-raised)]" aria-hidden><div className="pipeline-fill h-full rounded-full" style={{ width: `${pct}%`, background: STAGE_COLORS[key] }} /></div><span className="w-7 shrink-0 text-right text-[12px] tabular-nums text-[var(--text)]">{count}</span></div>;
          })}</div>
          <p className="border-t border-[var(--line)] px-5 py-3 text-[11px] text-[var(--muted)]">{all.length >= 200 ? t('Baseret på de 200 senest opdaterede kunder.', 'Based on the 200 most recently updated callers.') : t('Baseret på alle kunder i arbejdsrummet.', 'Based on every caller in this workspace.')}</p>
        </Card>
        {showCaller && !previewHref ? (
          <div id="test-receptionist" data-guide="test-ai">
            <Card className="flex flex-col">
              <CardHeader title={t('Prøv din receptionist', 'Test your receptionist')} hint={t('Oplev et opkald, som dine kunder hører det.', 'Hear a call the way your customers experience it.')} />
              <div className="flex flex-1 flex-col justify-center p-5">{recent.length > 0 ? <CallPanel receptionistOnboarding={receptionistOnboarding && showChatbot} tenantId={tenant.id} tenantSlug={tenant.slug} contactId={recent[0].id} contactName={recent[0].full_name ?? 'Caller'} isDanish={isDanish} /> : showLeads ? <EmptyState compact icon={<Phone size={20} />} title={t('Klar til den første prøve', 'Ready for a first test')} description={t('Opret en kunde for at prøve din AI-receptionist i browseren.', 'Add a caller to test your AI receptionist in your browser.')} action={<Link href={previewHref ?? "/portal/leads/new"} className={buttonClass('secondary', 'sm')}><Plus size={13} />{t('Opret kunde', 'Create caller')}</Link>} /> : <EmptyState compact icon={<Phone size={20} />} title={t('Ingen kontakter klar', 'No callers yet')} description={t('Tilføj din første kunde for at afprøve opkald.', 'Add your first caller to run a test call.')} />}</div>
            </Card>
          </div>
        ) : null}
      </div>
      {showLeads ? (
        <section>
          <SectionTitle action={<Link href={previewLeadsHref ?? "/portal/leads"} className={buttonClass('ghost', 'sm')}>{t('Alle kunder', 'All callers')}<ArrowRight size={13} /></Link>}>{t('Seneste kunder', 'Recent callers')}</SectionTitle>
          <Card className="overflow-hidden">{recent.length === 0 ? <EmptyState icon={<Users size={20} />} title={t('Ingen kunder endnu', 'No callers yet')} description={t('Opret din første kunde for at se pipelinen og prøve AI’en.', 'Create your first caller to see the pipeline and try the AI.')} action={<Link href={previewHref ?? "/portal/leads/new"} className={buttonClass('primary', 'sm')}><Plus size={14} />{t('Opret kunde', 'Create caller')}</Link>} /> : <ul className="divide-y divide-[var(--line)]">{recent.map((contact) => <li key={contact.id}><Link href={previewLeadsHref ?? `/portal/leads/${contact.id}`} className="list-link"><Avatar name={contact.full_name} size={36} /><div className="min-w-0 flex-1"><p className="truncate text-[13px] font-medium">{contact.full_name ?? '—'}</p><p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">{contact.phone_number ?? contact.email ?? t('Ingen kontaktoplysninger', 'No contact details')}</p></div><div className="flex shrink-0 flex-col items-end gap-1.5"><StagePill stage={contact.pipeline_stage} danish={isDanish} /><span className="text-[11px] tabular-nums text-[var(--muted)]">{dkk(contact.estimated_value_dkk)} DKK</span></div><ArrowRight size={14} className="row-arrow hidden sm:block" aria-hidden /></Link></li>)}</ul>}</Card>
        </section>
      ) : null}
      <p className="text-[11px] text-[var(--muted)]">{t('Tal opdateres ved hver sidevisning. Pipelineværdi er vejledende.', 'Figures refresh on each page view. Pipeline values are estimates.')}</p>
    </div>
  );
}
