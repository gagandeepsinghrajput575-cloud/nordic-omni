import { randomUUID } from 'node:crypto';
import { RoomAgentDispatch, RoomConfiguration } from '@livekit/protocol';
import { AccessToken } from 'livekit-server-sdk';
import { z } from 'zod';
import { jsonError } from '@/lib/api-utils';
import { getShowcaseBySlug } from '@/lib/data';
import { env } from '@/lib/env';
import { FixedWindowRateLimiter, LIVEKIT_AGENT_NAME } from '@/lib/livekit/policy';
import { describeProspectSetup, prospectSetupQuestions } from '@/lib/showcase/prospect-setup';

const callers = new FixedWindowRateLimiter(4, 10 * 60_000);
const workspaces = new FixedWindowRateLimiter(20, 10 * 60_000);
const inputSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  language: z.enum(['da', 'en']),
  answers: z.array(z.string().trim().min(1).max(400)).length(prospectSetupQuestions.length),
});

export async function POST(request: Request) {
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!input.success) return jsonError('Invalid test setup.', 400);

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!callers.allow(ip)) return jsonError('Too many test calls. Try again later.', 429);

  const { slug, language, answers } = input.data;
  const record = await getShowcaseBySlug(slug);
  if (!record?.showcase.enabled || record.workspace.kind !== 'demo') {
    return jsonError('Demo not found.', 404);
  }
  if (!workspaces.allow(record.workspace.id)) return jsonError('Too many test calls. Try again later.', 429);

  const id = randomUUID();
  const roomName = `prospect-preview-${id}`;
  const token = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: `prospect-${id}`,
    ttl: '3m',
  });
  token.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true, canPublishData: false });
  token.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({
      agentName: LIVEKIT_AGENT_NAME,
      metadata: JSON.stringify({
        prospect_preview: { language, company: record.workspace.name, setup: describeProspectSetup(answers) },
      }),
    })],
  });

  return Response.json({ token: await token.toJwt(), serverUrl: env.NEXT_PUBLIC_LIVEKIT_URL });
}
