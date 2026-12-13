import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { loadChatContext } from '@/lib/db/chat';
import { handleReceptionistTextTurn } from '@/lib/ai/receptionist-text-turn';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

import { getSession } from '@/lib/auth/session';
import { canUseCustomerLink } from '@/lib/auth/customer-links';

export const dynamic = 'force-dynamic';
// Up to two 25 s inference passes plus DB work must fit in the platform window.
export const maxDuration = 60;

const BodySchema = z.object({
  message: z.string().trim().min(1).max(700),
  projectId: z.string().uuid().optional().nullable(),
  clientMessageId: z.string().trim().min(6).max(100).optional().nullable(),
});
const limiter = new FixedWindowRateLimiter(20, 5 * 60_000);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function ip(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1'
  );
}

// Deterministic escalation classification lives in customer-chat.ts so chat and widget stay in parity.

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ contactId: string }> },
) {
  const { contactId } = await params;
  if (!UUID.test(contactId)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (!limiter.allow(`${contactId}:${ip(request)}`)) {
    return NextResponse.json(
      { error: 'Too many messages. Try again shortly.' },
      { status: 429, headers: { 'Retry-After': '300' } },
    );
  }

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Write a short message first.' }, { status: 400 });
  }
  const text = parsed.data.message;

  const [context, viewer] = await Promise.all([loadChatContext(contactId), getSession()]);
  if (!context || context.tenant.status !== 'active' || !canUseCustomerLink(viewer, context.tenant.id)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  return NextResponse.json(await handleReceptionistTextTurn({
    context,
    text,
    projectId: parsed.data.projectId,
    clientMessageId: parsed.data.clientMessageId,
    metadata: { source: 'public_chat' },
  }));
}
