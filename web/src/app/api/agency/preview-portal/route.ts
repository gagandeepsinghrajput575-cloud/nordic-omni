import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiRequireAgency } from '@/lib/auth/guard';
import { AGENCY_PREVIEW_COOKIE } from '@/lib/auth/portal-context';
import { DEMO_TENANT_COOKIE } from '@/lib/auth/demo-access';
import { appUrl } from '@/lib/app-url';
import { withUser } from '@/lib/db/client';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BodySchema = z.object({
  tenantId: z.string().regex(UUID_RE),
  next: z.string().max(300).optional(),
});

/** Only same-origin absolute paths are allowed as a preview target. */
function safeNext(value: string | null | undefined): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return null;
  return value;
}

/** Secure only when the browser is really on HTTPS (behind Caddy, NODE_ENV lies). */
function isSecureRequest(req: NextRequest): boolean {
  const proto =
    req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() ??
    new URL(req.url).protocol.replace(':', '');
  return proto === 'https';
}

function setPreviewCookie(res: NextResponse, req: NextRequest, tenantId: string): void {
  // An explicit preview supersedes any earlier public demo view.
  res.cookies.delete(DEMO_TENANT_COOKIE);
  res.cookies.set(AGENCY_PREVIEW_COOKIE, tenantId, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecureRequest(req),
    path: '/',
    maxAge: 60 * 60 * 4, // 4 hours
  });
}

/** The agency may preview any tenant it can actually read under RLS. */
async function tenantVisibleToAgency(userId: string, tenantId: string): Promise<boolean> {
  const rows = await withUser(
    userId,
    (tx) => tx<Array<{ id: string }>>`select id from public.tenants where id = ${tenantId}::uuid limit 1`,
  );
  return Boolean(rows[0]);
}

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
    const res = NextResponse.redirect(appUrl(target));
    res.cookies.delete(AGENCY_PREVIEW_COOKIE);
    res.cookies.delete(DEMO_TENANT_COOKIE);
    return res;
  }

  const tenantId = url.searchParams.get('tenantId')?.trim() ?? '';
  if (!UUID_RE.test(tenantId)) {
    return NextResponse.json({ error: 'Valid tenantId UUID is required' }, { status: 400 });
  }

  if (!(await tenantVisibleToAgency(session.userId, tenantId))) {
    const res = NextResponse.redirect(appUrl('/agency/clients'));
    res.cookies.delete(AGENCY_PREVIEW_COOKIE);
    return res;
  }

  // Never build this from req.url: behind the container proxy it resolves to
  // http://localhost:3000, which is exactly the dead redirect users clicked.
  const res = NextResponse.redirect(appUrl(safeNext(url.searchParams.get('next')) ?? '/portal'));
  setPreviewCookie(res, req, tenantId);
  return res;
}

/**
 * POST /api/agency/preview-portal  { tenantId }
 *
 * JSON variant used by the preview buttons; the caller navigates to /portal
 * itself once this succeeds.
 */
export async function POST(req: NextRequest) {
  const session = await apiRequireAgency();
  if (!session) {
    return NextResponse.json({ error: 'Agency access required' }, { status: 403 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid tenantId UUID is required' }, { status: 400 });
  }
  const { tenantId } = parsed.data;

  if (!(await tenantVisibleToAgency(session.userId, tenantId))) {
    return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
  }

  const res = NextResponse.json({ ok: true, tenantId, redirectTo: safeNext(parsed.data.next) ?? '/portal' });
  setPreviewCookie(res, req, tenantId);
  return res;
}
