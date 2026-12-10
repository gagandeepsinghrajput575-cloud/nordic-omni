import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getWorkspaceBySlug } from '@/lib/data';
import { jsonError, readJson } from '@/lib/api-utils';
import { recordShowcasePricingReview } from '@/lib/db/trusted-records';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

export const dynamic = 'force-dynamic';

const reviewLimiter = new FixedWindowRateLimiter(30, 10 * 60_000);

const PricingReviewSchema = z.object({
  workspaceSlug: z.string().trim().min(1).max(120),
  prospectName: z.string().trim().max(120).optional().nullable(),
  preferredChannel: z.enum(['sms', 'call', 'email']),
  contactValue: z.string().trim().min(4).max(180),
  preferredTimeWindow: z.string().trim().max(120).optional().nullable(),
  proposedPriceDkk: z.number().int().min(7500).max(50000),
  negotiated: z.boolean().default(false),
  modules: z.array(z.string().trim().min(1).max(80)).min(1).max(10),
  summary: z.string().trim().min(10).max(1200),
  dossier: z.record(z.string(), z.unknown()).default({}),
});

export async function POST(request: Request): Promise<Response> {
  const ip =
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1';
  if (!reviewLimiter.allow(ip)) {
    return jsonError('Too many pricing review requests. Please wait a moment.', 429);
  }

  const raw = await readJson(request).catch(() => null);
  const parsed = PricingReviewSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(
      parsed.error.issues[0]?.message || 'Invalid pricing review payload.',
      400,
    );
  }

  const data = parsed.data;
  const workspace = await getWorkspaceBySlug(data.workspaceSlug);
  if (!workspace) {
    return jsonError('Unknown workspace', 404);
  }

  try {
    const saved = await recordShowcasePricingReview({
      tenantId: workspace.id,
      workspaceSlug: workspace.slug,
      companyName: workspace.name,
      prospectName: data.prospectName ?? null,
      preferredChannel: data.preferredChannel,
      contactValue: data.contactValue,
      preferredTimeWindow: data.preferredTimeWindow ?? null,
      proposedPriceDkk: data.proposedPriceDkk,
      negotiated: data.negotiated,
      modules: data.modules,
      summary: data.summary,
      dossier: data.dossier,
    });

    return NextResponse.json(
      {
        ok: true,
        reviewId: saved.id,
        proposedPriceDkk: saved.proposedPriceDkk,
        createdAt: saved.createdAt,
      },
      { status: 201 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to save pricing review right now.';
    return jsonError(message, 503);
  }
}
