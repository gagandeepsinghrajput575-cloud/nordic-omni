import type { Metadata } from 'next';
import { getContactTenantIdRecord } from '@/lib/db/trusted-records';
import { getSavedReceptionistAnswers, receptionistKnowledgeTitles } from '@/lib/receptionist-onboarding';
import Link from 'next/link';
import { OwnerAssistantPreview } from '@/components/showcase/OwnerAssistantPreview';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getContact, getTenantFacts, listContacts, listKnowledge } from '@/lib/db/queries';
import { getChatState, listChatMessages } from '@/lib/db/client-chat';
import { ClientDirectChatPanel } from '@/components/portal/ClientDirectChatPanel';
import { PageHeader } from '@/components/ui/feedback';
import { isFeatureEnabled } from '@/lib/features/provisioning';
import { getPortalMetadataContext, getServerLocale } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPortalMetadataContext();
  return { title: locale === 'da' ? 'AI-assistent' : 'AI Assistant' };
}

/**
 * The client's standalone AI Assistant & Self-Onboarding chat view.
 *
 * Non-agency users are always pinned to their own session tenant via
 * `resolvePortalTenant`, never from the URL.
 */
export default async function PortalChatPage({
  searchParams,
}: {
  searchParams: Promise<{ contactId?: string; view?: string; editKnowledge?: string }>;
}) {
  const { contactId: rawContactId, view, editKnowledge } = await searchParams;
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);

  const tenant = await getTenantFacts(session.userId, tenantId);
  if (!tenant) redirect('/no-access');
  if (!isFeatureEnabled(tenant, 'chatbot')) redirect('/portal');

  const locale = await getServerLocale(tenant.default_language === 'da-DK' ? 'da' : 'en');
  const isDanish = locale === 'da';

  const activeContact =
    rawContactId && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(rawContactId)
        && await getContactTenantIdRecord(rawContactId) === tenantId
      ? await getContact(session.userId, rawContactId).catch(() => null)
      : null;

  if (tenant.workspace_type === 'demo' && !activeContact && view !== 'chat') {
    const savedAnswers = getSavedReceptionistAnswers(await listKnowledge(session.userId, tenantId));
    return <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title={isDanish ? 'Din AI-assistent' : 'Your AI Assistant'} />
      <OwnerAssistantPreview slug={tenant.slug} language={locale} onboarding savedAnswers={savedAnswers} />
    </div>;
  }

  const [messages, state, contacts] = await Promise.all([
    listChatMessages(session.userId, tenantId, {
      contactId: activeContact?.id ?? null,
      limit: 200,
    }).catch(() => []),
    getChatState(session.userId, tenantId).catch(() => ({
      tenantId,
      aiEnabled: true,
      pausedReason: null,
      updatedAt: new Date(0).toISOString(),
    })),
    listContacts(session.userId, tenantId, 100).catch(() => []),
  ]);

  const target = editKnowledge && !activeContact
    ? (await listKnowledge(session.userId, tenantId)).find(
      (item) => item.id === editKnowledge && receptionistKnowledgeTitles.includes(item.title),
    )
    : null;

  const pipelineCustomers = contacts.map((c) => ({
    id: c.id,
    full_name: c.full_name,
    pipeline_stage: c.pipeline_stage,
  }));

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader
        eyebrow={tenant.name}
        title={isDanish ? 'Din AI-assistent' : 'Your AI Assistant'}
        description={
          isDanish
            ? 'Opdater priser, åbningstider og regler, eller upload en prisliste (CSV/PDF), billeder eller video.'
            : 'Update your rates, opening hours, and rules, or upload a price sheet (CSV/PDF), photos, or video.'
        }
      />
      {tenant.workspace_type === 'demo' && !activeContact && (
        <Link href="/portal/chat" className="text-sm font-medium text-[var(--accent-primary)] underline underline-offset-4">
          {isDanish ? 'Se eller ret opsætningen' : 'Review or edit setup'}
        </Link>
      )}
      <ClientDirectChatPanel
        tenantId={tenantId}
        tenantName={tenant.name}
        contactId={activeContact?.id ?? null}
        contactName={activeContact?.full_name ?? null}
        pipelineCustomers={pipelineCustomers}
        isDanish={isDanish}
        key={activeContact?.id ?? target?.id ?? 'chat'}
        initialDraft={target ? `${isDanish ? 'Opdater dokument' : 'Update document'} ${target.title}: ` : undefined}
        initialMessages={messages}
        initialState={state}
      />
    </div>
  );
}
