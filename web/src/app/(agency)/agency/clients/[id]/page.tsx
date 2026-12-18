import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, Eye, History, Phone, ShieldCheck, Sparkles } from 'lucide-react';
import { requireAgency } from '@/lib/auth/guard';
import { getTenantFacts, getTenantOverview, getAgentConfig, listKnowledge, listConfigHistory, listContacts } from '@/lib/db/queries';
import { listWebhooks, listWorkspaceMembers } from '@/lib/db/agency';
import { getLatestBrainBundle } from '@/lib/db/brain';
import type { BrainPayload } from '@/lib/ai/brain';
import { Badge, Card, CardHeader, Stat, StatGroup } from '@/components/ui/core';
import { EmptyState, PageHeader, SectionTitle } from '@/components/ui/feedback';
import { buttonClass } from '@/components/ui/form';
import { SubmitButton } from '@/components/ui/SubmitButton';
import { WorkspaceStudio } from '@/components/agency/WorkspaceStudio';
import { WorkspaceControls } from '@/components/agency/WorkspaceControls';
import { ClientAccessCard } from '@/components/agency/ClientAccessCard';
import { ClientFeaturesCard } from '@/components/agency/ClientFeaturesCard';
import { CallTransferControlPanel } from '@/components/agency/CallTransferControlPanel';
import { TeamManager } from '@/components/agency/TeamManager';
import { WebhookHub } from '@/components/agency/WebhookHub';
import { AgencyHoursEditor, AgencyPricingEditor } from '@/components/agency/WorkspaceFactsEditor';
import { PromptEditor } from './PromptEditor';
import { KnowledgeEditor } from './KnowledgeEditor';
import { AiBrainPanel } from './AiBrainPanel';
import { CalendarBookingPanel } from '@/components/agency/CalendarBookingPanel';
import { generateServerSlots } from '@/lib/calendar/slots-server';
import { AgencyClientChatPanel } from '@/components/agency/AgencyClientChatPanel';
import { getChatState, listChatMessages, listDelegations } from '@/lib/db/client-chat';
import {
  DEFAULT_TRANSFER_CONDITIONS,
  getTenantTelephonyConfig,
  listCallTransfers,
  listRealCallSessions,
  listTelephonyNumbersDb,
} from '@/lib/db/telephony';
import { restoreAgentConfigForm } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Manage workspace' };
const dkk = (value: number) => value.toLocaleString('da-DK', { maximumFractionDigits: 0 });

export default async function AgencyClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireAgency();
  const tenant = await getTenantFacts(session.userId, id);
  if (!tenant) notFound();
  const [overview, config, knowledge, history, contacts, brain, members, endpoints] = await Promise.all([
    getTenantOverview(session.userId, id), getAgentConfig(session.userId, id),
    listKnowledge(session.userId, id), listConfigHistory(session.userId, id), listContacts(session.userId, id, 1),
    getLatestBrainBundle(session.userId, id), listWorkspaceMembers(session.userId, id), listWebhooks(session.userId, id),
  ]);
  const bookings = await generateServerSlots({ userId: session.userId, tenantId: id });
  // Read chat & telephony state tolerantly so a missing optional migration
  // never takes down the whole workspace page.
  const [chatMessages, chatDelegations, chatState, telephonyConfig, availableNumbers, recentCalls, recentTransfers] = await Promise.all([
    listChatMessages(session.userId, id, { limit: 200 }).catch(() => []),
    listDelegations(session.userId, id).catch(() => []),
    getChatState(session.userId, id).catch(() => ({
      tenantId: id,
      aiEnabled: true,
      pausedReason: null,
      updatedAt: new Date(0).toISOString(),
    })),
    getTenantTelephonyConfig(session.userId, id).catch(() => null),
    listTelephonyNumbersDb(session.userId).catch(() => []),
    listRealCallSessions(session.userId, { tenantId: id, limit: 10 }).catch(() => []),
    listCallTransfers(session.userId, id, 15).catch(() => []),
  ]);
  const effectiveTelephony = telephonyConfig ?? {
    tenantId: id,
    status: tenant.status,
    receptionMode: (tenant.reception_mode as 'voice_ai' | 'human_forward' | 'hybrid') || 'voice_ai',
    telephonyMode: tenant.telephony_mode,
    flynumberDid: tenant.flynumber_did,
    ownerPhone: tenant.owner_phone,
    transferEnabled: true,
    transferTargetPhone: tenant.owner_phone,
    transferConditions: DEFAULT_TRANSFER_CONDITIONS,
    recordCalls: true,
  };
  const isDanish = tenant.default_language === 'da-DK';
  const promptHistory = <Card>
    <CardHeader title="Prompt history" hint="Every save creates a reversible snapshot." action={<Badge tone="neutral"><History size={12} />{history.length}</Badge>} />
    {!history.length ? <EmptyState compact icon={<History size={18} />} title="No previous versions yet" description="The first saved prompt change will appear here." /> : <ul className="divide-y divide-[var(--line)]">{history.map((entry) => <li key={entry.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4"><div className="min-w-0 flex-1 basis-64"><p className="text-[12px] tabular-nums text-[var(--muted)]">{new Date(entry.changed_at).toLocaleString('en-GB', { timeZone: 'Europe/Copenhagen' })}</p><p className="mt-1.5 line-clamp-2 text-[12px] leading-5 text-[var(--text-secondary)]">{entry.customer_system_prompt}</p></div><form action={restoreAgentConfigForm}><input type="hidden" name="tenantId" value={tenant.id} /><input type="hidden" name="historyId" value={entry.id} /><SubmitButton variant="secondary" size="sm" pendingLabel="Restoring…">Restore</SubmitButton></form></li>)}</ul>}
  </Card>;

  return <div className="space-y-7">
    <PageHeader eyebrow={tenant.workspace_type === 'client' ? 'Paying client' : 'Demo workspace'} title={tenant.name} description={`/${tenant.slug} · ${isDanish ? 'Danish' : 'English'} reception · Full agency control`} actions={<><a href={`/api/agency/preview-portal?tenantId=${tenant.id}&next=/portal/simulator`} className={buttonClass('secondary', 'sm')}><Eye size={13} />Preview client app</a><Link href={`/showcase/${tenant.slug}`} className="pill pill-accent flex items-center gap-1.5 text-[12px] font-medium"><Sparkles size={13} />Web Voice Showcase</Link><Badge tone={tenant.workspace_type === 'client' ? 'success' : 'warning'}>{tenant.workspace_type === 'client' ? 'Client' : 'Demo'}</Badge><Badge tone={tenant.status === 'active' ? 'success' : 'warning'} dot>{tenant.status}</Badge><Link href="/agency/clients" className={buttonClass('ghost', 'sm')}><ArrowLeft size={13} />All workspaces</Link></>} />
    <StatGroup><Stat label="Callers" value={overview.contacts} hint="In this workspace" /><Stat label="Pipeline" value={dkk(overview.pipeline_dkk)} unit="DKK" hint="Estimated caller value" /><Stat label="Calls" value={overview.calls} hint="Recorded sessions" /><Stat label="Urgent escalations" value={overview.dire} tone={overview.dire > 0 ? 'danger' : 'default'} hint="Open emergency cases" /></StatGroup>
    <WorkspaceStudio panels={{
      overview: <div className="space-y-5"><ClientAccessCard tenantId={tenant.id} tenantName={tenant.name} tenantSlug={tenant.slug} memberEmails={members.map((m) => m.email)} /><WorkspaceControls tenantId={id} status={tenant.status} workspaceType={tenant.workspace_type} receptionMode={tenant.reception_mode} did={tenant.flynumber_did} /><ClientFeaturesCard tenantId={id} initialFeatures={tenant.enabled_features} initialMasterOptOut={tenant.master_opt_out} initialAllowedEmails={tenant.allowed_sender_emails} /><Card><CardHeader title="Business identity" hint="Contact facts are shared with the client portal." /><dl className="grid gap-5 p-5 sm:grid-cols-2 xl:grid-cols-4">{[['Owner', tenant.owner_name], ['Owner phone', tenant.owner_phone], ['Owner email', tenant.owner_email], ['Assigned DID', tenant.flynumber_did ?? 'Browser calls only']].map(([label,value]) => <div key={label} className="min-w-0"><dt className="text-[12px] text-[var(--muted)]">{label}</dt><dd className="mt-1 break-words text-[13px] font-medium">{value || '—'}</dd></div>)}</dl><div className="border-t border-[var(--line)] p-5"><h3 className="mb-2 text-[13px] font-medium">Operational notice</h3><p className="text-[13px] text-[var(--text-secondary)]">{tenant.active_broadcast_message || 'No active notice.'}</p></div></Card><div className="notice notice-info"><Phone size={17} className="shrink-0" /><p className="text-[12px]">Carrier setup remains external: point the DID at your LiveKit SIP trunk and click Sync DID in the Call &amp; transfer tab. Saving controls here updates PostgreSQL routing immediately.</p></div></div>,
      telephony: <CallTransferControlPanel tenantId={id} tenantName={tenant.name} config={effectiveTelephony} availableNumbers={availableNumbers} recentCalls={recentCalls} recentTransfers={recentTransfers} />,
      team: <TeamManager tenantId={id} members={members} />,
      hours: <AgencyHoursEditor tenantId={id} hours={tenant.business_hours ?? {}} />,
      calendar: (
        <div className="space-y-4">
          <SectionTitle action={<Badge tone="accent"><ShieldCheck size={12} />RLS scoped</Badge>}>
            Universal kalenderbooking
          </SectionTitle>
          <CalendarBookingPanel
            tenantId={id}
            tenantName={tenant.name}
            agentName={tenant.owner_name}
            timezone={bookings.timezone}
            initialSlots={bookings.slots}
            contactName={contacts[0]?.full_name ?? null}
            contactPhone={contacts[0]?.phone_number ?? null}
            availabilityError={
              bookings.degraded
                ? 'Kalenderen kunne ikke læses, så der vises ingen tider. Prøv igen om et øjeblik — book ikke i blinde.'
                : null
            }
          />
          <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            Tider vurderes altid i Europe/Copenhagen, mandag–fredag 07:00–16:00, og danske helligdage
            udelukkes. Et aktivt hold låser tiden i 10 minutter, mens samtalen kører.
          </p>
        </div>
      ),
      chat: (
        <div className="space-y-4">
          <SectionTitle action={<Badge tone="accent"><ShieldCheck size={12} />RLS scoped</Badge>}>
            Direkte kundechat
          </SectionTitle>
          <AgencyClientChatPanel
            tenantId={id}
            tenantName={tenant.name}
            contactId={contacts[0]?.id ?? null}
            contactName={contacts[0]?.full_name ?? null}
            initialMessages={chatMessages}
            initialDelegations={chatDelegations}
            initialState={chatState}
          />
          <p className="text-[11.5px] leading-relaxed text-[var(--text-muted)]">
            Co-piloten svarer kun ud fra jeres egne data. Pris- og indstillingsændringer
            stilles til godkendelse, og spørgsmål uden datagrundlag sendes videre til jer
            i stedet for at blive gættet.
          </p>
        </div>
      ),
      pricing: <AgencyPricingEditor tenantId={id} rows={(tenant.pricing_catalog ?? []).map((row) => ({ ...row, price_dkk: row.price_dkk ?? 0, unit: row.unit ?? 'fixed' }))} />,
      knowledge: <div className="space-y-6"><AiBrainPanel tenantId={id} bundle={brain ? { ...brain, payload: brain.payload as BrainPayload } : null} /><KnowledgeEditor tenantId={id} items={knowledge.map((item) => ({ id: item.id, title: item.title, content: item.content, category: String(item.category), priority: item.priority }))} /></div>,
      prompt: <div className="space-y-6"><section><SectionTitle action={<Badge tone="accent"><ShieldCheck size={12} />Agency only</Badge>}>Receptionist instructions</SectionTitle><Card className="p-5">{config ? <PromptEditor tenantId={id} tenantSlug={tenant.slug} tenantName={tenant.name} defaultLanguage={tenant.default_language} contactId={contacts[0]?.id} contactName={contacts[0]?.full_name ?? 'Caller'} initial={{ customer_system_prompt: config.customer_system_prompt, copilot_system_prompt: config.copilot_system_prompt, greeting_script: config.greeting_script, voice_id: config.voice_id }} /> : <EmptyState compact title="No agent configuration" description="This workspace has no agent configuration on file." />}</Card></section>{promptHistory}</div>,
      webhooks: <WebhookHub tenantId={id} endpoints={endpoints} />,
    }} />
  </div>;
}
