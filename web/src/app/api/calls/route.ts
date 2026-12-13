import { NextResponse } from 'next/server';
import { getWorkspaceBySlug } from '@/lib/data';
import { isLanguage, jsonError, readJson, readNumber, readString } from '@/lib/api-utils';
import { recordShowcaseCallRecord } from '@/lib/db/trusted-records';
import { extractShowcaseLeadFromTurns } from '@/lib/ai/showcase-lead-extractor';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';
import type { ChatTurn } from '@/lib/types';

export const dynamic = 'force-dynamic';
const callLimiter = new FixedWindowRateLimiter(60, 5 * 60_000);

export async function POST(request: Request): Promise<Response> {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1';
  if (!callLimiter.allow(ip)) {
    return jsonError('Too many call save requests.', 429);
  }

  const body = await readJson(request);
  const slug = readString(body, 'workspaceSlug').trim();
  if (!slug) return jsonError('workspaceSlug is required', 400);

  const workspace = await getWorkspaceBySlug(slug);
  if (!workspace) return jsonError('Unknown workspace', 404);
  // This unauthenticated save path belongs to the public showcase only. It must
  // never write into a live client workspace's CRM.
  if (workspace.kind !== 'demo') {
    return jsonError('Call saving is only available in the demo workspace.', 403);
  }

  const callerName = readString(body, 'callerName').trim().slice(0, 120) || undefined;
  const callerPhone = readString(body, 'callerPhone').trim().slice(0, 40) || undefined;
  const sessionId = readString(body, 'sessionId').trim().slice(0, 64) || undefined;
  const languageRaw = readString(body, 'language', workspace.defaultLanguage);
  const language = isLanguage(languageRaw) ? languageRaw : 'da';
  const durationSeconds = Math.max(0, Math.min(7200, Math.round(readNumber(body, 'durationSeconds', 0))));
  const summary = readString(body, 'summary').trim().slice(0, 1200);

  const rawTranscript = Array.isArray(body.transcript) ? body.transcript : [];
  const turns: ChatTurn[] = rawTranscript
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      role: item.role === 'caller' || item.role === 'user' ? ('user' as const) : ('assistant' as const),
      content: typeof item.text === 'string' ? item.text.slice(0, 1500) : '',
    }))
    .filter((t) => t.content.trim().length > 0);

  const extracted = extractShowcaseLeadFromTurns({
    turns,
    callerName: callerName && callerName !== 'Browser visitor' ? callerName : undefined,
    callerPhone,
    language,
    sessionId,
  });

  const saved = await recordShowcaseCallRecord({
    tenantId: workspace.id,
    tenantSlug: workspace.slug,
    sessionId,
    fullName: extracted.fullName,
    hasExplicitName: extracted.hasExplicitName,
    phoneNumber: extracted.phoneNumber,
    preferredLanguage: language,
    pipelineStage: extracted.pipelineStage,
    leadScore: extracted.leadScore,
    memorySummary: extracted.memorySummary,
    durationSeconds,
    summary: summary || extracted.memorySummary,
    transcript: rawTranscript.slice(-40),
  });

  return NextResponse.json({ ok: true, ...saved }, { status: 201 });
}
