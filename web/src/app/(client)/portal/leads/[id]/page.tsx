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
  ShieldCheck,
  Star,
  Upload,
} from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import {
  getContact,
  getTenantFacts,
  listCallsForContact,
  listContactMedia,
  listContactReviews,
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
import { CallPanel } from '@/components/call/CallPanel';
import { CallRecording } from '@/components/call/CallRecording';
import { PipelineIntelligenceHeader } from '@/components/leads/PipelineIntelligenceHeader';
import { signReviewToken } from '@/lib/review/tokens';
import { signMediaUploadToken } from '@/lib/media/tokens';
import { signFormalOfferToken } from '@/lib/quotes/offer-tokens';
import { LeadDetailForm } from './LeadDetailForm';
import { getServerLocale } from '@/lib/i18n/server';
import { isFeatureEnabled } from '@/lib/features/provisioning';
import type { StructuredLedger } from '@/contracts/unit-economics';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Caller' };
const dkk = (value: number) => value.toLocaleString('da-DK', { maximumFractionDigits: 0 });

export default async function LeadDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);

  // RLS decides visibility: a cross-tenant id returns null, not someone else's data.
  const [contact, tenant] = await Promise.all([
    getContact(session.userId, id),
    getTenantFacts(session.userId, tenantId),
  ]);
  if (!contact || !tenant) notFound();
  if (!isFeatureEnabled(tenant, 'leads_crm')) redirect('/portal');

  const [
    messages,
    calls,
    estimates,
    inspections,
    mediaItems,
    reviews,
    serviceJobs,
    contractorQuotes,
    overrunAlerts,
  ] = await Promise.all([
    listMessages(session.userId, contact.id),
    listCallsForContact(session.userId, contact.id),
    listProjectEstimates(session.userId, contact.id),
    listInspectionRequests(session.userId, contact.id),
    listContactMedia(session.userId, contact.id),
    listContactReviews(session.userId, contact.id),
    listServiceJobs(session.userId, contact.id),
    listContractorQuotes(session.userId, contact.id),
    listQuoteOverrunAlerts(session.userId, contact.id),
  ]);

  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => (isDanish ? da : en);
  const when = (iso: string) =>
    new Date(iso).toLocaleString(isDanish ? 'da-DK' : 'en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });

  const appOrigin = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const completedJob = serviceJobs.find((job) => job.status === 'completed' && Boolean(job.completed_at)) ?? null;
  const reviewToken = completedJob
    ? signReviewToken(tenant.id, contact.id, 30 * 24 * 3600, { jobId: completedJob.id })
    : null;
  const reviewUrl = reviewToken ? `${appOrigin}/review/${reviewToken}` : undefined;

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

      {/* Pipeline Intelligence Header */}
      <PipelineIntelligenceHeader
        stage={contact.pipeline_stage}
        estimatedValueDkk={contact.estimated_value_dkk}
        isDanish={isDanish}
        customerName={contact.full_name}
        reviewUrl={reviewUrl}
        mediaUploadUrl={mediaUploadUrl}
      />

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
            {contact.shared_memory_summary ? (
              <p className="surface-raised mt-5 whitespace-pre-wrap p-4 text-[13px] leading-6 text-[var(--text-secondary)]">
                {contact.shared_memory_summary}
              </p>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-2 border-t border-[var(--line)] pt-4">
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
              <Link href={`/chat/${contact.id}`} className={buttonClass('ghost', 'sm')}>
                <MessageSquare size={13} />
                {t('Åbn chatside', 'Open chat page')}
              </Link>
            </div>
          </Card>

          {/* Project Media & Photos */}
          <Card>
            <CardHeader
              title={t('Projektbilleder & Dokumentation', 'Project Photos & Media')}
              hint={
                mediaItems.length === 0
                  ? t('Ingen billeder uploadet endnu', 'No photos uploaded yet')
                  : `${mediaItems.length} ${t('filer modtaget', 'files received')}`
              }
              action={
                <a
                  href={mediaUploadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClass('ghost', 'sm')}
                >
                  <Upload size={12} />
                  {t('Åbn uploadside', 'Open upload page')}
                </a>
              }
            />
            <div className="p-5">
              {mediaItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--line)] p-6 text-center">
                  <Camera className="w-8 h-8 text-[var(--muted)] mx-auto mb-2 opacity-60" />
                  <p className="text-xs text-[var(--text-secondary)] mb-3">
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
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {mediaItems.map((item) => {
                    const isVideo = item.media_kind === 'video' || item.mime_type.startsWith('video/');
                    return (
                      <div
                        key={item.id}
                        className="group relative aspect-square rounded-xl overflow-hidden border border-[var(--line)] bg-[var(--surface-raised)] flex flex-col justify-end p-2"
                      >
                        {isVideo ? (
                          <video
                            src={`/api/media/file/${item.id}`}
                            controls
                            preload="metadata"
                            className="absolute inset-0 w-full h-full object-cover"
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
                              className="w-full h-full object-cover group-hover:opacity-90 transition-opacity"
                            />
                          </a>
                        )}
                        <div className="relative z-10 pointer-events-none rounded bg-[var(--panel)]/90 px-1.5 py-1 text-[10px] text-[var(--text)] truncate">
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
              <div className="p-5 space-y-4">
                {overrunAlerts.length > 0 && (
                  <div className="space-y-2">
                    {overrunAlerts.map((alert) => (
                      <div
                        key={alert.id}
                        className="rounded-xl border border-[var(--border-control)] bg-[var(--surface-raised)] p-3.5 text-xs space-y-1"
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
                        <p className="text-[var(--text-secondary)] tabular-nums">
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
                      className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-xs space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[var(--text)]">{quote.title}</span>
                          <Badge tone="neutral">v{quote.version_number}</Badge>
                          <Badge tone="neutral">{quote.quote_kind}</Badge>
                        </div>
                        <Badge tone={quote.status === 'accepted' ? 'success' : quote.status === 'published' ? 'accent' : 'neutral'} dot>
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
                        <div className="pt-1 flex flex-wrap gap-2">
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

          {/* Neutral Completed-Job Review Invitation & Verification */}
          <Card>
            <CardHeader
              title={t('Neutral kundeanmeldelse', 'Neutral Completed-Job Review Invitation')}
              hint={t(
                'Alle kunder med et afsluttet service_jobs-forløb modtager samme neutrale invitation uden score-filtrering.',
                'All completed-job customers receive the same neutral review invitation and public Google option without rating filtering.',
              )}
              action={
                completedJob ? (
                  <Badge tone="success" dot>
                    <ShieldCheck size={12} className="mr-1" />
                    {t('Afsluttet job verificeret', 'Completed job verified')}
                  </Badge>
                ) : (
                  <Badge tone="neutral">
                    {t('Afventer afsluttet job', 'Awaiting completed service job')}
                  </Badge>
                )
              }
            />
            <div className="p-5 space-y-4">
              {reviewUrl ? (
                <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-[var(--surface-raised)] border border-[var(--line)]">
                  <div>
                    <span className="text-xs font-semibold text-[var(--text-primary)] block">
                      {t('Job-bundet neutralt anmeldelseslink', 'Job-bound neutral review link')}
                    </span>
                    <span className="text-[11px] text-[var(--muted)] font-mono break-all block mt-0.5">
                      {reviewUrl}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(`Hej ${contact.full_name || ''}, tak for samarbejdet! Du kan dele din ærlige feedback her: ${reviewUrl}`)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonClass('secondary', 'sm')}
                    >
                      WhatsApp
                    </a>
                    <a
                      href={reviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={buttonClass('primary', 'sm')}
                    >
                      <ExternalLink size={11} />
                      {t('Åbn', 'Open')}
                    </a>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] p-4 text-xs text-[var(--text-secondary)]">
                  {t(
                    'Anmeldelsesinvitation kan først oprettes og sendes, når et konkret servicejob (service_jobs) er markeret som afsluttet.',
                    'A review invitation can only be issued once an underlying service_jobs record is marked completed.',
                  )}
                </div>
              )}

              {reviews.length > 0 && (
                <div className="space-y-2 pt-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)] block">
                    {t('Modtagne anmeldelser & verifikation', 'Received reviews & verification disclosure')} ({reviews.length})
                  </span>
                  <div className="space-y-2">
                    {reviews.map((rev) => (
                      <div
                        key={rev.id}
                        className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-raised)] text-xs flex items-start justify-between gap-3"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <div className="flex text-[var(--text)]">
                              {Array.from({ length: Math.round(rev.rating) }).map((_, i) => (
                                <Star key={i} size={12} className="fill-current" />
                              ))}
                            </div>
                            <span className="font-semibold text-[var(--text-primary)]">
                              {rev.rating} / 5
                            </span>
                            <span className="text-[var(--muted)]">•</span>
                            <span className="text-[11px] text-[var(--muted)]">{when(rev.created_at)}</span>
                          </div>
                          <p className="text-[var(--text-secondary)] leading-relaxed">
                            {rev.feedback_text || t('Ingen skriftlig kommentar', 'No written comment')}
                          </p>
                          <p className="mt-1 text-[10px] text-[var(--muted)]">
                            {rev.is_verified_experience
                              ? t(
                                  `Verificeret kundeoplevelse (${rev.verification_method || 'service_job_completed'})`,
                                  `Verified customer experience (${rev.verification_method || 'service_job_completed'})`,
                                )
                              : t(
                                  `Ikke verificeret internt (${rev.verification_method || 'unverified'})`,
                                  `Unverified experience (${rev.verification_method || 'unverified'})`,
                                )}
                          </p>
                        </div>
                        <Badge tone={rev.is_verified_experience ? 'success' : 'neutral'}>
                          {rev.is_verified_experience ? t('Verificeret', 'Verified') : t('Ikke verificeret', 'Unverified')}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title={t('Ring til kunden', 'Call this customer')}
              hint={t('Prøv AI-receptionisten i browseren med kundens kontekst.', 'Try the AI receptionist in your browser with this caller’s context.')}
              action={<Badge tone="neutral">WebRTC</Badge>}
            />
            <div className="p-5">
              <CallPanel
                tenantId={tenant.id}
                tenantSlug={tenant.slug}
                contactId={contact.id}
                contactName={contact.full_name ?? t('Kunde', 'Caller')}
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
                    <article key={estimate.id} className="surface-raised p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-[13px] font-semibold">{estimate.project_type}</h3>
                        <span className="text-[11px] tabular-nums text-[var(--muted)]">
                          {when(estimate.created_at)}
                        </span>
                      </div>
                      <p className="text-[17px] font-medium tabular-nums tracking-[-0.02em] text-[var(--accent-primary)]">
                        {dkk(estimate.estimated_min_dkk)}–{dkk(estimate.estimated_max_dkk)} DKK
                      </p>

                      {/* Split 3-section cost breakdown (VAL-COST-007) */}
                      {ledger ? (
                        <div className="grid gap-2.5 sm:grid-cols-3 border-t border-[var(--line)] pt-3 text-[11px]">
                          <div className="rounded-lg border border-[var(--line)] bg-[var(--panel)] p-2.5">
                            <span className="block font-semibold text-[var(--text)]">
                              Base Renovation Scope
                            </span>
                            <span className="block text-[var(--muted)] mt-0.5">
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
                            <span className="block text-[var(--muted)] mt-0.5">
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
                            <span className="block text-[var(--muted)] mt-0.5">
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

          <Card>
            <CardHeader
              title={t('Samtale', 'Conversation')}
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
                          <span className="tabular-nums">{when(message.created_at)}</span>
                        </div>
                        <p className="whitespace-pre-wrap">{message.content}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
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
      <p className="text-[12px] text-[var(--muted)]">
        {t('Oprettet', 'Created')} {when(contact.created_at)}
      </p>
    </div>
  );
}
