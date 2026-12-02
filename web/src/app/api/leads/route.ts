import { NextResponse } from 'next/server';
import { getWorkspaceBySlug } from '@/lib/data';
import { isLanguage, jsonError, readJson, readString } from '@/lib/api-utils';
import { upsertShowcaseLeadRecord } from '@/lib/db/trusted-records';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

export const dynamic = 'force-dynamic';
const leadLimiter = new FixedWindowRateLimiter(60, 5 * 60_000);

export async function POST(request: Request): Promise<Response> {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1';
  if (!leadLimiter.allow(ip)) {
    return jsonError('Too many lead submissions. Please wait a moment.', 429);
  }

  const body = await readJson(request);
  const slug = readString(body, 'workspaceSlug').trim();
  if (!slug) return jsonError('workspaceSlug is required', 400);

  const workspace = await getWorkspaceBySlug(slug);
  if (!workspace) return jsonError('Unknown workspace', 404);

  const name = readString(body, 'name').trim().slice(0, 120);
  const phone = readString(body, 'phone').trim().slice(0, 40);
  const intent = readString(body, 'intent', 'Live showcase enquiry').trim().slice(0, 300);
  const notes = readString(body, 'notes').trim().slice(0, 800);
  const sessionId = readString(body, 'sessionId').trim().slice(0, 64) || undefined;
  const languageRaw = readString(body, 'language', workspace.defaultLanguage);
  const language = isLanguage(languageRaw) ? languageRaw : 'da';
  const channelRaw = readString(body, 'channel', 'browser');

  if (name.length < 2 && phone.length < 6) {
    return jsonError('Please provide at least a name or phone number.', 400);
  }

  const saved = await upsertShowcaseLeadRecord({
    tenantId: workspace.id,
    sessionId,
    fullName: name || (language === 'da' ? 'Live Henvendelse' : 'Live Prospect'),
    hasExplicitName: name.length >= 2,
    phoneNumber: phone || null,
    preferredLanguage: language,
    preferredChannel: channelRaw === 'phone' ? 'voice_inbound' : 'voice_instant_webrtc',
    pipelineStage: phone.length >= 6 ? 'qualified' : 'new_lead',
    leadScore: phone.length >= 6 ? 86 : 70,
    memorySummary: `${intent}${notes ? ` · ${notes}` : ''}`,
  });

  return NextResponse.json(
    {
      ok: true,
      reference: saved.contactId.slice(0, 8).toUpperCase(),
      contactId: saved.contactId,
      message:
        language === 'da'
          ? `Gemt i ${workspace.name}s CRM — teamet har nu din henvendelse.`
          : `Saved directly to ${workspace.name}'s CRM — the team has your enquiry.`,
    },
    { status: 201 },
  );
}
