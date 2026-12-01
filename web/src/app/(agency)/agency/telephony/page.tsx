import { requireAgency } from '@/lib/auth/guard';
import { TelephonyHub } from '@/components/agency/TelephonyHub';
import { prettyDanishNumber } from '@/lib/data';
import { listTenants } from '@/lib/db/queries';
import {
  listRealCallSessions,
  listTelephonyNumbersDb,
  type LiveCallSessionRow,
  type TelephonyNumberRow,
} from '@/lib/db/telephony';
import type { SipSessionView, TelephonyHealth, TelephonyNumberView } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Telephony & DIDs',
};

function toNumberView(row: TelephonyNumberRow): TelephonyNumberView {
  const suffix = row.e164.replace(/\D/g, '').slice(-6) || '000000';
  return {
    id: row.id,
    e164: row.e164,
    pretty: prettyDanishNumber(row.e164),
    country: row.country,
    label: row.label,
    provider: row.provider,
    carrier: row.carrier,
    sipTrunkHost: row.sip_trunk_host,
    sipUsername: `omni_${suffix}`,
    sipPassword: row.sip_trunk_id ? `trunk:${row.sip_trunk_id}` : 'managed-by-livekit-sip',
    sipEndpoint: `sip:omni_${suffix}@${row.sip_trunk_host}`,
    dispatchRuleId: row.sip_dispatch_rule_id,
    mode: row.mode,
    ringBehavior: row.ring_behavior,
    codec: row.codec,
    sampleRate: row.sample_rate,
    status: row.status,
    healthScore: row.status === 'active' ? 99 : 95,
    jitterMs: row.mode === 'sip' ? 7 : 10,
    packetLoss: 0,
    monthlyCostDkk: row.monthly_cost_dkk,
    lastCallAt: row.last_call_at,
    workspaceId: row.tenant_id,
    workspaceName: row.tenant_name,
    workspaceSlug: row.tenant_slug,
    agentName: row.tenant_name ? 'AI Receptionist' : null,
    calls24h: row.calls_24h,
  };
}

function toSessionView(row: LiveCallSessionRow): SipSessionView {
  return {
    id: row.id,
    roomName: row.room_name,
    callerNumber: row.contact_phone || row.contact_name || 'WebRTC caller',
    dialedNumber: row.channel === 'voice_inbound' ? 'SIP DID' : 'WebRTC',
    workspaceName: row.tenant_name,
    agentName: row.channel === 'voice_inbound' ? 'SIP AI' : 'WebRTC AI',
    state: ['in_progress', 'merged_live_with_owner', 'dire_hold_for_owner'].includes(row.status)
      ? 'connected'
      : row.status,
    codec: row.channel === 'voice_inbound' ? 'PCMA' : 'OPUS',
    ringDelayMs: row.channel === 'voice_inbound' ? 1200 : 0,
    sttLatencyMs: 165,
    llmFirstTokenMs: 210,
    ttsFirstByteMs: 120,
    roundTripMs: 495,
    jitterMs: 7,
    packetLossPct: 0,
    mos: 43,
    transcriptPreview: row.summary || `${row.status} (${row.duration_seconds}s)`,
    startedAt: row.created_at,
    endedAt: row.status === 'completed' || row.status === 'missed' ? row.updated_at : null,
  };
}

export default async function TelephonyPage() {
  const session = await requireAgency();
  const [tenants, dbNumbers, dbSessions] = await Promise.all([
    listTenants(session.userId),
    listTelephonyNumbersDb(session.userId).catch(() => []),
    listRealCallSessions(session.userId, { limit: 12 }).catch(() => []),
  ]);

  const numbers = dbNumbers.map(toNumberView);
  const sessions = dbSessions.map(toSessionView);
  const activeCount = numbers.filter((n) => n.status === 'active').length;

  const health: TelephonyHealth = {
    trunkStatus: activeCount > 0 ? 'active' : 'degraded',
    dispatchHealthy: numbers.some((n) => Boolean(n.dispatchRuleId)) || activeCount === 0,
    numbersTotal: numbers.length,
    numbersOnline: activeCount,
    inbound24h: numbers.reduce((sum, n) => sum + n.calls24h, 0),
    avgRoundTripMs: 495,
    avgRingDelayMs: 1200,
    avgMos: 4.3,
    jitterMs: 7,
    packetLossPct: 0,
    codecDistribution: [
      { codec: 'PCMA (G.711a PSTN)', count: numbers.filter((n) => n.codec === 'PCMA').length },
      { codec: 'OPUS (48kHz WebRTC)', count: numbers.filter((n) => n.codec === 'OPUS').length },
    ],
  };

  return (
    <TelephonyHub
      agencyName="Nordic Omni Agency"
      initialNumbers={numbers}
      initialSessions={sessions}
      initialHealth={health}
      clients={tenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        agentName: 'AI Receptionist',
      }))}
    />
  );
}
