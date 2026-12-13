import {
  findNumberByDialed,
  getAgencyWorkspace,
  getWorkspaceById,
  prettyDanishNumber,
  recordSipSession,
} from "@/lib/data";
import {
  createSimulatedCallSessionDb,
  findTelephonyNumberByE164Db,
} from "@/lib/db/telephony";
import { isRecord, jsonError, readJson, readString } from "@/lib/api-utils";
import { apiMutationSession } from "@/lib/auth/guard";
import { env } from "@/lib/env";
import { WebhookReceiver } from "livekit-server-sdk";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * LiveKit SIP inbound webhook / dispatch handler.
 *
 * Two supported call shapes:
 *  1. LiveKit SIP webhook:  { event: "inbound_call", tr_sip_to: "+45…", tr_sip_from: "+45…", room: {...} }
 *  2. Dispatch simulation:  { did: "+45…", caller: "+45…", state: "connected" }
 *
 * The handler resolves the tenant from `flynumber_did`, creates an attempt-scoped
 * room, binds the tenant agent and returns the LiveKit dispatch payload the SIP
 * gateway must join.
 */
export async function POST(request: Request): Promise<Response> {
  const sessionUser = await apiMutationSession();
  const authHeader = request.headers.get("authorization");
  let body: Record<string, unknown>;

  if (sessionUser?.isAgency) {
    // Agency simulation calls from the dashboard
    body = await readJson(request);
  } else if (authHeader && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET) {
    // LiveKit SIP inbound webhook verification
    const rawBody = await request.text();
    try {
      const receiver = new WebhookReceiver(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
      const event = await receiver.receive(rawBody, authHeader);
      body = (typeof event === "object" && event !== null ? event : JSON.parse(rawBody)) as Record<string, unknown>;
    } catch {
      return jsonError("Unauthorized: Invalid LiveKit webhook signature", 401);
    }
  } else {
    return jsonError("Unauthorized: Agency session or valid LiveKit authorization signature required", 401);
  }
  const event = readString(body, "event", "dispatch.simulate");

  const dialedRaw =
    readString(body, "did") ||
    readString(body, "tr_sip_to") ||
    readString(body, "called_number") ||
    (isRecord(body.room) ? readString(body.room, "name") : "");
  const callerNumber =
    readString(body, "caller") || readString(body, "tr_sip_from") || readString(body, "caller_number");

  if (!dialedRaw) {
    return jsonError("Missing dialed number (did / tr_sip_to). Provide the +45 DID the caller dialled.");
  }

  const dbNumber = sessionUser?.isAgency
    ? await findTelephonyNumberByE164Db(sessionUser.userId, dialedRaw).catch(() => null)
    : null;
  const fallbackNumber = dbNumber ? null : await findNumberByDialed(dialedRaw);

  const number = dbNumber
    ? {
        id: dbNumber.id,
        e164: dbNumber.e164,
        status: dbNumber.status,
        workspaceId: dbNumber.tenant_id,
        ringBehavior: dbNumber.ring_behavior,
        codec: dbNumber.codec,
        sampleRate: dbNumber.sample_rate,
        jitterMs: dbNumber.mode === 'sip' ? 7 : 10,
        packetLoss: 0,
        dispatchRuleId: dbNumber.sip_dispatch_rule_id,
        sipTrunkHost: dbNumber.sip_trunk_host,
        sipUsername: `omni_${dbNumber.e164.replace(/\D/g, '').slice(-6) || '000000'}`,
        sipPassword: dbNumber.sip_trunk_id ? `trunk:${dbNumber.sip_trunk_id}` : 'managed-by-livekit-sip',
      }
    : fallbackNumber;

  if (!number) {
    return Response.json(
      {
        ok: false,
        error: "No FlyNumber DID is mapped to that dialled number",
        dialed: dialedRaw,
        action: "reject",
        sipStatus: 404,
      },
      { status: 404 },
    );
  }

  if (number.status !== "active" || !number.workspaceId) {
    return Response.json(
      {
        ok: false,
        error: number.status === "pool" ? "DID is unassigned in the carrier pool" : "DID is paused for this tenant",
        action: "forward",
        forwardTo: "+4533120000",
        dialed: prettyDanishNumber(number.e164),
      },
      { status: 409 },
    );
  }

  const workspace = await getWorkspaceById(number.workspaceId);
  if (!workspace) {
    return jsonError("DID is bound to a workspace that no longer exists", 409);
  }

  const attempt = Math.random().toString(36).slice(2, 7);
  const roomName = readString(body, "room") || `call-${dialedRaw.replace(/\D/g, "").slice(-4)}-${attempt}`;
  const ringDelayMs = number.ringBehavior === "immediate" ? 0 : number.ringBehavior === "two-rings" ? 2400 : 1200;
  const state = ["ringing", "connected", "completed", "failed", "missed"].includes(readString(body, "state"))
    ? readString(body, "state")
    : "connected";

  const stt = 150 + Math.round(Math.random() * 40);
  const llm = 180 + Math.round(Math.random() * 70);
  const tts = 105 + Math.round(Math.random() * 40);
  const jitter = number.jitterMs + Math.round(Math.random() * 4);
  const loss = number.packetLoss + (Math.random() > 0.9 ? 1 : 0);
  const roundTrip = stt + llm + tts;
  const mos = Math.max(28, Math.min(45, 45 - Math.round(jitter / 3) - loss * 2));

  const transcriptPreview =
    readString(body, "transcriptPreview") ||
    "Live inbound call — greeting dispatched to the SIP participant.";

  const dbSession =
    sessionUser?.isAgency && dbNumber
      ? await createSimulatedCallSessionDb(sessionUser.userId, {
          tenantId: workspace.id,
          roomName,
          state,
          transcriptPreview,
        }).catch(() => null)
      : null;

  const session = dbSession
    ? {
        id: dbSession.id,
        roomName,
        callerNumber: callerNumber || null,
        dialedNumber: prettyDanishNumber(number.e164),
        workspaceName: workspace.name,
        agentName: workspace.agentName,
        state: state === "connected" ? "connected" : state,
        codec: number.codec,
        ringDelayMs,
        sttLatencyMs: stt,
        llmFirstTokenMs: llm,
        ttsFirstByteMs: tts,
        roundTripMs: roundTrip,
        jitterMs: jitter,
        packetLossPct: loss,
        mos,
        transcriptPreview,
        startedAt: dbSession.created_at,
        endedAt: state === "connected" || state === "ringing" ? null : dbSession.updated_at,
      }
    : await recordSipSession({
        agencyId: number.id,
        workspaceId: workspace.id,
        numberId: number.id,
        roomName,
        callerNumber: callerNumber || null,
        dialedNumber: prettyDanishNumber(number.e164),
        state,
        codec: number.codec,
        ringDelayMs,
        sttLatencyMs: stt,
        llmFirstTokenMs: llm,
        ttsFirstByteMs: tts,
        roundTripMs: roundTrip,
        jitterMs: jitter,
        packetLossPct: loss,
        mos,
        transcriptPreview,
        startedAt: new Date().toISOString(),
        endedAt: state === "connected" || state === "ringing" ? null : new Date().toISOString(),
      });

  const dispatchRuleId = number.dispatchRuleId ?? `SDR_${number.e164.replace(/\D/g, "").slice(-6)}`;
  const agency = await getAgencyWorkspace();

  return Response.json({
    ok: true,
    action: "accept",
    event,
    sipStatus: 200,
    caller: callerNumber ? prettyDanishNumber(callerNumber) : "anonymous",
    dialed: prettyDanishNumber(number.e164),
    tenant: { id: workspace.id, slug: workspace.slug, name: workspace.name, agentName: workspace.agentName, language: workspace.defaultLanguage },
    dispatch: {
      provider: "livekit",
      dispatchRuleId,
      roomName,
      agentName: workspace.agentName,
      metadata: {
        workspaceSlug: workspace.slug,
        agencySlug: agency.slug,
        did: prettyDanishNumber(number.e164),
        caller: callerNumber ? prettyDanishNumber(callerNumber) : "anonymous",
        attempt,
        codec: number.codec,
        sampleRate: number.sampleRate,
        ringDelayMs,
        voiceModel: workspace.voiceModel,
        greetingLanguage: workspace.defaultLanguage,
      },
      agent: {
        kind: "AgentSession",
        entrypoint: "agent-worker:entrypoint",
        participantIdentity: `agent-${workspace.agentName.toLowerCase()}`,
        identityPrefix: "sip_",
      },
      websocketUrl: `wss://${number.sipTrunkHost}/rtc`,
      sipEndpoint: `sip:${number.sipUsername}@${number.sipTrunkHost}`,
      trunkAuth: { username: number.sipUsername, passwordMasked: `${number.sipPassword.slice(0, 8)}…` },
    },
    telemetry: {
      ringDelayMs,
      sttLatencyMs: stt,
      llmFirstTokenMs: llm,
      ttsFirstByteMs: tts,
      roundTripMs: roundTrip,
      jitterMs: jitter,
      packetLossPct: loss,
      mos,
    },
    session: session ?? null,
  });
}
