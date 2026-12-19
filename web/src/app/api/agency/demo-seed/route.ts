import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiRequireAgency } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { DemoSeedError, seedDemoWorkspace } from '@/lib/db/mutations';
import { OfferTransitionError } from '@/lib/db/trusted-records';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BodySchema = z
  .object({
    tenantId: z.string().regex(UUID_RE).optional(),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(100)
      .regex(/^[a-z0-9-]+$/i)
      .optional(),
    cvr: z.string().trim().max(32).optional(),
    address: z.string().trim().max(200).optional(),
    phone: z.string().trim().max(40).optional(),
    email: z.union([z.literal(''), z.string().trim().max(200).email()]).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.tenantId) !== Boolean(value.slug), {
    message: 'Provide exactly one of tenantId or slug',
  });

/**
 * POST /api/agency/demo-seed  { tenantId } | { slug }
 *   + optional { cvr, address, phone, email } trader identity
 *
 * Agency-only, idempotent fixture for a freshly created demo workspace. It
 * fills realistic Danish business hours, a small price catalogue, one lead,
 * one reviewed estimate, one published formal offer, one completed service job
 * and one review invitation link. A second call returns the same ids and
 * creates no duplicate rows. Trader identity is only stored when supplied:
 * nothing is invented.
 *
 * It refuses workspaces whose `workspace_type` is not `demo`, so the fixture
 * can never write into a real client's data.
 */
export async function POST(request: Request): Promise<Response> {
  const session = await apiRequireAgency();
  if (!session) return jsonError('Agency access required', 403);

  const parsed = BodySchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid demo seed request', 422);
  }

  try {
    const result = await seedDemoWorkspace(session.userId, parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof DemoSeedError) return jsonError(err.message, err.statusCode);
    if (err instanceof OfferTransitionError) return jsonError(err.message, err.statusCode);
    return jsonError('Demo seeding failed', 500);
  }
}
