import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiMutationSession, authorizeAuthenticatedMutation } from '@/lib/auth/guard';
import { jsonError } from '@/lib/api-utils';
import { getContactTenantIdRecord, getTenantByIdRecord } from '@/lib/db/trusted-records';
import { signCustomerLinkToken } from '@/lib/identity/customer-linking';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VerifyLinkBodySchema = z.object({
  ttlSeconds: z.number().int().min(300).max(7 * 24 * 3600).optional(),
});

/**
 * Authenticated owner/agency endpoint that mints a short-lived, tenant-bound
 * HMAC verification link (`/embed/<slug>?verify=<token>`) for a specific
 * contact so the homeowner can safely reconnect an existing inquiry or merge
 * an anonymous website chat after owner verification.
 *
 * Strictly rejects unauthenticated requests, read-only local viewer fallback
 * sessions, and cross-tenant contact IDs.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ tenantId: string; contactId: string }> },
): Promise<Response> {
  const { tenantId, contactId } = await params;
  if (!UUID_RE.test(tenantId) || !UUID_RE.test(contactId)) {
    return jsonError('Invalid tenantId or contactId', 400);
  }

  const session = await apiMutationSession();
  const auth = authorizeAuthenticatedMutation(session, tenantId);
  if (!auth.ok) {
    return jsonError(auth.error, auth.status);
  }

  const rawBody = await request.json().catch(() => ({}));
  const parsed = VerifyLinkBodySchema.safeParse(rawBody && typeof rawBody === 'object' ? rawBody : {});
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid request body', 422);
  }

  const contactTenantId = await getContactTenantIdRecord(contactId);
  if (!contactTenantId || contactTenantId !== tenantId) {
    return jsonError('Contact not found in workspace', 404);
  }

  const tenant = await getTenantByIdRecord(tenantId);
  const slug = typeof tenant?.slug === 'string' ? tenant.slug.trim() : '';
  if (!slug) {
    return jsonError('Workspace not found', 404);
  }

  const ttlSeconds = parsed.data.ttlSeconds ?? 24 * 3600;
  const verifyToken = signCustomerLinkToken(tenantId, contactId, ttlSeconds);
  const embedUrl = `/embed/${encodeURIComponent(slug)}?verify=${encodeURIComponent(verifyToken)}`;
  const origin = (request.nextUrl?.origin || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(
    /\/$/,
    '',
  );
  const fullEmbedUrl = `${origin}${embedUrl}`;

  return NextResponse.json(
    {
      ok: true,
      verifyToken,
      embedUrl,
      fullEmbedUrl,
      expiresInSeconds: ttlSeconds,
    },
    { status: 201 },
  );
}
