import { NextRequest, NextResponse } from 'next/server';
import { appUrl } from '@/lib/app-url';
import { AGENCY_PREVIEW_COOKIE } from '@/lib/auth/portal-context';
import {
  DEMO_TENANT_COOKIE,
  demoTenantCookieOptions,
  signDemoTenantToken,
} from '@/lib/auth/demo-access';
import { getTenantBySlugRecord } from '@/lib/db/trusted-records';

export const dynamic = 'force-dynamic';

/** Only same-origin absolute paths are allowed as a demo target. */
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

/**
 * GET /api/demo/<slug>?next=/portal
 *
 * Public entry for the prospect demo link. It mints a short-lived, workspace-
 * scoped capability and sends the visitor into the real client portal in
 * read-only demo mode. It refuses anything that is not an active `demo`
 * workspace, so a real client's data can never be opened this way.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const cleanSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,80}$/.test(cleanSlug)) {
    return NextResponse.redirect(appUrl('/'));
  }

  const tenant = await getTenantBySlugRecord(cleanSlug).catch(() => null);
  if (!tenant || String(tenant.workspace_type ?? '') !== 'demo') {
    // Real client workspaces keep their normal login gate.
    return NextResponse.redirect(appUrl(`/c/${encodeURIComponent(cleanSlug)}`));
  }

  const url = new URL(req.url);
  const res = NextResponse.redirect(appUrl(safeNext(url.searchParams.get('next')) ?? '/portal'));
  // A demo view supersedes any agency preview so no agency chrome can appear.
  res.cookies.delete(AGENCY_PREVIEW_COOKIE);
  res.cookies.set(
    DEMO_TENANT_COOKIE,
    signDemoTenantToken(String(tenant.id)),
    demoTenantCookieOptions(isSecureRequest(req)),
  );
  return res;
}
