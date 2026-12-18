import { NextResponse } from 'next/server';
import { apiMutationSession } from '@/lib/auth/guard';
import { beginPasskeyRegistration } from '@/lib/auth/passkey';

export const dynamic = 'force-dynamic';

/** POST /api/auth/passkey/register/options - signed-in users add a passkey. */
export async function POST(): Promise<Response> {
  const session = await apiMutationSession();
  if (!session) {
    return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  }
  try {
    const options = await beginPasskeyRegistration({
      id: session.userId,
      email: session.email,
      fullName: session.fullName,
    });
    return NextResponse.json(options);
  } catch {
    return NextResponse.json({ error: 'Could not start passkey registration.' }, { status: 400 });
  }
}
