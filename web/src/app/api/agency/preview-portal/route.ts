import { NextRequest, NextResponse } from 'next/server';
import { apiRequireAgency } from '@/lib/auth/guard';
import { AGENCY_PREVIEW_COOKIE } from '@/lib/auth/portal-context';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/agency/preview-portal?tenantId=<uuid>
 * GET /api/agency/preview-portal?exit=1&returnTo=<uuid>
 *
 * Agency-only route that lets the agency owner open any client's standalone
 * `/portal` app in 1 click without logging out, or exit preview back to the
 * agency console. Strictly blocked (403) for non-agency users.
 */
export async function GET(req: NextRequest) {
  const session = await apiRequireAgency();
  if (!session) {
    return NextResponse.json({ error: 'Agency access required' }, { status: 403 });
  }

  const url = new URL(req.url);
  const exit = url.searchParams.get('exit');
  const returnTo = url.searchParams.get('returnTo');

  if (exit === '1') {
    const target = returnTo && UUID_RE.test(returnTo) ? `/agency/clients/${returnTo}` : '/agency';
    const res = NextResponse.redirect(new URL(target, req.url));
    res.cookies.delete(AGENCY_PREVIEW_COOKIE);
    return res;
  }

  const tenantId = url.searchParams.get('tenantId')?.trim() ?? '';
  if (!UUID_RE.test(tenantId)) {
    return NextResponse.json({ error: 'Valid tenantId UUID is required' }, { status: 400 });
  }

  const res = NextResponse.redirect(new URL('/portal', req.url));
  res.cookies.set(AGENCY_PREVIEW_COOKIE, tenantId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 4, // 4 hours
  });
  return res;
}
