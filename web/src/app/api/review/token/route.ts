import { NextResponse } from 'next/server';
import { apiSession } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { signReviewToken } from '@/lib/review/tokens';
import {
  getCompletedServiceJobForReviewRecord,
  getContactTenantIdRecord,
} from '@/lib/db/trusted-records';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const ReviewTokenRequestSchema = z.object({
  tenantId: z.string().uuid(),
  contactId: z.string().uuid(),
  jobId: z.string().uuid().optional(),
  ttlSeconds: z.number().int().positive().max(90 * 24 * 3600).optional(),
});

export async function POST(request: Request): Promise<Response> {
  const session = await apiSession();
  if (!session) return jsonError('Unauthorized', 401);

  const parsed = ReviewTokenRequestSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid request', 400);
  }

  const { tenantId, contactId, jobId, ttlSeconds } = parsed.data;

  if (!session.isAgency && !session.tenantIds.includes(tenantId)) {
    return jsonError('Forbidden: workspace mismatch', 403);
  }

  // Verify the contact actually belongs to the target tenant before minting.
  const contactTenantId = await getContactTenantIdRecord(contactId);
  if (!contactTenantId || contactTenantId !== tenantId) {
    return jsonError('Forbidden: contact does not belong to this workspace', 403);
  }

  // VAL-REVIEW-001 & VAL-REVIEW-004: Require an explicitly completed service_jobs row
  // and verify the recipient has not opted out of review_invite / all for this tenant.
  const reviewCheck = await getCompletedServiceJobForReviewRecord(tenantId, contactId, jobId);
  if (!reviewCheck.contactExists) {
    return jsonError('Forbidden: contact does not belong to this workspace', 403);
  }
  if (reviewCheck.optedOut) {
    return jsonError('Customer has opted out of review invitations', 409);
  }
  if (!reviewCheck.job) {
    return jsonError('Review invitation requires a completed service job', 409);
  }

  const token = signReviewToken(tenantId, contactId, ttlSeconds || 30 * 24 * 3600, {
    jobId: reviewCheck.job.id,
  });
  const origin = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const reviewUrl = `${origin}/review/${token}`;

  return NextResponse.json({
    ok: true,
    token,
    reviewUrl,
    jobId: reviewCheck.job.id,
    completedAt: reviewCheck.job.completed_at,
  });
}
