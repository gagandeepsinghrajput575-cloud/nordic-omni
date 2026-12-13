import { randomUUID } from 'node:crypto';
import { RoomAgentDispatch, RoomConfiguration } from '@livekit/protocol';
import { AccessToken } from 'livekit-server-sdk';
import { z } from 'zod';
import { jsonError } from '@/lib/api-utils';
import { getShowcaseBySlug } from '@/lib/data';
import { getProspectWebsiteFacts } from '@/lib/showcase/public-website-facts';
import { getProspectSessionByTokenRecord, updateProspectSessionStateRecord } from '@/lib/db/trusted-records';
import { env } from '@/lib/env';
import { FixedWindowRateLimiter, LIVEKIT_AGENT_NAME } from '@/lib/livekit/policy';
import { startTesterLead } from '@/lib/showcase/tester-leads';
import { describeProspectSetup, prospectSetupQuestions } from '@/lib/showcase/prospect-setup';

const callers = new FixedWindowRateLimiter(4, 10 * 60_000);
const workspaces = new FixedWindowRateLimiter(20, 10 * 60_000);
const textCallers = new FixedWindowRateLimiter(12, 10 * 60_000);
const textWorkspaces = new FixedWindowRateLimiter(60, 10 * 60_000);
const inputSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  language: z.enum(['da', 'en']),
  mode: z.enum(['quick_audio_check', 'custom_setup']).default('custom_setup'),
  transport: z.enum(['voice', 'text']).default('voice'),
  answers: z.array(z.string().trim().min(1).max(400)).max(prospectSetupQuestions.length).default([]),
});

function readProspectToken(request: Request): string {
  const header = request.headers.get('x-prospect-token')?.trim() ?? '';
  if (header) return header;
  const auth = request.headers.get('authorization')?.trim() ?? '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return '';
}

export async function POST(request: Request) {
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return jsonError('Invalid test setup.', 400);

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  const { slug, language, mode, answers, transport } = input.data;
  const textOnly = transport === 'text';
  if (!(textOnly ? textCallers : callers).allow(ip)) return jsonError('Too many receptionist tests. Try again later.', 429);
  if (mode === 'custom_setup' && answers.length !== prospectSetupQuestions.length) {
    return jsonError('Complete setup answers before running a custom test.', 400);
  }
  const record = await getShowcaseBySlug(slug);
  if (!record?.showcase.enabled || record.workspace.kind !== 'demo') {
    return jsonError('Demo not found.', 404);
  }
  if (!(textOnly ? textWorkspaces : workspaces).allow(record.workspace.id)) return jsonError('Too many receptionist tests. Try again later.', 429);

  let testerLeadId: string | null = null;
  let prospectSessionId: string | null = null;
  const rawToken = readProspectToken(request);
  if (rawToken) {
    const lookup = await getProspectSessionByTokenRecord(rawToken, record.workspace.slug).catch(() => ({
      status: 'not_found' as const,
    }));
    if (lookup.status === 'expired') return jsonError('This demo link has expired.', 410);
    if (lookup.status === 'not_found') return jsonError('Invalid demo session.', 403);
    prospectSessionId = lookup.session.id;
    try {
      const lead = await startTesterLead(prospectSessionId, { mode, answers });
      if (!lead) return jsonError('This demo has reached its Tester Lead limit.', 409);
      testerLeadId = String(lead.id);
    } catch (error) {
      // Keep older local previews usable until the additive migration is installed.
      if (!(error && typeof error === 'object' && 'code' in error && error.code === '42P01')) {
        return jsonError('Could not start Tester Lead.', 503);
      }
    }
    if (transport === 'voice' && mode === 'quick_audio_check') {
      await updateProspectSessionStateRecord(lookup.session.id, record.workspace.id, {
        lastAction: 'quick_audio_check_started',
      }).catch(() => undefined);
    }
  }

  const websiteFacts = mode === 'quick_audio_check'
    ? await getProspectWebsiteFacts(record.workspace.id).catch(() => [])
    : [];

  const id = randomUUID();
  const roomName = `prospect-preview-${id}`;
  const token = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: `prospect-${id}`,
    ttl: '3m',
  });
  token.addGrant({ roomJoin: true, room: roomName, canPublish: transport === 'voice', canSubscribe: true, canPublishData: transport === 'text' });
  token.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({
      agentName: LIVEKIT_AGENT_NAME,
      metadata: JSON.stringify({
        prospect_preview: {
          mode,
          transport,
          language,
          company: record.workspace.name,
          setup: mode === 'custom_setup' ? describeProspectSetup(answers) : [],
          ...(websiteFacts.length > 0 ? { website_facts: websiteFacts } : {}),
          ...(prospectSessionId
            ? { prospect_session_id: prospectSessionId, tenant_id: record.workspace.id, tester_lead_id: testerLeadId }
            : {}),
        },
      }),
    })],
  });

  return Response.json(
    { token: await token.toJwt(), serverUrl: env.NEXT_PUBLIC_LIVEKIT_URL, roomName },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
