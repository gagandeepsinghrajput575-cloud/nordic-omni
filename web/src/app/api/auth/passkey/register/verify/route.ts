import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { apiMutationSession } from '@/lib/auth/guard';
import { finishPasskeyRegistration } from '@/lib/auth/passkey';

export const dynamic = 'force-dynamic';

const BodySchema = z.object({
  response: z.object({ id: z.string().min(1) }).passthrough(),
  label: z.string().trim().max(80).optional(),
});

/** POST /api/auth/passkey/register/verify - stores the new credential. */
export async function POST(req: NextRequest): Promise<Response> {
  const session = await apiMutationSession();
  if (!session) {
    return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  }
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid passkey response.' }, { status: 400 });
  }
  try {
    await finishPasskeyRegistration(
      session.userId,
      parsed.data.response as unknown as RegistrationResponseJSON,
      parsed.data.label,
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Passkey registration failed.' },
      { status: 400 },
    );
  }
}
