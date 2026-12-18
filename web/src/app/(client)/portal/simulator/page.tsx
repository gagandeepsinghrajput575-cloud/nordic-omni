import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Phone } from 'lucide-react';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getSimulatorCustomerHistory, getTenantFacts, listContacts } from '@/lib/db/queries';
import { getServerLocale } from '@/lib/i18n/server';
import { formatDkk, formatTime } from '@/lib/i18n/format';
import { isFeatureEnabled } from '@/lib/features/provisioning';
import { Card, CardHeader } from '@/components/ui/core';
import { Term } from '@/components/ui/Term';
import { EmptyState, PageHeader } from '@/components/ui/feedback';
import { buttonClass } from '@/components/ui/form';
import { CallPanel } from '@/components/call/CallPanel';
import { OwnerSimulator } from '@/components/portal/OwnerSimulator';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'AI receptionist' };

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
    <div className="space-y-6">
      <PageHeader
        eyebrow={tenant.name}
        title={t('Prøv receptionisten i fred', 'Try the receptionist safely')}
        description={t(
          'Skriv som en kunde og se hvad receptionisten hører, husker og ville gøre. Intet gemmes, ringes op eller sendes herfra.',
          'Type as a customer and see what the receptionist hears, remembers and would do. Nothing here is saved, called or sent.',
        )}
        actions={
          selected ? (
            <a href="#test-receptionist" className={buttonClass('primary', 'sm', 'min-h-11')}>
              <Phone size={14} aria-hidden />
              {t('Prøv din receptionist', 'Test your receptionist')}
            </a>
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-[var(--muted)]">
        <Term k="receptionist" />
      </div>

      <OwnerSimulator tenantId={tenantId} isDanish={isDanish} />

      {contacts.length > 0 ? (
        // A plain GET form keeps this server-rendered: no client JS for a picker.
        <form action="/portal/simulator" className="flex flex-wrap items-center gap-2 text-[12.5px] text-[var(--muted)]">
          <label htmlFor="simulator-contact" className="shrink-0">
            {t('Kunde', 'Customer')}
          </label>
          <select
            id="simulator-contact"
            name="contact"
            defaultValue={selected?.id ?? ''}
            className="select min-h-11 w-auto max-w-[280px] py-1 text-[12.5px]"
          >
            {contacts.map((contact) => (
              <option key={contact.id} value={contact.id}>
                {contact.full_name ?? t('Ukendt kunde', 'Unknown caller')}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-secondary btn-sm min-h-11 min-w-11">
            {t('Vis', 'Show')}
          </button>
        </form>
      ) : null}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <div id="test-receptionist" data-guide="test-ai">
          <Card className="flex flex-col">
            <CardHeader title={t('Prøv din receptionist', 'Test your receptionist')} />
            <div className="flex flex-1 flex-col justify-center p-4">
              {selected ? (
                <CallPanel
                  key={selected.id}
                  simulator
                  tenantId={tenant.id}
                  tenantSlug={tenant.slug}
                  contactId={selected.id}
                  contactName={selected.full_name ?? t('Opkalder', 'Caller')}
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
          <CardHeader title={t('Historik & hukommelse', 'History & memory')} />
          <div className="space-y-4 p-4">
            {!history?.contact ? (
              <p className="py-6 text-center text-[12.5px] text-[var(--muted)]">
                {t('Vælg en kunde for at se historikken.', 'Pick a customer to see their history.')}
              </p>
            ) : (
              <>
                <section>
                  <h3 className="mb-2 text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {t('Hukommelse', 'Memory')}
                  </h3>
                  {history.contact.shared_memory_summary ? (
                    <p className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-lg bg-[var(--surface-raised)] px-3 py-2.5 text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
                      {history.contact.shared_memory_summary}
                    </p>
                  ) : (
                    <p className="text-[12.5px] text-[var(--muted)]">
                      {t('Ingen hukommelse endnu.', 'No memory yet.')}
                    </p>
                  )}
                </section>

                <section>
                  <h3 className="mb-1 text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {t('Seneste samtaler', 'Recent conversations')}
                  </h3>
                  {history.messages.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--muted)]">
                      {t('Ingen beskeder endnu.', 'No messages yet.')}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--line)]">
                      {history.messages.map((message) => (
                        <li key={message.id} className="flex items-start gap-3 py-2">
                          <span className="w-14 shrink-0 pt-px text-[11px] font-medium text-[var(--muted)]">
                            {message.sender === 'customer'
                              ? t('Kunde', 'Customer')
                              : message.sender === 'ai'
                                ? 'AI'
                                : message.sender}
                          </span>
                          <p className="min-w-0 flex-1 text-[12.5px] leading-5 text-[var(--text-secondary)]">
                            {message.content}
                          </p>
                          <time className="shrink-0 text-[11px] tabular-nums text-[var(--muted)]">
                            {formatTime(message.created_at, locale, { hour: '2-digit', minute: '2-digit' })}
                          </time>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section>
                  <h3 className="mb-1 text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {t('Seneste overslag', 'Recent estimates')}
                  </h3>
                  {history.estimates.length === 0 ? (
                    <p className="text-[12.5px] text-[var(--muted)]">
                      {t('Ingen overslag endnu.', 'No estimates yet.')}
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--line)]">
                      {history.estimates.map((estimate) => (
                        <li
                          key={estimate.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-[12.5px]"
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
    </div>
  );
}
