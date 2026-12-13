import { Suspense } from 'react';
import type { Metadata } from 'next';
import { TranslatableText } from '@/components/portal/TranslatableText';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  Camera,
  ExternalLink,
  FileCheck2,
  MessageSquare,
  Phone,
  Upload,
} from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import {
  getContact,
  getOpenEscalationForContact,
  getTenantFacts,
  listCallsForContact,
  listContactMedia,
  listContractorQuotes,
  listInspectionRequests,
  listMessages,
  listProjectEstimates,
  listQuoteOverrunAlerts,
  listServiceJobs,
} from '@/lib/db/queries';
import { Badge, Card, CardHeader, StagePill } from '@/components/ui/core';
import { Avatar, EmptyState, PageHeader, ScoreBar, SectionTitle } from '@/components/ui/feedback';
import { buttonClass } from '@/components/ui/form';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { resolveEscalationAction } from '@/app/(client)/portal/escalation-actions';
import { CallPanel } from '@/components/call/CallPanel';
import { CallRecording } from '@/components/call/CallRecording';
import { signMediaUploadToken } from '@/lib/media/tokens';
import { signReviewToken } from '@/lib/review/tokens';
import { signFormalOfferToken } from '@/lib/quotes/offer-tokens';
import { getContactTenantIdRecord } from '@/lib/db/trusted-records';
import { AskReviewButton } from '@/components/portal/AskReviewButton';
import { CopyVerifiedReconnectLinkButton } from '@/components/portal/CopyVerifiedReconnectLinkButton';
import { CustomerAiWidgetButton } from '@/components/portal/CustomerAiWidgetButton';
import { CustomerMessageForm } from './CustomerMessageForm';
import { LeadDetailForm } from './LeadDetailForm';
import { getPortalMetadataContext, getServerLocale } from '@/lib/i18n/server';
import { formatDateTime, formatDkk } from '@/lib/i18n/format';
import { isFeatureEnabled } from '@/lib/features/provisioning';
import type { StructuredLedger } from '@/contracts/unit-economics';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPortalMetadataContext();
  return { title: locale === 'da' ? 'Kunde' : 'Caller' };
}

function formatWhen(iso: string, isDanish: boolean): string {
  return formatDateTime(iso, isDanish ? 'da' : 'en', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function LeadSectionSkeleton({ title, hint }: { title: string; hint: string }) {
  return (
    <Card>
      <CardHeader title={title} hint={hint} />
      <div className="space-y-3 p-5" aria-busy="true">
        <div className="h-4 w-2/3 animate-pulse rounded bg-[var(--surface-raised)]" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-[var(--surface-raised)]" />
        <div className="h-16 w-full animate-pulse rounded-xl bg-[var(--surface-raised)]" />
      </div>
    </Card>
  );
}

async function LeadConversationSection({
  userId,
  contactId,
  isDanish,
  canSendCustomerMessage,
}: {
  userId: string;
  contactId: string;
  isDanish: boolean;
  canSendCustomerMessage: boolean;
}) {
  const messages = await listMessages(userId, contactId);
  const t = (da: string, en: string) => (isDanish ? da : en);

  return (
    <Card id="customer-conversation" className="scroll-mt-24">
      <CardHeader
        title={t('Samtale med kunden', 'Customer conversation')}
        hint={
          messages.length === 0
            ? t('Ingen beskeder endnu', 'No messages yet')
            : `${messages.length} ${t('beskeder', 'messages')}`
        }
        action={<MessageSquare size={15} className="text-[var(--muted)]" aria-hidden />}
      />
      {messages.length === 0 ? (
        <EmptyState
          icon={<MessageSquare size={20} />}
          title={t('Ingen samtale endnu', 'No conversation yet')}
          description={t(
            'Når kunden skriver eller taler med AI’en, vises det her.',
            'When the customer messages or talks to the AI, it appears here.',
          )}
        />
      ) : (
        <ul className="space-y-3 p-5">
          {messages.map((message) => {
            const inbound = message.direction === 'inbound';
            return (
              <li key={message.id} className={inbound ? 'flex justify-start' : 'flex justify-end'}>
                <div className={`chat-bubble ${inbound ? 'chat-bubble-ai' : 'chat-bubble-customer'}`}>
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted)]">
                    <span>{message.sender}</span>
                    <span className="tabular-nums">{formatWhen(message.created_at, isDanish)}</span>
                  </div>
                  <p className="whitespace-pre-wrap">
                    <TranslatableText text={message.content} />
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {canSendCustomerMessage && <CustomerMessageForm contactId={contactId} isDanish={isDanish} />}
    </Card>
  );
}

async function LeadSecondarySections({
  userId,
  tenantId,
  tenantSlug,
  contactId,
  contactName,
  mediaUploadUrl,
  isDanish,
}: {
  userId: string;
  tenantId: string;
  tenantSlug: string;
  contactId: string;
  contactName: string;
  mediaUploadUrl: string;
  isDanish: boolean;
}) {
  const [calls, estimates, inspections, mediaItems, contractorQuotes, overrunAlerts] = await Promise.all([
    listCallsForContact(userId, contactId),
    listProjectEstimates(userId, contactId),
    listInspectionRequests(userId, contactId),
    listContactMedia(userId, contactId),
    listContractorQuotes(userId, contactId),
    listQuoteOverrunAlerts(userId, contactId),
  ]);

  const t = (da: string, en: string) => (isDanish ? da : en);
  const dkk = (value: number) => formatDkk(value, isDanish ? 'da' : 'en');

  return (
    <>
      {/* Project Media & Photos */}
      <Card>
        <CardHeader
          title={t('Projektbilleder', 'Project Photos')}
          hint={
            mediaItems.length === 0
              ? t('Ingen billeder uploadet endnu', 'No photos uploaded yet')
              : `${mediaItems.length} ${t('filer modtaget', 'files received')}`
          }
          action={
            mediaItems.length > 0 ? (
              <a
                href={mediaUploadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass('ghost', 'sm')}
              >
                <Upload size={12} />
                {t('Upload flere', 'Upload more')}
              </a>
            ) : undefined
          }
        />
        <div className="p-5">
          {mediaItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--line)] p-6 text-center">
              <Camera className="mx-auto mb-2 h-8 w-8 text-[var(--muted)] opacity-60" />
              <p className="mb-3 text-xs text-[var(--text-secondary)]">
                {t(
                  'Kunden kan uploade fotos via mobillinket. AI-assistenten kan også sende linket automatisk under opkaldet.',
                  'Caller can upload photos via the mobile link. The voice assistant also sends it automatically during scoping.',
                )}
              </p>
              <a
                href={mediaUploadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass('secondary', 'sm')}
              >
                <ExternalLink size={12} />
                {t('Gå til foto-upload', 'Open upload link')}
              </a>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {mediaItems.map((item) => {
                const isVideo = item.media_kind === 'video' || item.mime_type.startsWith('video/');
                return (
                  <div
                    key={item.id}
                    className="group relative flex aspect-square flex-col justify-end overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-2"
                  >
                    {isVideo ? (
                      <video
                        src={`/api/media/file/${item.id}`}
                        controls
                        preload="metadata"
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                    ) : (
                      <a
                        href={`/api/media/file/${item.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="absolute inset-0"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={`/api/media/file/${item.id}`}
                          alt={item.description || item.file_name}
                          loading="lazy"
                          className="h-full w-full object-cover transition-opacity group-hover:opacity-90"
                        />
                      </a>
                    )}
                    <div className="pointer-events-none relative z-10 truncate rounded bg-[var(--panel)]/90 px-1.5 py-1 text-[10px] text-[var(--text)]">
                      {item.ai_model ? `[${item.ai_model.split('/').pop()}] ` : ''}
                      {item.description || item.file_name}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      {/* Contractor Formal Offers & +15% Overrun Alerts */}
      {(contractorQuotes.length > 0 || overrunAlerts.length > 0) && (
        <Card>
          <CardHeader
            title={t('Formelle tilbud & overskridelsesvarsler', 'Contractor Formal Offers & Overrun Alerts')}
            hint={`${contractorQuotes.length} ${t('tilbud/overslag', 'quotes')} · ${overrunAlerts.length} ${t('varsler', 'alerts')}`}
            action={<FileCheck2 size={15} className="text-[var(--muted)]" aria-hidden />}
          />
          <div className="space-y-4 p-5">
            {overrunAlerts.length > 0 && (
              <div className="space-y-2">
                {overrunAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="space-y-1 rounded-xl border border-[var(--border-control)] bg-[var(--surface-raised)] p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-semibold text-[var(--text)]">
                        <AlertTriangle size={13} aria-hidden />
                        {t('AB-Forbruger § 24, stk. 2 · +15 % prisvarsel', 'AB-Forbruger § 24(2) · +15% Overrun Alert')}
                      </span>
                      <Badge tone="warning">
                        v{alert.reviewed_version} · +{alert.overrun_pct.toFixed(1)}%
                      </Badge>
                    </div>
                    <p className="tabular-nums text-[var(--text-secondary)]">
                      {t('Gennemgået overslag', 'Reviewed baseline')}: {dkk(alert.baseline_inc_vat_dkk)} kr. →{' '}
                      {t('Revideret', 'Revised')}: {dkk(alert.revised_inc_vat_dkk)} kr. ({alert.status})
                    </p>
                  </div>
                ))}
              </div>
            )}

            {contractorQuotes.map((quote) => {
              const offerToken =
                quote.quote_kind === 'formal_offer' &&
                (quote.status === 'published' || quote.status === 'accepted' || quote.status === 'withdrawn')
                  ? signFormalOfferToken({
                      tenantId: quote.tenant_id,
                      contactId: quote.contact_id,
                      quoteId: quote.id,
                      versionNumber: quote.version_number,
                    })
                  : null;
              return (
                <div
                  key={quote.id}
                  className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-[var(--text)]">{quote.title}</span>
                      <Badge tone="neutral">v{quote.version_number}</Badge>
                      <Badge tone="neutral">{quote.quote_kind}</Badge>
                    </div>
                    <Badge
                      tone={quote.status === 'accepted' ? 'success' : quote.status === 'published' ? 'accent' : 'neutral'}
                      dot
                    >
                      {quote.status}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
                    <span>
                      {quote.trade_category} · {dkk(quote.total_inc_vat_dkk)} kr. inkl. moms
                    </span>
                    {quote.accepted_artifact_sha256 ? (
                      <span className="font-mono text-[10px] text-[var(--muted)]">
                        SHA-256: {quote.accepted_artifact_sha256.slice(0, 12)}…
                      </span>
                    ) : null}
                  </div>
                  {offerToken ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <a
                        href={`/offer/${offerToken}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonClass('secondary', 'sm')}
                      >
                        <ExternalLink size={11} />
                        {t('Åbn kundetilbud', 'Open offer page')}
                      </a>
                      {quote.status === 'accepted' ? (
                        <a
                          href={`/api/quotes/offers/${offerToken}?format=pdf`}
                          className={buttonClass('ghost', 'sm')}
                        >
                          {t('Hent bekræftelse (PDF)', 'Download PDF')}
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          title={t('Test AI-opkald', 'Test AI voice')}
          hint={t('Hør hvordan din AI svarer denne kunde.', 'Preview how your AI answers this customer.')}
        />
        <div className="p-5">
          <CallPanel
            tenantId={tenantId}
            tenantSlug={tenantSlug}
            contactId={contactId}
            contactName={contactName}
            isDanish={isDanish}
          />
        </div>
      </Card>

      {calls.length > 0 ? (
        <section>
          <SectionTitle action={<Badge tone="neutral">{calls.length}</Badge>}>
            {t('Opkald', 'Calls')}
          </SectionTitle>
          <div className="space-y-4">
            {calls.slice(0, 3).map((call, index) => (
              <CallRecording
                key={call.id}
                call={call}
                isDanish={isDanish}
                index={index}
                total={Math.min(calls.length, 3)}
              />
            ))}
            {calls.length > 3 ? (
              <details className="group glass">
                <summary className="cursor-pointer list-none px-5 py-3 text-[13px] font-medium text-[var(--text-secondary)]">
                  {t(`Vis ældre opkald (${calls.length - 3})`, `Show older calls (${calls.length - 3})`)}
                </summary>
                <div className="space-y-4 border-t border-[var(--line)] p-4">
                  {calls.slice(3).map((call, index) => (
                    <CallRecording
                      key={call.id}
                      call={call}
                      isDanish={isDanish}
                      index={index + 3}
                      total={calls.length}
                    />
                  ))}
                </div>
              </details>
            ) : null}
          </div>
        </section>
      ) : null}

      {estimates.length > 0 || inspections.length > 0 ? (
        <Card>
          <CardHeader
            title={t('Overslag og besigtigelser', 'Estimates and inspections')}
            hint={`${estimates.length} ${t('overslag', 'estimates')} · ${inspections.length} ${t('anmodninger', 'requests')}`}
          />
          <div className="space-y-4 p-5">
            {estimates.map((estimate) => {
              const ledger = (estimate.unit_breakdown_json as { structuredLedger?: StructuredLedger } | null)
                ?.structuredLedger;

              return (
                <article key={estimate.id} className="surface-raised space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold">{estimate.project_type}</h3>
                    <span className="text-[11px] tabular-nums text-[var(--muted)]">
                      {formatWhen(estimate.created_at, isDanish)}
                    </span>
                  </div>
                  <p className="text-[17px] font-medium tabular-nums tracking-[-0.02em] text-[var(--accent-primary)]">
                    {dkk(estimate.estimated_min_dkk)}–{dkk(estimate.estimated_max_dkk)} DKK
                  </p>

                  {/* Split 3-section cost breakdown (VAL-COST-007) */}
                  {ledger ? (
                    <div className="grid gap-2.5 border-t border-[var(--line)] pt-3 text-[11px] sm:grid-cols-3">
                      <div className="rounded-lg border border-[var(--line)] bg-[var(--panel)] p-2.5">
                        <span className="block font-semibold text-[var(--text)]">
                          Base Renovation Scope
                        </span>
                        <span className="mt-0.5 block text-[var(--muted)]">
                          {ledger.baseRenovationScope.titleDa}
                        </span>
                        <span className="mt-1 block font-medium tabular-nums text-[var(--text)]">
                          {dkk(ledger.baseRenovationScope.incVatDkk.min)}–{dkk(ledger.baseRenovationScope.incVatDkk.max)} kr.
                        </span>
                      </div>
                      <div className="rounded-lg border border-[var(--line)] bg-[var(--panel)] p-2.5">
                        <span className="block font-semibold text-[var(--text)]">
                          Triggered Statutory Compliance &amp; Logistics
                        </span>
                        <span className="mt-0.5 block text-[var(--muted)]">
                          {ledger.triggeredComplianceAndLogistics.titleDa}
                        </span>
                        <span className="mt-1 block font-medium tabular-nums text-[var(--text)]">
                          {dkk(ledger.triggeredComplianceAndLogistics.incVatDkk.min)}–{dkk(ledger.triggeredComplianceAndLogistics.incVatDkk.max)} kr.
                        </span>
                      </div>
                      <div className="rounded-lg border border-[var(--line)] bg-[var(--panel)] p-2.5">
                        <span className="block font-semibold text-[var(--text)]">
                          Recommended Contingency &amp; Pre-Inspection
                        </span>
                        <span className="mt-0.5 block text-[var(--muted)]">
                          {ledger.recommendedContingencyAndPreInspection.titleDa}
                        </span>
                        <span className="mt-1 block font-medium tabular-nums text-[var(--text)]">
                          +{dkk(ledger.recommendedContingencyAndPreInspection.totalRecommendedIncVatDkk.min)}–{dkk(ledger.recommendedContingencyAndPreInspection.totalRecommendedIncVatDkk.max)} kr.
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {estimate.estimated_hours_min && estimate.estimated_hours_max ? (
                    <div className="flex flex-wrap gap-2 text-[11px] tabular-nums text-[var(--text-secondary)]">
                      <span className="rounded border border-[var(--line)] px-2 py-0.5">
                        {t('Arbejdstid', 'Labor')}: {estimate.estimated_hours_min}–{estimate.estimated_hours_max} {t('timer', 'hrs')}
                      </span>
                      {estimate.calendar_days_min && estimate.calendar_days_max ? (
                        <span className="rounded border border-[var(--line)] px-2 py-0.5">
                          {t('Byggetid', 'Timeline')}: {estimate.calendar_days_min}–{estimate.calendar_days_max} {t('arbejdsdage', 'days')}
                        </span>
                      ) : null}
                      {estimate.contingency_min_dkk && estimate.contingency_max_dkk ? (
                        <span className="rounded border border-[var(--line)] px-2 py-0.5">
                          {t('Risikotillæg (skjulte forhold)', 'Hidden-risk buffer')}: +{dkk(estimate.contingency_min_dkk)}–{dkk(estimate.contingency_max_dkk)} DKK
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  <p className="text-[12px] leading-5 text-[var(--text-secondary)]">
                    {estimate.scope_details}
                    {estimate.square_meters ? ` · ${estimate.square_meters} m²` : ''}
                  </p>
                  {Array.isArray(estimate.risk_factors_json) && estimate.risk_factors_json.length > 0 ? (
                    <ul className="space-y-1 border-t border-[var(--line)] pt-2 text-[11px] text-[var(--muted)]">
                      {estimate.risk_factors_json.map((rf, idx) => (
                        <li key={rf.key || idx} className="flex items-center justify-between gap-2">
                          <span>
                            {rf.triggeredByVideo ? '● ' : '○ '}
                            {rf.labelDa || rf.key}
                          </span>
                          {rf.minExtraIncVatDkk && rf.maxExtraIncVatDkk ? (
                            <span className="shrink-0 tabular-nums">
                              +{dkk(rf.minExtraIncVatDkk)}–{dkk(rf.maxExtraIncVatDkk)} kr.
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="text-[11px] text-[var(--muted)]">
                    {t('Vejledende overslag inkl. 25% moms, ikke bindende', 'Non-binding estimate incl. VAT')}
                  </p>
                </article>
              );
            })}
            {inspections.map((inspection) => (
              <article key={inspection.id} className="surface-raised p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-[13px] font-semibold">
                    <CalendarCheck size={14} className="text-[var(--accent-primary)]" aria-hidden />
                    {t('Besigtigelsesanmodning', 'Inspection request')}
                  </h3>
                  <Badge tone="warning">{inspection.status}</Badge>
                </div>
                <p className="mt-2 text-[12px] leading-5 text-[var(--text-secondary)]">
                  {inspection.requested_time_text} · {inspection.address || t('Adresse mangler', 'No address')}
                </p>
                <p className="mt-2 text-[11px] text-[var(--muted)]">
                  {t('Ønsket tid er ikke bekræftet af kontoret.', 'The requested time is not confirmed by the office.')}
                </p>
              </article>
            ))}
          </div>
        </Card>
      ) : null}
    </>
  );
}

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ escalation?: string }>;
}) {
  const { id } = await params;
  const { escalation: escalationId } = await searchParams;
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);

  // A malformed id must be a 404, not a Postgres 22P02 error surfacing as a 500.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound();

  // Fast critical path: fetch only what is needed to render summary, actions, and LeadDetailForm.
  // RLS + explicit tenant match decide visibility: cross-tenant ids return 404.
  const [contact, tenant, contactTenantId, serviceJobs] = await Promise.all([
    getContact(session.userId, id),
    getTenantFacts(session.userId, tenantId),
    getContactTenantIdRecord(id),
    listServiceJobs(session.userId, id, 5).catch(() => []),
  ]);
  if (!contact || !tenant || contactTenantId !== tenantId) notFound();
  if (!isFeatureEnabled(tenant, 'leads_crm')) redirect('/portal');

  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => (isDanish ? da : en);
  const dkk = (value: number) => formatDkk(value, isDanish ? 'da' : 'en');

  // A follow-up item opens here first so the owner sees who the customer is;
  // only an open escalation belonging to this contact can be pinned.
  const pinnedEscalation =
    escalationId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(escalationId)
      ? await getOpenEscalationForContact(session.userId, tenantId, escalationId, contact.id)
      : null;

  const appOrigin = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const completedJob = serviceJobs.find((job) => job.status === 'completed' && Boolean(job.completed_at)) ?? null;
  const reviewToken = completedJob
    ? signReviewToken(tenant.id, contact.id, 30 * 24 * 3600, { jobId: completedJob.id })
    : null;
  const reviewUrl = reviewToken ? `${appOrigin}/review/${reviewToken}` : null;
  const mediaToken = signMediaUploadToken(tenant.id, contact.id);
  const mediaUploadUrl = `${appOrigin}/media/upload?token=${mediaToken}`;

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow={t('Kunde', 'Caller')}
        title={contact.full_name ?? t('Unavngivet kunde', 'Unnamed caller')}
        description={
          [contact.phone_number, contact.email].filter(Boolean).join(' · ') ||
          t('Ingen kontaktoplysninger', 'No contact details')
        }
        actions={
          <Link href="/portal/leads" className={buttonClass('ghost', 'sm')}>
            <ArrowLeft size={13} />
            {t('Alle kunder', 'All callers')}
          </Link>
        }
      />

      {pinnedEscalation ? (
        <Card className="border-[var(--danger-line)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--danger)]">
                <AlertTriangle size={15} aria-hidden />
                {t('Kræver opfølgning', 'Needs follow-up')}
              </p>
              <p className="mt-1.5 text-[12.5px] leading-5 text-[var(--text-secondary)]">
                {pinnedEscalation.briefing || pinnedEscalation.reason.replaceAll('_', ' ')}
              </p>
              <Link
                href="#customer-conversation"
                className="mt-2 inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-primary)] hover:underline"
              >
                <MessageSquare size={12} aria-hidden />
                {t('Se hele chatten', 'See the whole chat')}
              </Link>
            </div>
            <form action={resolveEscalationAction} className="shrink-0">
              <input type="hidden" name="escalationId" value={pinnedEscalation.id} />
              <input type="hidden" name="contactId" value={contact.id} />
              <SubmitButton variant="secondary" size="sm" pendingLabel={t('Gemmer…', 'Saving…')}>
                {t('Marker klaret', 'Mark resolved')}
              </SubmitButton>
            </form>
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <Card className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-5">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={contact.full_name} size={46} />
                <div className="min-w-0">
                  <h2 className="truncate text-[15px] font-semibold tracking-[-0.02em]">
                    {contact.full_name ?? '—'}
                  </h2>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <StagePill stage={contact.pipeline_stage} danish={isDanish} />
                    <Badge tone={contact.ai_auto_reply_enabled ? 'success' : 'warning'} dot>
                      {contact.ai_auto_reply_enabled ? t('AI slået til', 'AI enabled') : t('AI sat på pause', 'AI paused')}
                    </Badge>
                    <Badge tone="neutral">
                      {contact.preferred_language === 'da' ? 'Dansk' : 'English'}
                    </Badge>
                  </div>
                </div>
              </div>
              <dl className="flex shrink-0 items-center gap-6">
                <div>
                  <dt className="text-[12px] text-[var(--muted)]">{t('Værdi · DKK', 'Value · DKK')}</dt>
                  <dd className="mt-1 text-[18px] font-medium tabular-nums tracking-[-0.03em]">
                    {dkk(contact.estimated_value_dkk)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] text-[var(--muted)]">{t('Score', 'Score')}</dt>
                  <dd className="mt-2">
                    <ScoreBar score={contact.lead_score} />
                  </dd>
                </div>
              </dl>
            </div>
            <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
              <Link href="#customer-conversation" className={buttonClass('primary', 'sm', 'min-h-11')}>
                <MessageSquare size={15} aria-hidden />
                {t('Chat med kunden', 'Chat with customer')}
              </Link>
              {contact.phone_number ? (
                <a href={`tel:${contact.phone_number}`} className={buttonClass('secondary', 'sm')}>
                  <Phone size={13} />
                  {contact.phone_number}
                </a>
              ) : null}
              {contact.email ? (
                <a href={`mailto:${contact.email}`} className={buttonClass('secondary', 'sm')}>
                  {contact.email}
                </a>
              ) : null}
              <CustomerAiWidgetButton
                tenantId={tenant.id}
                tenantName={tenant.name}
                contactId={contact.id}
                contactName={contact.full_name ?? t('Kunde', 'Customer')}
                isDanish={isDanish}
              />
              {!session.isLocalViewerFallback ? (
                <CopyVerifiedReconnectLinkButton
                  tenantId={tenant.id}
                  contactId={contact.id}
                  isDanish={isDanish}
                />
              ) : null}
              <AskReviewButton
                customerName={contact.full_name ?? ''}
                businessName={tenant.name}
                reviewUrl={reviewUrl}
                googleReviewUrl={tenant.google_review_url ?? null}
                autoReviewEnabled={Boolean(tenant.auto_review_enabled)}
                isDanish={isDanish}
              />
              <Link href={`/chat/${contact.id}`} className={buttonClass('ghost', 'sm')}>
                <MessageSquare size={13} />
                {t('Åbn chatside', 'Open chat page')}
              </Link>
            </div>
          </Card>

          <Card>
            <CardHeader title={t('Opsummering', 'Lead summary')} />
            <p className="whitespace-pre-wrap p-5 text-sm leading-6 text-[var(--text-secondary)]">
              <TranslatableText
                text={
                  contact.shared_memory_summary?.replace(/\[(?:visitor|unverified_caller_id):[^\]]+\]/g, '').trim() ||
                  t('Der er ingen opsummering endnu.', 'No summary yet.')
                }
              />
            </p>
          </Card>

          <Suspense
            fallback={
              <LeadSectionSkeleton
                title={t('Samtale med kunden', 'Customer conversation')}
                hint={t('Henter beskeder…', 'Loading messages…')}
              />
            }
          >
            <LeadConversationSection
              userId={session.userId}
              contactId={contact.id}
              isDanish={isDanish}
              canSendCustomerMessage={!session.isLocalViewerFallback}
            />
          </Suspense>

          <Suspense
            fallback={
              <LeadSectionSkeleton
                title={t('Billeder, tilbud og opkald', 'Media, quotes & calls')}
                hint={t('Henter historik…', 'Loading history…')}
              />
            }
          >
            <LeadSecondarySections
              userId={session.userId}
              tenantId={tenant.id}
              tenantSlug={tenant.slug}
              contactId={contact.id}
              contactName={contact.full_name ?? t('Kunde', 'Caller')}
              mediaUploadUrl={mediaUploadUrl}
              isDanish={isDanish}
            />
          </Suspense>
        </div>
        <div className="xl:sticky xl:top-20">
          <LeadDetailForm
            contactId={contact.id}
            isDanish={isDanish}
            defaultStage={contact.pipeline_stage}
            defaultScore={contact.lead_score}
            defaultValue={contact.estimated_value_dkk}
            defaultSummary={contact.shared_memory_summary}
            autoReply={contact.ai_auto_reply_enabled}
          />
        </div>
      </div>
      <p className="text-[12px] text-[var(--muted)]">
        {t('Oprettet', 'Created')} {formatWhen(contact.created_at, isDanish)}
      </p>
    </div>
  );
}
