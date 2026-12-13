import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { loadChatContext } from '@/lib/db/chat';
import { getTenantBySlugRecord, resolvePublicVisitorContactRecord } from '@/lib/db/trusted-records';
import { verifyCustomerLinkToken } from '@/lib/identity/customer-linking';
import { signMediaUploadToken } from '@/lib/media/tokens';
import { detectActiveChatLanguage } from '@/lib/ai/customer-chat';
import { handleReceptionistTextTurn } from '@/lib/ai/receptionist-text-turn';
import { FixedWindowRateLimiter } from '@/lib/livekit/policy';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const limiter = new FixedWindowRateLimiter(30, 5 * 60_000);

const WidgetBodySchema = z.object({
  visitorId: z.string().trim().min(6).max(80),
  message: z.string().trim().min(1).max(700),
  phoneNumber: z.string().trim().max(40).optional().nullable(),
  email: z.string().trim().email().max(200).optional().nullable(),
  fullName: z.string().trim().max(120).optional().nullable(),
  verifyToken: z.string().trim().min(16).max(512).optional().nullable(),
  projectId: z.string().uuid().optional().nullable(),
  clientMessageId: z.string().trim().min(6).max(100).optional().nullable(),
  preferredChannel: z
    .enum(['web_chat', 'sms', 'messenger', 'whatsapp', 'instagram', 'email'])
    .optional(),
  language: z.enum(['da', 'en']).optional(),
});

function getClientIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    '127.0.0.1'
  );
}

function extractPhoneFromMessage(text: string): string | null {
  const intl = text.match(/(?:\+|00)\d{1,3}[\s.-]?(?:\d[\s.-]?){7,12}/);
  if (intl) return intl[0];
  const dkLocal = text.match(/\b(?:\d{2}[\s.-]?){4}\b/);
  if (dkLocal) {
    const digits = dkLocal[0].replace(/\D/g, '');
    if (digits.length === 8 && !/^19\d{2}|20\d{2}/.test(digits)) {
      return `+45${digits}`;
    }
  }
  return null;
}

// Deterministic escalation classification lives in customer-chat.ts so chat and widget stay in parity.

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const cleanSlug = slug.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,80}$/.test(cleanSlug)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const clientIp = getClientIp(request);
  if (!limiter.allow(`widget:${cleanSlug}:${clientIp}`)) {
    return NextResponse.json(
      { error: 'Too many messages. Try again shortly.' },
      { status: 429, headers: { 'Retry-After': '300' } },
    );
  }

  const parsed = WidgetBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Write a short message first.' }, { status: 400 });
  }

  const tenant = await getTenantBySlugRecord(cleanSlug);
  if (!tenant || !tenant.id) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const tenantId = String(tenant.id);
  const defaultLang: 'da' | 'en' = String(tenant.default_language ?? 'da')
    .toLowerCase()
    .startsWith('en')
    ? 'en'
    : 'da';
  // Only an explicit visitor choice outranks the language stored on a returning
  // contact. For a language-neutral message we must not reset them to the
  // tenant default.
  const explicitLanguage = parsed.data.language;
  const detectedPhone = parsed.data.phoneNumber || extractPhoneFromMessage(parsed.data.message);

  const verifiedLink = parsed.data.verifyToken
    ? verifyCustomerLinkToken(parsed.data.verifyToken, tenantId)
    : null;

  const resolved = await resolvePublicVisitorContactRecord({
    tenantId,
    visitorKey: parsed.data.visitorId,
    phoneNumber: detectedPhone,
    email: parsed.data.email ?? null,
    fullName: parsed.data.fullName ?? null,
    verifiedContactId: verifiedLink?.contactId ?? null,
    preferredChannel: parsed.data.preferredChannel ?? 'web_chat',
    language: explicitLanguage ?? defaultLang,
  });

  const contactId = resolved.contactId;
  const context = await loadChatContext(contactId);
  if (!context || context.tenant.status !== 'active') {
    return NextResponse.json({ error: 'Chat unavailable' }, { status: 404 });
  }

  const storedLanguage: 'da' | 'en' = String(context.contact.preferred_language ?? defaultLang)
    .toLowerCase()
    .startsWith('en')
    ? 'en'
    : 'da';
  const effectiveLanguage =
    explicitLanguage ?? detectActiveChatLanguage(parsed.data.message, storedLanguage);

  const turn = await handleReceptionistTextTurn({
    context,
    text: parsed.data.message,
    projectId: parsed.data.projectId,
    clientMessageId: parsed.data.clientMessageId,
    language: effectiveLanguage,
    metadata: {
      source: 'website_widget',
      preferredChannel: resolved.preferredChannel,
      linkedExistingPhoneContact: resolved.linkedExistingPhoneContact,
      ambiguousPhoneMatch: resolved.ambiguousPhoneMatch,
      mergedAnonymousLead: resolved.mergedAnonymousLead,
    },
  });

  return NextResponse.json({
    ...turn,
    linkedToCallMemory: resolved.linkedExistingPhoneContact,
    ambiguousPhoneMatch: resolved.ambiguousPhoneMatch,
    mergedAnonymousLead: resolved.mergedAnonymousLead,
    uploadToken: signMediaUploadToken(context.tenant.id, contactId),
    preferredChannel: resolved.preferredChannel,
    hasPhoneOnFile: Boolean(resolved.phoneNumber),
  });
}
