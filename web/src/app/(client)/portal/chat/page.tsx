import type { Metadata } from 'next';
import { getContactTenantIdRecord } from '@/lib/db/trusted-records';
import {
  getSavedReceptionistAnswers,
  receptionistKnowledgeTitles,
  receptionistQuestions,
} from '@/lib/receptionist-onboarding';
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
 * Two tabs: Onboarding (the guided setup) and the AI assistant (the chat).
 * The assistant tab is where the setup questions are woven into conversation
 * when onboarding is not being used - never inside the Onboarding tab itself.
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

  const savedAnswers = getSavedReceptionistAnswers(await listKnowledge(session.userId, tenantId));
  const answeredCount = savedAnswers.filter(Boolean).length;
  const setupComplete = answeredCount === receptionistQuestions.length;

  // Default to onboarding while setup is incomplete; an explicit ?view wins.
  const activeView: 'onboarding' | 'chat' = activeContact
    ? 'chat'
    : view === 'onboarding' || view === 'chat'
      ? view
      : setupComplete
        ? 'chat'
        : 'onboarding';

  const tabs = !activeContact ? (
    <nav aria-label={isDanish ? 'Assistentvisning' : 'Assistant view'} className="flex flex-wrap gap-1.5">
      <Link
        href="/portal/chat?view=onboarding"
        aria-current={activeView === 'onboarding' ? 'page' : undefined}
        className={`pill ${activeView === 'onboarding' ? 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]' : ''}`}
      >
        {isDanish ? 'Onboarding' : 'Onboarding'} · {answeredCount}/{receptionistQuestions.length}
      </Link>
      <Link
        href="/portal/chat?view=chat"
        aria-current={activeView === 'chat' ? 'page' : undefined}
        className={`pill ${activeView === 'chat' ? 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-primary)]' : ''}`}
      >
        {isDanish ? 'AI-assistent' : 'AI assistant'}
      </Link>
    </nav>
  ) : null;

  if (activeView === 'onboarding' && !activeContact) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <PageHeader
          eyebrow={tenant.name}
          title={isDanish ? 'Kom godt i gang' : 'Get set up'}
          description={
            isDanish
              ? 'Svar på lidt ad gangen, så din receptionist kender din forretning. Du kan altid rette det senere, og assistenten hjælper gerne undervejs.'
              : 'Answer a little at a time so your receptionist knows your business. You can always change it later, and the assistant is happy to help along the way.'
          }
        />
        {tabs}
        <OwnerAssistantPreview slug={tenant.slug} language={locale} onboarding savedAnswers={savedAnswers} />
      </div>
    );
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
            ? 'Spørg om alt mellem himmel og jord, opdater priser og regler, eller upload en prisliste (CSV/PDF), billeder eller video.'
            : 'Ask anything, update rates and rules, or upload a price sheet (CSV/PDF), photos, or video.'
        }
      />
      {tabs}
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
