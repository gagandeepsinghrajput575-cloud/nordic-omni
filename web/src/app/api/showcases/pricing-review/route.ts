import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getShowcaseBySlug } from '@/lib/data';
import { jsonError, readJson } from '@/lib/api-utils';
import {
  getProspectSessionByTokenRecord,
  recordShowcasePricingReview,
  updateProspectSessionStateRecord,
} from '@/lib/db/trusted-records';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';
import {
  STANDARD_OFFER_DKK,
  STANDARD_OFFER_MODULES,
} from '@/lib/showcase/prospect-offer';

export const dynamic = 'force-dynamic';

const reviewLimiter = new FixedWindowRateLimiter(30, 10 * 60_000);

/**
 * Strictly forbids browser-controlled price, discount, or scope injection.
 * Price (STANDARD_OFFER_DKK) and scope (STANDARD_OFFER_MODULES) are server-owned.
 */
const PricingReviewSchema = z
  .object({
    workspaceSlug: z.string().trim().min(1).max(120),
    requestType: z.enum(['standard_offer', 'callback']).default('standard_offer'),
    prospectName: z.string().trim().max(120).optional().nullable(),
    preferredChannel: z.enum(['sms', 'call', 'email']),
    contactValue: z.string().trim().min(4).max(180),
    preferredTimeWindow: z.string().trim().max(120).optional().nullable(),
    notes: z.string().trim().max(800).optional().nullable(),
  })
  .strict();

function readProspectToken(request: Request): string {
  const header = request.headers.get('x-prospect-token')?.trim() ?? '';
  if (header) return header;
  const auth = request.headers.get('authorization')?.trim() ?? '';
  if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
  return '';
}

export async function POST(request: Request): Promise<Response> {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1';
  if (!reviewLimiter.allow(ip)) {
    return jsonError('Too many review requests. Please wait a moment.', 429);
  }

  const raw = await readJson(request).catch(() => null);
  const parsed = PricingReviewSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues[0]?.message || 'Invalid offer or callback request.',
      400,
    );
  }

  const data = parsed.data;
  const record = await getShowcaseBySlug(data.workspaceSlug);
  if (!record?.showcase.enabled || record.workspace.kind !== 'demo') {
    return jsonError('Demo workspace not found.', 404);
  }

  const { workspace } = record;
  const token = readProspectToken(request);
  let sessionId: string | null = null;
  let sessionContext: Record<string, unknown> = {};

  if (token) {
    const lookup = await getProspectSessionByTokenRecord(token, workspace.slug).catch(() => ({
      status: 'not_found' as const,
    }));
    if (lookup.status === 'expired') {
      return jsonError('This demo link has expired.', 410);
    }
    if (lookup.status === 'not_found') {
      return jsonError('Invalid demo session for this company.', 403);
    }
    sessionId = lookup.session.id;
    sessionContext = {
      setupAnswers: lookup.session.setupAnswers,
      draftRules: lookup.session.draftRules,
      testCallSummary: lookup.session.testCallSummary,
      unresolvedQuestion: lookup.session.unresolvedQuestion,
    };
  }

  const cleanNotes = data.notes?.trim() ?? '';
  const summary =
    data.requestType === 'callback'
      ? `${workspace.name} requested a human callback (${data.preferredChannel}: ${data.contactValue})${cleanNotes ? ` — ${cleanNotes}` : ''}.`
      : `${workspace.name} requested the standard ${STANDARD_OFFER_DKK.toLocaleString('en-US')} DKK/mo offer for agency review${cleanNotes ? ` — ${cleanNotes}` : ''}.`;

  try {
    const saved = await recordShowcasePricingReview({
      tenantId: workspace.id,
      workspaceSlug: workspace.slug,
      companyName: workspace.name,
      prospectName: data.prospectName ?? null,
      preferredChannel: data.preferredChannel,
      contactValue: data.contactValue,
      preferredTimeWindow: data.preferredTimeWindow ?? null,
      proposedPriceDkk: STANDARD_OFFER_DKK,
      negotiated: false,
      requestType: data.requestType,
      prospectSessionId: sessionId,
      modules: [...STANDARD_OFFER_MODULES],
      summary,
      dossier: {
        requestType: data.requestType,
        serverOwnedPriceDkk: STANDARD_OFFER_DKK,
        serverOwnedModules: [...STANDARD_OFFER_MODULES],
        notes: cleanNotes || null,
        ...sessionContext,
      },
    });

    if (sessionId) {
      await updateProspectSessionStateRecord(sessionId, workspace.id, {
        prospectName: data.prospectName ?? null,
        lastAction:
          data.requestType === 'callback' ? 'callback_requested' : 'offer_review_requested',
        unresolvedQuestion: cleanNotes || null,
      }).catch(() => null);
    }

    return NextResponse.json(
      {
        ok: true,
        reviewId: saved.id,
        requestType: saved.requestType,
        proposedPriceDkk: saved.proposedPriceDkk,
        status: 'pending_review',
        idempotentReplay: saved.idempotentReplay,
        createdAt: saved.createdAt,
      },
      { status: saved.idempotentReplay ? 200 : 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to save review request right now.';
    return jsonError(message, 503);
  }
}
