import { NextRequest, NextResponse } from 'next/server';
import { completeGoogleLogin } from '@/lib/auth/google-oauth';

export const dynamic = 'force-dynamic';

function baseUrl(req: NextRequest): string {
  return process.env.NEXT_PUBLIC_APP_URL || req.url;
}

/** GET /api/auth/google/callback - exchanges the code and opens a session. */
export async function GET(req: NextRequest): Promise<Response> {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const denied = url.searchParams.get('error');

  if (denied || !code) {
    return NextResponse.redirect(new URL('/login?error=google_cancelled', baseUrl(req)));
  }
  try {
    const { isAgency } = await completeGoogleLogin(code, state, req.headers.get('user-agent') ?? undefined);
    return NextResponse.redirect(new URL(isAgency ? '/agency' : '/portal', baseUrl(req)));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Google sign-in failed.';
    return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(message)}`, baseUrl(req)));
  }
}
