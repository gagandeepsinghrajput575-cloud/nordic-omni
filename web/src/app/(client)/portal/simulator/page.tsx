import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { MessageSquare, Phone } from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getSimulatorCustomerHistory, getTenantFacts, listContacts } from '@/lib/db/queries';
import { getServerLocale } from '@/lib/i18n/server';
import { formatDkk, formatTime } from '@/lib/i18n/format';
import { isFeatureEnabled } from '@/lib/features/provisioning';
import { Badge, Card, CardHeader } from '@/components/ui/core';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { CallPanel } from '@/components/call/CallPanel';
import { OwnerSimulator } from '@/components/portal/OwnerSimulator';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Simulator' };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function SimulatorPage({
  searchParams,
}: {
  searchParams: Promise<{ contact?: string }>;
}) {
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);
  const tenant = await getTenantFacts(session.userId, tenantId);
  if (!tenant) redirect('/no-access');
  if (!isFeatureEnabled(tenant, 'ai_caller')) redirect('/portal');

  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';
  const t = (da: string, en: string) => (isDanish ? da : en);
  const dkk = (value: number) => formatDkk(value, locale);

  const { contact: requestedContact } = await searchParams;
  const contacts = await listContacts(session.userId, tenantId, 50);
  const selected =
    contacts.find((contact) => contact.id === requestedContact) ??
    (requestedContact && UUID_RE.test(requestedContact) ? null : contacts[0]) ??
    null;
  const history = selected
    ? await getSimulatorCustomerHistory(session.userId, tenantId, selected.id)
    : null;

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow={tenant.name}
        title={t('Prøv receptionisten i fred', 'Try the receptionist safely')}
        description={t(
          'Skriv som en kunde og se præcis hvad receptionisten hører, husker og ville gøre. Vælg en kunde for at samle teksttesten, opkaldstesten og kundens historik ét sted.',
          'Type as a customer and see exactly what the receptionist hears, remembers, and would do. Pick a customer to gather the text test, the call test and their history in one place.',
        )}
      />

      {contacts.length > 0 ? (
        <nav aria-label={t('Vælg kunde', 'Choose customer')} className="flex gap-1.5 overflow-x-auto pb-1">
          {contacts.map((contact) => {
            const active = contact.id === selected?.id;
            return (
              <Link
                key={contact.id}
                href={`/portal/simulator?contact=${contact.id}`}
                aria-current={active ? 'page' : undefined}
                className={`pill shrink-0 ${
                  active
                    ? 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                    : ''
                }`}
              >
                {contact.full_name ?? t('Ukendt kunde', 'Unknown caller')}
              </Link>
            );
          })}
        </nav>
      ) : null}

      <OwnerSimulator
        tenantId={tenantId}
        isDanish={isDanish}
        catalog={tenant.pricing_catalog.map((item) => ({ id: item.id, service: item.service }))}
      />

      <div id="test-receptionist" data-guide="test-ai">
        <Card className="flex flex-col">
          <CardHeader
            title={t('Prøv din receptionist', 'Test your receptionist')}
            hint={t(
              'Oplev et opkald, som dine kunder hører det.',
              'Hear a call the way your customers experience it.',
            )}
          />
          <div className="flex flex-1 flex-col justify-center p-5">
            {selected ? (
              <CallPanel
                tenantId={tenant.id}
                tenantSlug={tenant.slug}
                contactId={selected.id}
                contactName={selected.full_name ?? 'Caller'}
                isDanish={isDanish}
              />
            ) : (
              <EmptyState
                compact
                icon={<Phone size={20} />}
                title={t('Ingen kontakter klar', 'No callers yet')}
                description={t(
                  'Tilføj din første kunde for at afprøve opkald.',
                  'Add your first caller to run a test call.',
                )}
              />
            )}
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title={t('Historik & hukommelse', 'History & memory')}
          hint={
            selected
              ? t(
                  `Alt vi har om ${selected.full_name ?? 'kunden'} samlet: hukommelse, samtaler og overslag.`,
                  `Everything we hold about ${selected.full_name ?? 'the customer'} in one place: memory, conversations and estimates.`,
                )
              : t(
                  'Vælg en kunde for at se historikken.',
                  'Pick a customer to see their history.',
                )
          }
        />
        <div className="space-y-5 p-5">
          {!history?.contact ? (
            <p className="py-6 text-center text-[12.5px] text-[var(--muted)]">
              {t('Ingen kunde valgt endnu.', 'No customer selected yet.')}
            </p>
          ) : (
            <>
              <section>
                <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  {t('Hukommelse', 'Memory')}
                </h3>
                {history.contact.shared_memory_summary ? (
                  <p className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-2.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                    {history.contact.shared_memory_summary}
                  </p>
                ) : (
                  <p className="text-[12.5px] text-[var(--muted)]">
                    {t('Ingen hukommelse endnu.', 'No memory yet.')}
                  </p>
                )}
              </section>

              <section>
                <h3 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  <MessageSquare size={12} aria-hidden />
                  {t('Seneste samtaler', 'Recent conversations')}
                </h3>
                {history.messages.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--muted)]">
                    {t('Ingen beskeder endnu.', 'No messages yet.')}
                  </p>
                ) : (
                  <ul className="divide-y divide-[var(--line)] rounded-lg border border-[var(--border-subtle)]">
                    {history.messages.map((message) => (
                      <li key={message.id} className="flex items-start gap-3 px-3 py-2.5">
                        <Badge tone={message.sender === 'customer' ? 'neutral' : 'accent'}>
                          {message.sender === 'customer'
                            ? t('Kunde', 'Customer')
                            : message.sender === 'ai'
                              ? 'AI'
                              : message.sender}
                        </Badge>
                        <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                          {message.content}
                        </p>
                        <span className="shrink-0 text-[11px] tabular-nums text-[var(--muted)]">
                          {formatTime(message.created_at, locale, { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  {t('Seneste overslag', 'Recent estimates')}
                </h3>
                {history.estimates.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--muted)]">
                    {t('Ingen overslag endnu.', 'No estimates yet.')}
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {history.estimates.map((estimate) => (
                      <li
                        key={estimate.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-raised)] px-3 py-2 text-[12.5px]"
                      >
                        <span className="text-[var(--text)]">
                          {estimate.project_type ?? t('Opgave', 'Job')}
                        </span>
                        <span className="tabular-nums text-[var(--text-secondary)]">
                          {estimate.estimated_min_dkk != null && estimate.estimated_max_dkk != null
                            ? `${dkk(estimate.estimated_min_dkk)} – ${dkk(estimate.estimated_max_dkk)} DKK`
                            : '—'}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </Card>
    </div>
  );
}
