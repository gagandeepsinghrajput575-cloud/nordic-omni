import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiSession } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import {
  CURRENT_CONSENT_COPY_VERSION,
  normalizeConsentEndpoint,
  recordQuoteFollowupConsent,
  verifyConsentLinkToken,
} from '@/lib/consent/quote-consent';

export const dynamic = 'force-dynamic';

// Strict schemas reject any client-invented wording or contractorName tampering.
const SessionConsentSchema = z
  .object({
    tenantId: z.string().uuid(),
    contactId: z.string().uuid(),
    channel: z.enum(['sms', 'whatsapp']),
    affirmative: z.boolean(),
    copyVersion: z.string().min(1).max(64).optional(),
    expectedEndpoint: z.string().min(7).max(32).optional(),
    source: z.string().min(1).max(64).default('portal_quote_form'),
  })
  .strict();

const SignedLinkConsentSchema = z
  .object({
    token: z.string().min(16).max(2048),
    channel: z.enum(['sms', 'whatsapp']),
    affirmative: z.boolean(),
    copyVersion: z.string().min(1).max(64).optional(),
    expectedEndpoint: z.string().min(7).max(32).optional(),
    tenantId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
  })
  .strict();

export async function POST(request: Request): Promise<Response> {
  const raw = await readJson(request);
  if (!raw || typeof raw !== 'object') {
    return jsonError('Invalid JSON payload', 400);
  }

  const hasToken = typeof (raw as Record<string, unknown>).token === 'string';

  if (hasToken) {
    const parsed = SignedLinkConsentSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? 'Invalid consent payload', 400);
    }
    const body = parsed.data;
    if (!body.affirmative) {
      return jsonError('Affirmative opt-in is required to record consent', 400);
    }

    const tokenPayload = verifyConsentLinkToken(body.token);
    if (!tokenPayload) {
      return jsonError('Unauthorized: invalid or expired consent link token', 401);
    }

    // Reject any scope tampering against the signed token.
    if (body.tenantId && body.tenantId !== tokenPayload.tenantId) {
      return jsonError('Forbidden: tenant scope mismatch against signed link', 403);
    }
    if (body.contactId && body.contactId !== tokenPayload.contactId) {
      return jsonError('Forbidden: contact scope mismatch against signed link', 403);
    }
    if (body.copyVersion && body.copyVersion !== tokenPayload.copyVersion) {
      return jsonError('Bad request: copyVersion mismatch against signed link', 400);
    }
    if (body.expectedEndpoint) {
      const normalized = normalizeConsentEndpoint(body.channel, body.expectedEndpoint);
      if (!normalized || normalized !== tokenPayload.normalizedEndpoint) {
        return jsonError('Forbidden: endpoint replay mismatch against signed link', 403);
      }
    }

    try {
      const grant = await recordQuoteFollowupConsent({
        tenantId: tokenPayload.tenantId,
        contactId: tokenPayload.contactId,
        channel: body.channel,
        affirmative: true,
        expectedEndpoint: tokenPayload.normalizedEndpoint,
        copyVersion: tokenPayload.copyVersion,
        authMechanism: 'signed_customer_link',
        source: 'signed_customer_link',
      });
      return NextResponse.json({ ok: true, grant }, { status: 201 });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Consent persistence failed';
      return jsonError(message, 422);
    }
  }

  // Authenticated operator/session path
  const session = await apiSession().catch(() => null);
  if (!session) {
    return jsonError('Unauthorized: authenticated session or signed customer link required', 401);
  }

  const parsed = SessionConsentSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid consent payload', 400);
  }
  const body = parsed.data;
  if (!body.affirmative) {
    return jsonError('Affirmative opt-in is required to record consent', 400);
  }
  if (!session.isAgency && !session.tenantIds.includes(body.tenantId)) {
    return jsonError('Forbidden: workspace mismatch', 403);
  }
  if (body.copyVersion && body.copyVersion !== CURRENT_CONSENT_COPY_VERSION) {
    return jsonError('Unsupported consent copyVersion', 400);
  }

  try {
    const grant = await recordQuoteFollowupConsent({
      tenantId: body.tenantId,
      contactId: body.contactId,
      channel: body.channel,
      affirmative: true,
      expectedEndpoint: body.expectedEndpoint ?? null,
      copyVersion: body.copyVersion ?? CURRENT_CONSENT_COPY_VERSION,
      authMechanism: 'authenticated_session',
      source: body.source,
      metadata: { recordedByUserId: session.userId },
    });
    return NextResponse.json({ ok: true, grant }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Consent persistence failed';
    return jsonError(message, 422);
  }
}
