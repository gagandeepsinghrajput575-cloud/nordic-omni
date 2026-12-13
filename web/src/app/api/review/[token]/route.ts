import { NextResponse } from 'next/server';
import { verifyReviewToken } from '@/lib/review/tokens';
import {
  getCompletedServiceJobForReviewRecord,
  getTenantReviewInfoRecord,
  recordNeutralReviewSubmission,
} from '@/lib/db/trusted-records';
import { jsonError, readJson } from '@/lib/api-utils';
import { z } from 'zod';

import { getSession } from '@/lib/auth/session';
import { canUseCustomerLink } from '@/lib/auth/customer-links';

export const dynamic = 'force-dynamic';

const MAX_REVIEW_FEEDBACK_LENGTH = 2000;

const ReviewSubmissionSchema = z.object({
  rating: z.number().min(1).max(5),
  feedbackText: z
    .string()
    .max(
      MAX_REVIEW_FEEDBACK_LENGTH,
      `Feedback must be ${MAX_REVIEW_FEEDBACK_LENGTH} characters or fewer`,
    )
    .optional()
    .default(''),
  // Optional marketing consent, kept separate from the review text. It is
  // validated here; persisting it as a consent grant is blocked by the current
  // consent schema (see the C#14 report).
  marketingOptIn: z.boolean().optional().default(false),
  platform: z.enum(['web', 'whatsapp', 'meta', 'instagram']).optional().default('web'),
});

function buildReviewDisclosures(businessName: string, ownerName: string, jobTitle: string) {
  return {
    contractorName: businessName,
    sender: ownerName ? `${businessName} (${ownerName})` : businessName,
    purpose: `Neutral indsamling af kundeoplevelse efter afsluttet opgave: ${jobTitle}`,
    publicationLocation:
      'Din vurdering gemmes internt hos virksomheden til kvalitetssikring. Hvis du vælger også at skrive en offentlig anmeldelse på Google, offentliggøres den dér under din egen Google-profil.',
    publicCustomerDetails:
      'Internt registreres vurdering og kommentar til din sag. På Google vises kun det navn og den tekst, du selv vælger at offentliggøre på Google.',
    verificationDistinction:
      'Intern verificering sker ved kontrol af en afsluttet opgave i vores system (completed_service_job). Offentlige Google-anmeldelser administreres og verificeres selvstændigt af Google.',
    incentivePolicy: 'Der gives ingen belønning, rabat eller modydelse for anmeldelser uanset vurdering.',
  };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  const verified = verifyReviewToken(token);
  if (!verified) {
    return jsonError('Invalid or expired review link', 403);
  }

  const { tenantId, contactId, jobId } = verified;
  if (!jobId) {
    return jsonError('Invalid or legacy review link: missing completed job reference', 403);
  }
  if (!canUseCustomerLink(await getSession(), tenantId)) {
    return jsonError('Forbidden', 403);
  }

  const [reviewCheck, reviewInfo] = await Promise.all([
    getCompletedServiceJobForReviewRecord(tenantId, contactId, jobId),
    getTenantReviewInfoRecord(tenantId, contactId),
  ]);

  const { tenant, contact } = reviewInfo as unknown as {
    tenant: { name: string; owner_name: string; google_review_url: string | null } | null;
    contact: { full_name: string | null } | null;
  };

  if (!tenant || !contact || !reviewCheck.contactExists) {
    return jsonError('Tenant or contact not found', 404);
  }
  if (reviewCheck.optedOut) {
    return jsonError('Customer has opted out of review invitations', 409);
  }
  if (!reviewCheck.job) {
    return jsonError('Review link requires a completed service job', 403);
  }

  const googleReviewUrl = tenant.google_review_url?.trim() || null;

  return NextResponse.json({
    ok: true,
    businessName: tenant.name,
    ownerName: tenant.owner_name,
    customerName: contact.full_name || '',
    jobId: reviewCheck.job.id,
    jobTitle: reviewCheck.job.title,
    completedAt: reviewCheck.job.completed_at,
    googleReviewUrl,
    verification: {
      isVerifiedExperience: true,
      verificationMethod: 'completed_service_job',
      googleReviewIndependent: true,
    },
    disclosures: buildReviewDisclosures(tenant.name, tenant.owner_name, reviewCheck.job.title),
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  const verified = verifyReviewToken(token);
  if (!verified) {
    return jsonError('Invalid or expired review link', 403);
  }

  const { tenantId, contactId, jobId } = verified;
  if (!jobId) {
    return jsonError('Invalid or legacy review link: missing completed job reference', 403);
  }
  if (!canUseCustomerLink(await getSession(), tenantId)) {
    return jsonError('Forbidden', 403);
  }

  const parsed = ReviewSubmissionSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid review data', 400);
  }

  const { rating, feedbackText, platform } = parsed.data;

  const [reviewCheck, reviewInfo] = await Promise.all([
    getCompletedServiceJobForReviewRecord(tenantId, contactId, jobId),
    getTenantReviewInfoRecord(tenantId, contactId),
  ]);

  const { tenant, contact } = reviewInfo as unknown as {
    tenant: { name: string; owner_name: string; google_review_url: string | null } | null;
    contact: { full_name: string | null } | null;
  };

  if (!tenant || !contact || !reviewCheck.contactExists) {
    return jsonError('Tenant or contact not found', 404);
  }
  if (reviewCheck.optedOut) {
    return jsonError('Customer has opted out of review invitations', 409);
  }
  if (!reviewCheck.job) {
    return jsonError('Review submission requires a completed service job', 403);
  }

  const googleUrl = tenant.google_review_url?.trim() || null;

  try {
    await recordNeutralReviewSubmission({
      tenantId,
      contactId,
      jobId: reviewCheck.job.id,
      rating,
      feedbackText,
      platform,
      isVerifiedExperience: true,
      verificationMethod: 'completed_service_job',
      googleLinkOffered: Boolean(googleUrl),
    });
  } catch (err: unknown) {
    const code = (err as { code?: string } | null)?.code;
    if (code === '23505' || (err instanceof Error && err.name === 'DuplicateReviewError')) {
      return jsonError('Anmeldelse er allerede indsendt for denne opgave', 409);
    }
    throw err;
  }

  // VAL-REVIEW-002: Identical neutral response shape & optional Google link across all ratings 1..5.
  return NextResponse.json({
    ok: true,
    status: 'submitted_neutral',
    message: 'Tak for din tilbagemelding. Din vurdering er registreret.',
    googleUrl,
    verification: {
      isVerifiedExperience: true,
      verificationMethod: 'completed_service_job',
      googleReviewIndependent: true,
    },
  });
}
