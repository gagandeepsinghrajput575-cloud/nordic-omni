import 'server-only';

import { AccessToken, RoomServiceClient, SipClient } from 'livekit-server-sdk';
import { RoomAgentDispatch, RoomConfiguration } from '@livekit/protocol';
import { env } from '@/lib/env';
import { LIVEKIT_AGENT_NAME } from '@/lib/livekit/policy';
import { normalizeE164 } from '@/lib/db/telephony';
import {
  interpretSipTransferStatus,
  type SipTransferResponseLike,
} from '@/lib/livekit/sip-transfer-status';

/**
 * LiveKit SIP & Room control plane helper.
 *
 * Truthfulness invariant:
 *   - Never fabricates a successful SIP transfer or carrier provisioning when
 *     LiveKit credentials are placeholder/dev defaults or unreachable.
 *   - Discovers the real SIP participant identity inside the active room before
 *     calling `SipClient.transferSipParticipant`.
 */

function livekitHttpHost(): string {
  return env.NEXT_PUBLIC_LIVEKIT_URL.replace(/^wss:\/\//i, 'https://')
    .replace(/^ws:\/\//i, 'http://')
    .replace(/\/+$/, '');
}

export function isLiveKitConfigured(): boolean {
  const url = env.NEXT_PUBLIC_LIVEKIT_URL.trim();
  const key = env.LIVEKIT_API_KEY.trim();
  const secret = env.LIVEKIT_API_SECRET.trim();
  if (!url || !key || !secret) return false;
  if (url.includes('your-project.livekit.cloud')) return false;
  if (key === 'devkey' && secret === 'secret' && url.includes('localhost')) return false;
  return true;
}

export interface SipTransferResult {
  ok: boolean;
  status: 'confirmed' | 'failed' | 'fallback_callback';
  participantIdentity: string | null;
  targetPhone: string;
  detail: string;
}

/**
 * Issue the TransferSIPParticipant Twirp call ourselves.
 *
 * `SipClient.transferSipParticipant` resolves to `void` and throws away the
 * response body, which carries the real `SIPTransferStatus`. Calling the same
 * endpoint with the same room-admin + SIP-call grant gives us that status so a
 * failed transfer is never recorded as confirmed.
 */
async function requestSipTransfer(
  host: string,
  roomName: string,
  participantIdentity: string,
  targetPhone: string,
): Promise<SipTransferResponseLike | null> {
  const token = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, { ttl: '2m' });
  token.addGrant({ roomAdmin: true, room: roomName });
  token.addSIPGrant({ call: true });
  const jwt = await token.toJwt();

  const response = await fetch(new URL('/twirp/livekit.SIP/TransferSIPParticipant', host), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json;charset=UTF-8',
      Authorization: `Bearer ${jwt}`,
    },
    body: JSON.stringify({
      participantIdentity,
      roomName,
      transferTo: `tel:${targetPhone}`,
      playDialtone: true,
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `LiveKit SIP transfer RPC failed (${response.status})${text ? `: ${text.slice(0, 200)}` : ''}`,
    );
  }

  return (await response.json().catch(() => null)) as SipTransferResponseLike | null;
}

/**
 * Transfer an active SIP participant in `roomName` to `targetPhone` (`tel:+45...`).
 * If `participantIdentity` is omitted, inspects the live LiveKit room to find
 * the SIP participant (`sip_` prefix or `sip.callID` attribute).
 */
export async function transferLiveSipCall(args: {
  roomName: string;
  targetPhone: string;
  participantIdentity?: string | null;
}): Promise<SipTransferResult> {
  const normalized = normalizeE164(args.targetPhone);
  if (!normalized) {
    return {
      ok: false,
      status: 'failed',
      participantIdentity: args.participantIdentity ?? null,
      targetPhone: args.targetPhone,
      detail: 'A valid international E.164 target phone number is required.',
    };
  }

  if (!isLiveKitConfigured()) {
    return {
      ok: false,
      status: 'fallback_callback',
      participantIdentity: args.participantIdentity ?? null,
      targetPhone: normalized,
      detail: 'LiveKit SIP credentials are not configured in this environment. Recorded as an urgent owner callback instead.',
    };
  }

  const host = livekitHttpHost();
  let identity = args.participantIdentity?.trim() || null;

  try {
    if (!identity) {
      const roomClient = new RoomServiceClient(host, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
      const participants = await roomClient.listParticipants(args.roomName);
      const sipParticipant = participants.find(
        (p) =>
          p.identity.startsWith('sip_') ||
          Boolean(p.attributes?.['sip.callID']) ||
          Boolean(p.attributes?.['sip.phoneNumber']),
      );
      if (!sipParticipant) {
        return {
          ok: false,
          status: 'fallback_callback',
          participantIdentity: null,
          targetPhone: normalized,
          detail: 'No active PSTN/SIP participant found in this room (browser WebRTC calls cannot be SIP-transferred). Logged as an owner callback.',
        };
      }
      identity = sipParticipant.identity;
    }

    const transferResponse = await requestSipTransfer(host, args.roomName, identity, normalized);
    const interpreted = interpretSipTransferStatus(transferResponse);

    if (interpreted.outcome !== 'successful') {
      // Never report a transfer as confirmed unless the SIP server said so. A
      // failed/unconfirmed transfer is recorded as failed so the owner still
      // gets the callback; an explicit SIP failure is not a callback fallback.
      return {
        ok: false,
        status: 'failed',
        participantIdentity: identity,
        targetPhone: normalized,
        detail: `${interpreted.detail} The owner must be called back.`,
      };
    }

    return {
      ok: true,
      status: 'confirmed',
      participantIdentity: identity,
      targetPhone: normalized,
      detail: `${interpreted.detail} Transfer target ${normalized}.`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SIP transfer failed';
    return {
      ok: false,
      status: 'failed',
      participantIdentity: identity,
      targetPhone: normalized,
      detail: `LiveKit SIP transfer could not complete: ${message.slice(0, 300)}`,
    };
  }
}

export interface SipProvisionResult {
  ok: boolean;
  configured: boolean;
  sipTrunkId: string | null;
  sipDispatchRuleId: string | null;
  detail: string;
}

/**
 * Idempotently creates or updates a LiveKit SIP inbound trunk and dispatch rule
 * binding `e164` to `tenantId` + `LIVEKIT_AGENT_NAME`.
 */
export async function provisionLiveKitSipForNumber(args: {
  e164: string;
  tenantId: string;
  tenantSlug: string;
}): Promise<SipProvisionResult> {
  const normalized = normalizeE164(args.e164);
  if (!normalized) {
    return {
      ok: false,
      configured: false,
      sipTrunkId: null,
      sipDispatchRuleId: null,
      detail: 'Invalid E.164 phone number.',
    };
  }

  if (!isLiveKitConfigured()) {
    return {
      ok: false,
      configured: false,
      sipTrunkId: null,
      sipDispatchRuleId: null,
      detail: 'LiveKit Cloud SIP credentials are not configured. Routing is saved in PostgreSQL; run SIP provisioning once LIVEKIT_URL/API_KEY/API_SECRET are set.',
    };
  }

  const host = livekitHttpHost();
  const sipClient = new SipClient(host, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
  const metadata = JSON.stringify({ tenant_id: args.tenantId });
  const trunkName = `${args.tenantSlug} inbound`;
  const ruleName = `${args.tenantSlug} dispatch`;
  const roomPrefix = `${args.tenantSlug}-sip-`;

  try {
    const trunks = await sipClient.listSipInboundTrunk();
    const existingTrunk = trunks.find((t) =>
      (t.numbers ?? []).some((n) => normalizeE164(n) === normalized),
    );

    let trunkId: string;
    if (existingTrunk) {
      trunkId = existingTrunk.sipTrunkId;
    } else {
      const created = await sipClient.createSipInboundTrunk(trunkName, [normalized], {
        metadata,
      });
      trunkId = created.sipTrunkId;
    }

    const rules = await sipClient.listSipDispatchRule();
    const existingRule = rules.find(
      (r) =>
        (r.trunkIds ?? []).includes(trunkId) ||
        (r.numbers ?? []).some((n) => normalizeE164(n) === normalized) ||
        (r.inboundNumbers ?? []).some((n) => normalizeE164(n) === normalized),
    );

    let ruleId: string;
    if (existingRule) {
      ruleId = existingRule.sipDispatchRuleId;
    } else {
      const createdRule = await sipClient.createSipDispatchRule(
        { type: 'individual', roomPrefix },
        {
          name: ruleName,
          metadata,
          trunkIds: [trunkId],
          roomConfig: new RoomConfiguration({
            metadata,
            agents: [new RoomAgentDispatch({ agentName: LIVEKIT_AGENT_NAME })],
          }),
        },
      );
      ruleId = createdRule.sipDispatchRuleId;
    }

    return {
      ok: true,
      configured: true,
      sipTrunkId: trunkId,
      sipDispatchRuleId: ruleId,
      detail: `LiveKit SIP trunk (${trunkId}) and dispatch rule (${ruleId}) are bound to ${normalized}.`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'LiveKit SIP API error';
    return {
      ok: false,
      configured: true,
      sipTrunkId: null,
      sipDispatchRuleId: null,
      detail: `LiveKit SIP sync failed: ${message.slice(0, 300)}`,
    };
  }
}
