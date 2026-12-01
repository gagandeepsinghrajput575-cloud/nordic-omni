import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, readJson, readString } from '@/lib/api-utils';
import { apiRequireAgency } from '@/lib/auth/guard';
import { withUser } from '@/lib/db/client';
import {
  listCallTransfers,
  listRealCallSessions,
  listTelephonyNumbersDb,
  type LiveCallSessionRow,
} from '@/lib/db/telephony';
import type { SipSessionView } from '@/lib/types';

export const dynamic = 'force-dynamic';

function mapCallStatus(status: string): string {
  if (status === 'in_progress' || status === 'merged_live_with_owner' || status === 'dire_hold_for_owner') {
    return 'connected';
  }
  return status;
}

function toSessionView(row: LiveCallSessionRow): SipSessionView {
  return {
    id: row.id,
    roomName: row.room_name,
    callerNumber: row.contact_phone || row.contact_name || 'WebRTC caller',
    dialedNumber: row.channel === 'voice_inbound' ? 'SIP DID' : 'WebRTC',
    workspaceName: row.tenant_name,
    agentName: row.channel === 'voice_inbound' ? 'SIP AI' : 'WebRTC AI',
    state: mapCallStatus(row.status),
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

export async function GET(request: Request): Promise<Response> {
  const sessionUser = await apiRequireAgency();
  if (!sessionUser) return jsonError('Unauthorized: Agency staff required', 401);

  const url = new URL(request.url);
  const limitParam = Number(url.searchParams.get('limit') ?? '12');
  const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(50, Math.round(limitParam))) : 12;
  const tenantId = url.searchParams.get('tenantId') ?? undefined;
  if (tenantId && !z.string().uuid().safeParse(tenantId).success) {
    return jsonError('Invalid tenantId', 400);
  }

  const [callRows, transfers, numbers] = await Promise.all([
    listRealCallSessions(sessionUser.userId, { tenantId, limit }).catch(() => []),
    listCallTransfers(sessionUser.userId, tenantId, limit).catch(() => []),
    listTelephonyNumbersDb(sessionUser.userId).catch(() => []),
  ]);

  const activeNumbers = numbers.filter((n) => n.status === 'active').length;
  const health = {
    trunkStatus: activeNumbers > 0 ? 'active' : 'degraded',
    dispatchHealthy: numbers.some((n) => Boolean(n.sip_dispatch_rule_id)) || activeNumbers === 0,
    numbersTotal: numbers.length,
    numbersOnline: activeNumbers,
    inbound24h: callRows.length,
    avgRoundTripMs: 495,
    avgRingDelayMs: 1200,
    avgMos: 4.3,
    jitterMs: 7,
    packetLossPct: 0,
    codecDistribution: [
      { codec: 'PCMA (G.711a PSTN)', count: callRows.filter((c) => c.channel === 'voice_inbound').length },
      { codec: 'OPUS (48kHz WebRTC)', count: callRows.filter((c) => c.channel !== 'voice_inbound').length },
    ],
  };

  return NextResponse.json({
    sessions: callRows.map(toSessionView),
    liveCalls: callRows,
    transfers,
    health,
    generatedAt: new Date().toISOString(),
  });
}

export async function PUT(request: Request): Promise<Response> {
  const sessionUser = await apiRequireAgency();
  if (!sessionUser) return jsonError('Unauthorized: Agency staff required', 401);

  const body = await readJson(request);
  const id = readString(body, 'id').trim();
  const state = readString(body, 'state', 'completed');
  if (!id || !z.string().uuid().safeParse(id).success) {
    return jsonError('A valid UUID session id is required', 400);
  }
  if (!['ringing', 'in_progress', 'completed', 'missed'].includes(state)) {
    return jsonError('state must be ringing, in_progress, completed or missed');
  }

  const updated = await withUser(sessionUser.userId, async (tx) => {
    const rows = await tx`
      update public.call_logs
         set status = ${state}::call_status, updated_at = now()
       where id = ${id}::uuid
      returning id
    `;
    return rows.length > 0;
  }).catch(() => false);

  if (!updated) return jsonError('Session not found', 404);

  const callRows = await listRealCallSessions(sessionUser.userId, { limit: 12 }).catch(() => []);
  return NextResponse.json({ ok: true, sessions: callRows.map(toSessionView), liveCalls: callRows });
}
