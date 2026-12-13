import { NextResponse } from 'next/server';
import { z } from 'zod';
import { jsonError, readJson } from '@/lib/api-utils';
import { getShowcaseBySlug } from '@/lib/data';
import {
  createProspectSessionRecord,
  getProspectSessionByTokenRecord,
  updateProspectSessionStateRecord,
} from '@/lib/db/trusted-records';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

export const dynamic = 'force-dynamic';

const limiter = new FixedWindowRateLimiter(60, 10 * 60_000);

const CreateSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  language: z.enum(['da', 'en']).default('da'),
  prospectName: z.string().trim().max(120).optional().nullable(),
});

const PatchSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  setupAnswers: z.array(z.string().trim().min(1).max(400)).max(3).optional(),
  prospectName: z.string().trim().max(120).optional().nullable(),
  lastAction: z.string().trim().max(120).optional().nullable(),
  unresolvedQuestion: z.string().trim().max(400).optional().nullable(),
});

function readTokenHeader(request: Request): string {
  const header = request.headers.get('x-prospect-token')?.trim() ?? '';
  if (header) return header;
  const auth = request.headers.get('authorization')?.trim() ?? '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return '';
}

export async function POST(request: Request): Promise<Response> {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!limiter.allow(ip)) return jsonError('Too many session requests.', 429);

  const parsed = CreateSchema.safeParse(await readJson(request).catch(() => null));
  if (!parsed.success) return jsonError('Invalid session request.', 400);

  const record = await getShowcaseBySlug(parsed.data.slug);
  if (!record?.showcase.enabled || record.workspace.kind !== 'demo') {
    return jsonError('Demo not found.', 404);
  }

  try {
    const created = await createProspectSessionRecord({
      tenantId: record.workspace.id,
      workspaceSlug: record.workspace.slug,
      language: parsed.data.language,
      prospectName: parsed.data.prospectName ?? null,
    });
    return NextResponse.json(
      { ok: true, token: created.token, session: created.session },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return jsonError('Could not initialize prospect session.', 503);
  }
}

export async function GET(request: Request): Promise<Response> {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!limiter.allow(ip)) return jsonError('Too many session requests.', 429);

  const url = new URL(request.url);
  const slug = url.searchParams.get('slug')?.trim() ?? '';
  const token = readTokenHeader(request);
  if (!slug || !token) return jsonError('Missing prospect session token.', 401);

  const record = await getShowcaseBySlug(slug);
  if (!record?.showcase.enabled || record.workspace.kind !== 'demo') {
    return jsonError('Demo not found.', 404);
  }

  try {
    const lookup = await getProspectSessionByTokenRecord(token, record.workspace.slug);
    if (lookup.status === 'expired') {
      return jsonError('This demo link has expired.', 410);
    }
    if (lookup.status === 'not_found') {
      return jsonError('Demo session not found for this company.', 404);
    }
    return NextResponse.json(
      { ok: true, session: lookup.session },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return jsonError('Could not load prospect session.', 503);
  }
}

export async function PATCH(request: Request): Promise<Response> {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  if (!limiter.allow(ip)) return jsonError('Too many session requests.', 429);

  const token = readTokenHeader(request);
  if (!token) return jsonError('Missing prospect session token.', 401);

  const parsed = PatchSchema.safeParse(await readJson(request).catch(() => null));
  if (!parsed.success) return jsonError('Invalid session update.', 400);

  const record = await getShowcaseBySlug(parsed.data.slug);
  if (!record?.showcase.enabled || record.workspace.kind !== 'demo') {
    return jsonError('Demo not found.', 404);
  }

  try {
    const lookup = await getProspectSessionByTokenRecord(token, record.workspace.slug);
    if (lookup.status === 'expired') return jsonError('This demo link has expired.', 410);
    if (lookup.status === 'not_found') return jsonError('Demo session not found.', 404);

    const updated = await updateProspectSessionStateRecord(
      lookup.session.id,
      record.workspace.id,
      {
        setupAnswers: parsed.data.setupAnswers,
        prospectName: parsed.data.prospectName,
        lastAction: parsed.data.lastAction,
        unresolvedQuestion: parsed.data.unresolvedQuestion,
      },
    );
    if (!updated) return jsonError('Session could not be updated.', 409);
    return NextResponse.json(
      { ok: true, session: updated },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return jsonError('Could not save prospect session.', 503);
  }
}
