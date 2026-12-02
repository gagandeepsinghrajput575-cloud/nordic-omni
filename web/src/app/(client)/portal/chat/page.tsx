import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/guard';
import { resolvePortalTenant } from '@/lib/auth/portal-context';
import { getTenantFacts } from '@/lib/db/queries';
import { getChatState, listChatMessages } from '@/lib/db/client-chat';
import { ClientDirectChatPanel } from '@/components/portal/ClientDirectChatPanel';
import { PageHeader } from '@/components/ui/feedback';
import { isFeatureEnabled } from '@/lib/features/provisioning';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'AI Assistent' };

/**
 * The client's standalone AI Assistant & Self-Onboarding chat view.
 *
 * Non-agency users are always pinned to their own session tenant via
 * `resolvePortalTenant`, never from the URL.
 */
export default async function PortalChatPage() {
  const session = await requireUser();
  const { tenantId } = await resolvePortalTenant(session);

  const tenant = await getTenantFacts(session.userId, tenantId);
  if (!tenant) redirect('/no-access');
  if (!isFeatureEnabled(tenant, 'chatbot')) redirect('/portal');

  const isDanish = tenant.default_language === 'da-DK';

  const [messages, state] = await Promise.all([
    listChatMessages(session.userId, tenantId, { limit: 200 }).catch(() => []),
    getChatState(session.userId, tenantId).catch(() => ({
      tenantId,
      aiEnabled: true,
      pausedReason: null,
      updatedAt: new Date(0).toISOString(),
    })),
  ]);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader
        eyebrow={tenant.name}
        title={isDanish ? 'Din AI-assistent' : 'Your AI Assistant'}
        description={
          isDanish
            ? 'Fortæl om dine priser, tider og områder, eller upload prisark (CSV/PDF), billeder og video — assistenten gemmer alt automatisk.'
            : 'Share your rates, opening hours, and service areas, or drop price sheets (CSV/PDF), photos, and videos — your assistant saves everything automatically.'
        }
      />
      <ClientDirectChatPanel
        tenantId={tenantId}
        tenantName={tenant.name}
        initialMessages={messages}
        initialState={state}
      />
    </div>
  );
}
