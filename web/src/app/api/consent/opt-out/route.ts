import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiSession } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import {
  normalizeConsentEndpoint,
  revokeQuoteFollowupConsent,
  verifyConsentLinkToken,
} from '@/lib/consent/quote-consent';
import { verifyReviewToken } from '@/lib/review/tokens';
import { insertReviewOptOutRevocationRecord } from '@/lib/db/trusted-records';

export const dynamic = 'force-dynamic';

const OptOutPurposeSchema = z.enum(['quote_followup', 'review_invite', 'all']);
const OptOutChannelSchema = z.enum(['sms', 'whatsapp', 'email', 'web', 'all']);

const SignedOptOutSchema = z
  .object({
    token: z.string().min(16).max(2048),
    purpose: OptOutPurposeSchema.optional(),
    channel: OptOutChannelSchema.default('all'),
    reason: z.string().min(1).max(200).default('customer_opt_out_link'),
    idempotencyKey: z.string().min(1).max(128).optional(),
    contactId: z.string().uuid().optional(),
    endpoint: z.string().min(3).max(255).optional(),
  })
  .strict();

const SessionOptOutSchema = z
  .object({
    tenantId: z.string().uuid(),
    contactId: z.string().uuid().optional(),
    endpoint: z.string().min(3).max(255).optional(),
    purpose: OptOutPurposeSchema.default('quote_followup'),
    channel: OptOutChannelSchema.default('all'),
    revocationSource: z.string().min(1).max(64).default('portal_opt_out'),
    reason: z.string().min(1).max(200).default('customer_opt_out'),
    idempotencyKey: z.string().min(1).max(128).optional(),
  })
  .strict();

export async function POST(request: Request): Promise<Response> {
  const raw = await readJson(request);
  if (!raw || typeof raw !== 'object') {
    return jsonError('Invalid JSON payload', 400);
  }

  const hasToken = typeof (raw as Record<string, unknown>).token === 'string';

  if (hasToken) {
    const parsed = SignedOptOutSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonError(parsed.error.issues[0]?.message ?? 'Invalid opt-out payload', 400);
    }
    const body = parsed.data;

    const consentTokenPayload = verifyConsentLinkToken(body.token);
    if (consentTokenPayload) {
      if (body.contactId && body.contactId !== consentTokenPayload.contactId) {
        return jsonError('Forbidden: contact mismatch against signed link', 403);
      }
      if (body.channel !== 'all' && body.channel !== consentTokenPayload.channel) {
        return jsonError('Forbidden: channel mismatch against signed link', 403);
      }
      if (body.endpoint) {
        const normalized = normalizeConsentEndpoint(
          consentTokenPayload.channel,
          body.endpoint,
        );
        if (!normalized || normalized !== consentTokenPayload.normalizedEndpoint) {
          return jsonError('Forbidden: endpoint mismatch against signed link', 403);
        }
      }

      const purpose = body.purpose ?? 'quote_followup';
      try {
        if (purpose === 'review_invite' || purpose === 'all') {
          const result = await insertReviewOptOutRevocationRecord({
            tenantId: consentTokenPayload.tenantId,
            contactId: consentTokenPayload.contactId,
            endpoint: consentTokenPayload.normalizedEndpoint,
            channel: body.channel,
            purpose,
            revocationSource: 'opt_out_link',
            reason: body.reason,
            idempotencyKey: body.idempotencyKey ?? null,
          });
          return NextResponse.json({
            ok: true,
            idempotentReplay: result.idempotentReplay,
            revocation: result.revocation,
          });
        }

        const result = await revokeQuoteFollowupConsent({
          tenantId: consentTokenPayload.tenantId,
          contactId: consentTokenPayload.contactId,
          endpoint: consentTokenPayload.normalizedEndpoint,
          channel: body.channel,
          revocationSource: 'opt_out_link',
          reason: body.reason,
          idempotencyKey: body.idempotencyKey ?? null,
        });
        return NextResponse.json({
          ok: true,
          idempotentReplay: result.idempotentReplay,
          revocation: result.revocation,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Opt-out failed';
        return jsonError(message, 422);
      }
    }

    const reviewTokenPayload = verifyReviewToken(body.token);
    if (reviewTokenPayload) {
      if (body.contactId && body.contactId !== reviewTokenPayload.contactId) {
        return jsonError('Forbidden: contact mismatch against signed link', 403);
      }
      // The endpoint is resolved server-side from the contact bound to the
      // review token; a caller-supplied endpoint cannot widen the scope.
      if (body.endpoint) {
        return jsonError(
          'Forbidden: endpoint is bound to the contact in the review link and cannot be supplied',
          403,
        );
      }

      const requestedPurpose = body.purpose ?? 'review_invite';
      if (requestedPurpose === 'quote_followup') {
        return jsonError('Review link token cannot revoke quote_followup-only scope without all', 403);
      }

      try {
        const result = await insertReviewOptOutRevocationRecord({
          tenantId: reviewTokenPayload.tenantId,
          contactId: reviewTokenPayload.contactId,
          endpoint: null,
          channel: body.channel,
          purpose: requestedPurpose === 'all' ? 'all' : 'review_invite',
          revocationSource: 'review_opt_out_link',
          reason: body.reason,
          idempotencyKey: body.idempotencyKey ?? null,
        });
        return NextResponse.json({
          ok: true,
          idempotentReplay: result.idempotentReplay,
          revocation: result.revocation,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Opt-out failed';
        return jsonError(message, 422);
      }
    }

    return jsonError('Unauthorized: invalid or expired opt-out token', 401);
  }

  const session = await apiSession().catch(() => null);
  if (!session) {
    return jsonError('Unauthorized: authenticated session or signed opt-out token required', 401);
  }

  const parsed = SessionOptOutSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid opt-out payload', 400);
  }
  const body = parsed.data;
  if (!session.isAgency && !session.tenantIds.includes(body.tenantId)) {
    return jsonError('Forbidden: workspace mismatch', 403);
  }
  if (!body.contactId && !body.endpoint) {
    return jsonError('Either contactId or endpoint is required', 400);
  }

  try {
    if (body.purpose === 'review_invite' || body.purpose === 'all') {
      const result = await insertReviewOptOutRevocationRecord({
        tenantId: body.tenantId,
        contactId: body.contactId ?? null,
        endpoint: body.endpoint ?? null,
        channel: body.channel,
        purpose: body.purpose,
        revocationSource: body.revocationSource,
        reason: body.reason,
        idempotencyKey: body.idempotencyKey ?? null,
      });
      return NextResponse.json({
        ok: true,
        idempotentReplay: result.idempotentReplay,
        revocation: result.revocation,
      });
    }

    if (body.channel === 'email' || body.channel === 'web') {
      return jsonError('quote_followup opt-out supports sms, whatsapp, or all channels', 400);
    }

    const result = await revokeQuoteFollowupConsent({
      tenantId: body.tenantId,
      contactId: body.contactId ?? null,
      endpoint: body.endpoint ?? null,
      channel: body.channel,
      revocationSource: body.revocationSource,
      reason: body.reason,
      idempotencyKey: body.idempotencyKey ?? null,
    });
    return NextResponse.json({
      ok: true,
      idempotentReplay: result.idempotentReplay,
      revocation: result.revocation,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Opt-out failed';
    return jsonError(message, 422);
  }
}
