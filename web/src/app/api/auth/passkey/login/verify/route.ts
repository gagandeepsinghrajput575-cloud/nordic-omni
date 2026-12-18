import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { finishPasskeyLogin } from '@/lib/auth/passkey';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

export const dynamic = 'force-dynamic';

const ipLimiter = new FixedWindowRateLimiter(30, 15 * 60_000);

const BodySchema = z.object({
  response: z.object({ id: z.string().min(1) }).passthrough(),
});

function clientIp(req: NextRequest): string {
  return req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || '127.0.0.1';
}

/** POST /api/auth/passkey/login/verify - verifies the assertion and opens a session. */
export async function POST(req: NextRequest): Promise<Response> {
  if (!ipLimiter.allow(clientIp(req))) {
    return NextResponse.json(
      { error: 'Too many attempts. Try again later.' },
      { status: 429, headers: { 'Retry-After': '900' } },
    );
  }
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid passkey response.' }, { status: 400 });
  }
  try {
    const { isAgency } = await finishPasskeyLogin(
      parsed.data.response as unknown as AuthenticationResponseJSON,
      req.headers.get('user-agent') ?? undefined,
    );
    return NextResponse.json({ ok: true, redirectTo: isAgency ? '/agency' : '/portal' });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Passkey sign-in failed.' },
      { status: 401 },
    );
  }
}
