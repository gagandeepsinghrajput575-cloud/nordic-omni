import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiRequireAgency } from '@/lib/auth/guard';
import { AGENCY_PREVIEW_COOKIE } from '@/lib/auth/portal-context';
import { redeemMagicLoginToken, signMagicLoginToken } from '@/lib/auth/session';
import { withUser } from '@/lib/db/client';

export const dynamic = 'force-dynamic';

const CreateMagicLinkSchema = z.object({
  tenantId: z.string().uuid(),
  memberId: z.string().uuid(),
  ttlHours: z.number().int().min(1).max(168).optional().default(24),
});

/**
 * GET /api/auth/magic?token=<signed>
 *
 * 1-tap passwordless sign-in for contractors on mobile or desktop.
 * Validates the HMAC-signed token via `redeemMagicLoginToken`, creates a real
 * server-side session cookie, and redirects straight into `/portal`.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const url = new URL(req.url);
  const token = url.searchParams.get('token')?.trim() ?? '';
  if (!token) {
    return NextResponse.redirect(new URL('/login?error=missing_link', req.url));
  }

  const result = await redeemMagicLoginToken(token, req.headers.get('user-agent') ?? undefined);
  if (!result.ok) {
    return NextResponse.redirect(
      new URL(`/login?error=${encodeURIComponent(result.error)}`, req.url),
    );
  }

  const res = NextResponse.redirect(new URL('/portal', req.url));
  res.cookies.delete(AGENCY_PREVIEW_COOKIE);
  return res;
}

/**
 * POST /api/auth/magic
 *
 * Agency-only endpoint that generates a 1-tap Magic Login Link for a specific
 * client member in a tenant workspace (strictly RLS-verified via `withUser`).
 */
export async function POST(req: NextRequest): Promise<Response> {
  const session = await apiRequireAgency();
  if (!session) {
    return NextResponse.json({ error: 'Agency access required' }, { status: 403 });
  }

  const parsed = CreateMagicLinkSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 });
  }

  const { tenantId, memberId, ttlHours } = parsed.data;
  const rows = await withUser(session.userId, (tx) => tx<Array<{ slug: string; email: string }>>`
    select t.slug, u.email
      from public.tenant_members tm
      join public.tenants t on t.id = tm.tenant_id
      join public.users u on u.id = tm.user_id
     where tm.tenant_id = ${tenantId}::uuid
       and tm.user_id = ${memberId}::uuid
       and u.is_active = true
       and t.status = 'active'
     limit 1
  `);

  if (!rows[0]) {
    return NextResponse.json({ error: 'Active client account not found' }, { status: 404 });
  }

  const token = signMagicLoginToken(memberId, rows[0].slug, ttlHours * 3600);
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const magicUrl = `${origin}/api/auth/magic?token=${encodeURIComponent(token)}`;

  return NextResponse.json({
    ok: true,
    email: rows[0].email,
    magicUrl,
    expiresInHours: ttlHours,
  });
}
