import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { apiMutationSession, apiSession } from '@/lib/auth/guard';
import { deletePasskey, listPasskeys } from '@/lib/auth/passkey';

export const dynamic = 'force-dynamic';

/** GET /api/auth/passkey/credentials - the signed-in user's passkeys. */
export async function GET(): Promise<Response> {
  const session = await apiSession();
  if (!session) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  return NextResponse.json({ passkeys: await listPasskeys(session.userId) });
}

const DeleteSchema = z.object({ id: z.string().uuid() });

/** DELETE /api/auth/passkey/credentials - removes one of your own passkeys. */
export async function DELETE(req: NextRequest): Promise<Response> {
  const session = await apiMutationSession();
  if (!session) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  const parsed = DeleteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  const removed = await deletePasskey(session.userId, parsed.data.id);
  return removed
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: 'Passkey not found.' }, { status: 404 });
}
