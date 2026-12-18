import { NextRequest, NextResponse } from 'next/server';
import { beginPasskeyLogin } from '@/lib/auth/passkey';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

export const dynamic = 'force-dynamic';

// Per-process brute-force budget, same shape as the password login route.
const ipLimiter = new FixedWindowRateLimiter(30, 15 * 60_000);

function clientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || '127.0.0.1';
}

/** POST /api/auth/passkey/login/options - issues a WebAuthn challenge. */
export async function POST(req: NextRequest): Promise<Response> {
  if (!ipLimiter.allow(clientIp(req))) {
    return NextResponse.json(
      { error: 'Too many attempts. Try again later.' },
      { status: 429, headers: { 'Retry-After': '900' } },
    );
  }
  try {
    return NextResponse.json(await beginPasskeyLogin());
  } catch {
    return NextResponse.json({ error: 'Passkey sign-in is unavailable right now.' }, { status: 400 });
  }
}
