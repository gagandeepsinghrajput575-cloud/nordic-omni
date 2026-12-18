import { NextResponse, type NextRequest } from 'next/server';

/**
 * Coarse-grained gate. Runs on the Edge runtime, so it may NOT import the
 * database client. It only checks that a session cookie exists; real validation
 * happens in the server components and server actions via requireUser() /
 * requireAgency() / resolveTenant().
 *
 * Deliberately no "already logged in -> redirect to /portal" logic: a stale
 * cookie would bounce between /login and /portal forever.
 */

const SESSION_COOKIE = 'omni_session';

const PROTECTED_PREFIXES = ['/agency', '/portal'];

export function middleware(req: NextRequest) {
  const page = req.nextUrl.pathname.match(/^\/(showcase|embed)\/([a-z0-9_-]+)\/?$/i);
  if (page) {
    const headers = new Headers(req.headers);
    headers.set('x-omni-public-page', page[1] + '/' + page[2]);
    return NextResponse.next({ request: { headers } });
  }
  if (
    process.env.LOCAL_VIEWER_NO_AUTH === '1' &&
    (req.nextUrl.hostname === 'localhost' || req.nextUrl.hostname === '127.0.0.1')
  ) {
    return NextResponse.next();
  }

  const { pathname } = req.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
  if (!isProtected) return NextResponse.next();

  // Coarse gate only: the demo capability is validated (signature, expiry and
  // workspace type) by the server components via requireUser(). An invalid
  // cookie simply falls through to the normal login redirect there.
  const hasSession = Boolean(
    req.cookies.get(SESSION_COOKIE)?.value || req.cookies.get('omni_demo_tenant')?.value,
  );
  if (hasSession) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  url.searchParams.set('next', pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/showcase/:slug', '/embed/:slug', '/agency/:path*', '/portal/:path*'],
};
