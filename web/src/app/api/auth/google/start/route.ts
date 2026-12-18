import { NextRequest, NextResponse } from 'next/server';
import { beginGoogleLogin, googleConfigured } from '@/lib/auth/google-oauth';

export const dynamic = 'force-dynamic';

function baseUrl(req: NextRequest): string {
  return process.env.NEXT_PUBLIC_APP_URL || req.url;
}

/** GET /api/auth/google/start - redirects to Google's consent screen. */
export async function GET(req: NextRequest): Promise<Response> {
  if (!googleConfigured()) {
    return NextResponse.redirect(new URL('/login?error=google_not_configured', baseUrl(req)));
  }
  return NextResponse.redirect(await beginGoogleLogin());
}
