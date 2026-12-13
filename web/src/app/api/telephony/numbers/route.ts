import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getAgencyWorkspace,
  getTelephonyHealth,
  prettyDanishNumber,
} from '@/lib/data';
import { jsonError, readJson, readString } from '@/lib/api-utils';
import { apiRequireAgency, apiRequireAgencyMutation } from '@/lib/auth/guard';
import { listTenants } from '@/lib/db/queries';
import {
  createTelephonyNumberDb,
  listTelephonyNumbersDb,
  normalizeE164,
  updateTelephonyNumberDb,
  type TelephonyNumberRow,
} from '@/lib/db/telephony';
import type { RingBehavior, SipCodec, TelephonyMode, TelephonyNumberView } from '@/lib/types';

export const dynamic = 'force-dynamic';

const MODES: TelephonyMode[] = ['webrtc', 'sip'];
const RINGS: RingBehavior[] = ['immediate', 'one-ring', 'two-rings'];
const CODECS: SipCodec[] = ['PCMA', 'PCMU', 'OPUS', 'AMR-WB'];
const RING_DELAY: Record<RingBehavior, number> = { immediate: 0, 'one-ring': 1200, 'two-rings': 2400 };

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

export async function GET(): Promise<Response> {
  const session = await apiRequireAgency();
  if (!session) return jsonError('Unauthorized: Agency staff required', 401);

  const [tenants, dbRows, agency] = await Promise.all([
    listTenants(session.userId),
    listTelephonyNumbersDb(session.userId).catch(() => null),
    getAgencyWorkspace().catch(() => null),
  ]);

  const numbers = dbRows ? dbRows.map(toNumberView) : [];
  const activeCount = numbers.filter((n) => n.status === 'active').length;
  const fallbackHealth = agency ? await getTelephonyHealth(agency.id).catch(() => null) : null;

  const health = {
    trunkStatus: activeCount > 0 ? 'active' : 'degraded',
    dispatchHealthy: numbers.some((n) => Boolean(n.dispatchRuleId)) || activeCount === 0,
    numbersTotal: numbers.length,
    numbersOnline: activeCount,
    inbound24h: numbers.reduce((sum, n) => sum + n.calls24h, 0),
    avgRoundTripMs: fallbackHealth?.avgRoundTripMs ?? 480,
    avgRingDelayMs: fallbackHealth?.avgRingDelayMs ?? 1200,
    avgMos: fallbackHealth?.avgMos ?? 4.3,
    jitterMs: fallbackHealth?.jitterMs ?? 7,
    packetLossPct: 0,
    codecDistribution: [
      { codec: 'PCMA (G.711a PSTN)', count: numbers.filter((n) => n.codec === 'PCMA').length },
      { codec: 'OPUS (48kHz WebRTC)', count: numbers.filter((n) => n.codec === 'OPUS').length },
    ],
  };

  return NextResponse.json({
    numbers,
    health,
    persisted: dbRows !== null,
    clients: tenants.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      agentName: 'AI Receptionist',
    })),
    ringDelayMap: RING_DELAY,
  });
}

export async function PUT(request: Request): Promise<Response> {
  const session = await apiRequireAgencyMutation();
  if (!session) return jsonError('Unauthorized: Authenticated agency staff required', 401);

  const body = await readJson(request);
  const id = readString(body, 'id').trim();
  if (!id || !z.string().uuid().safeParse(id).success) {
    return jsonError('A valid UUID number id is required', 400);
  }

  const patch: Parameters<typeof updateTelephonyNumberDb>[2] = {};

  const mode = readString(body, 'mode');
  if (MODES.includes(mode as TelephonyMode)) patch.mode = mode as TelephonyMode;

  const ringBehavior = readString(body, 'ringBehavior');
  if (RINGS.includes(ringBehavior as RingBehavior)) patch.ringBehavior = ringBehavior as RingBehavior;

  const codec = readString(body, 'codec');
  if (CODECS.includes(codec as SipCodec)) patch.codec = codec as SipCodec;

  const label = readString(body, 'label').trim();
  if (label) patch.label = label.slice(0, 120);

  const status = readString(body, 'status');
  if (['active', 'paused', 'pool'].includes(status)) {
    patch.status = status as 'active' | 'paused' | 'pool';
  }

  const workspaceId = readString(body, 'workspaceId').trim();
  if (workspaceId === 'unassigned') {
    patch.tenantId = null;
    patch.status = 'pool';
  } else if (workspaceId) {
    const tenants = await listTenants(session.userId);
    if (!tenants.some((t) => t.id === workspaceId)) {
      return jsonError('Assign the number to one of your client workspaces', 422);
    }
    patch.tenantId = workspaceId;
    patch.status = 'active';
  }

  if (Object.keys(patch).length === 0) {
    return jsonError('No editable telephony fields were supplied');
  }

  try {
    const updated = await updateTelephonyNumberDb(session.userId, id, patch);
    if (!updated) return jsonError('Telephony number not found', 404);

    const all = await listTelephonyNumbersDb(session.userId);
    return NextResponse.json({
      ok: true,
      numbers: all.map(toNumberView),
      updated: toNumberView(updated),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not update telephony number';
    return jsonError(message, 422);
  }
}

export async function POST(request: Request): Promise<Response> {
  const session = await apiRequireAgencyMutation();
  if (!session) return jsonError('Unauthorized: Authenticated agency staff required', 401);

  const body = await readJson(request);
  const rawE164 = readString(body, 'e164').trim();
  const normalized = normalizeE164(rawE164);
  if (!normalized) {
    return jsonError('Provide a valid international E.164 phone number (e.g. +4532123456).', 400);
  }

  const tenantId = readString(body, 'workspaceId').trim() || readString(body, 'tenantId').trim() || null;
  if (tenantId) {
    const tenants = await listTenants(session.userId);
    if (!tenants.some((t) => t.id === tenantId)) {
      return jsonError('Selected workspace was not found', 404);
    }
  }

  const label = readString(body, 'label').trim() || `Danish DID ${prettyDanishNumber(normalized)}`;
  const modeRaw = readString(body, 'mode', 'sip');
  const mode: TelephonyMode = MODES.includes(modeRaw as TelephonyMode) ? (modeRaw as TelephonyMode) : 'sip';
  const ringRaw = readString(body, 'ringBehavior', 'one-ring');
  const ringBehavior: RingBehavior = RINGS.includes(ringRaw as RingBehavior) ? (ringRaw as RingBehavior) : 'one-ring';
  const provider = readString(body, 'provider', 'FlyNumber').trim() || 'FlyNumber';
  const carrier = readString(body, 'carrier', 'TDC Business').trim() || 'TDC Business';

  try {
    const created = await createTelephonyNumberDb(session.userId, {
      e164: normalized,
      label,
      provider,
      carrier,
      tenantId,
      mode,
      ringBehavior,
    });
    const all = await listTelephonyNumbersDb(session.userId);
    return NextResponse.json(
      {
        ok: true,
        id: created.id,
        number: toNumberView(created),
        numbers: all.map(toNumberView),
      },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not add telephony number';
    return jsonError(message, 409);
  }
}
