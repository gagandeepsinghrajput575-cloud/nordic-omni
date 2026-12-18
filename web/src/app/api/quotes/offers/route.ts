import { withUser } from '@/lib/db/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiMutationSession, apiSession, authorizeAuthenticatedMutation } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import {
  getContractorQuote,
  listContactMedia,
  listContractorQuotes,
  listQuoteOverrunAlerts,
} from '@/lib/db/queries';
import { summarisePhotoInspection } from '@/lib/quotes/quote-assistant';
import {
  recordPartialQuoteWork,
  completeContractorQuoteWorkRecord,
  createContractorQuoteRecord,
  createOrGetOverrunAlertRecord,
  OfferTransitionError,
  publishContractorQuoteRecord,
  updateContractorQuoteDraftRecord,
} from '@/lib/db/trusted-records';
import {
  evaluateEstimateOverrunAlert,
  validateFormalOfferPublishable,
} from '@/lib/quotes/quote-compliance';
import { signFormalOfferToken, computeFormalOfferTokenTtlSeconds } from '@/lib/quotes/offer-tokens';
import {
  buildCustomerFacingLineItems,
  detectPersonalizedPricingUsed,
  reconcileQuoteAmounts,
  resolveTraderIdentity,
} from '@/lib/quotes/offer-integrity';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CreateQuoteSchema = z
  .object({
    action: z.literal('create').default('create'),
    tenantId: z.string().uuid(),
    contactId: z.string().uuid(),
    projectId: z.string().uuid().nullable().optional(),
    sourceEstimateId: z.string().uuid().nullable().optional(),
    idempotencyKey: z.string().trim().min(1).max(200).nullable().optional(),
    quoteKind: z.enum(['reviewed_estimate', 'formal_offer']),
    tradeCategory: z.enum(['construction', 'technical_installation']).default('construction'),
    title: z.string().min(2).max(200),
    scopeSummary: z.string().min(2).max(4000),
    contractorName: z.string().max(200).optional(),
    cvrNumber: z.string().max(32).optional(),
    contractorContact: z.string().max(300).optional(),
    paymentTerms: z.string().max(400).optional(),
    personalizedPricingDisclosed: z.boolean().optional(),
    baseExVatDkk: z.number().nonnegative(),
    vatRate: z.number().min(0).max(0.5).default(0.25),
    totalIncVatDkk: z.number().nonnegative().optional(),
    lineItems: z.array(z.record(z.string(), z.unknown())).optional(),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();

const UpdateQuoteSchema = z
  .object({
    action: z.literal('update'),
    expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
    tenantId: z.string().uuid(),
    quoteId: z.string().uuid(),
    title: z.string().min(2).max(200).optional(),
    scopeSummary: z.string().min(2).max(4000).optional(),
    contractorName: z.string().max(200).optional(),
    cvrNumber: z.string().max(32).optional(),
    contractorContact: z.string().max(300).optional(),
    paymentTerms: z.string().max(400).optional(),
    personalizedPricingDisclosed: z.boolean().optional(),
    baseExVatDkk: z.number().nonnegative().optional(),
    vatRate: z.number().min(0).max(0.5).optional(),
    totalIncVatDkk: z.number().nonnegative().optional(),
    lineItems: z.array(z.record(z.string(), z.unknown())).optional(),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .strict();

const ReviewQuoteSchema = z
  .object({
    action: z.literal('review'),
    expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
    tenantId: z.string().uuid(),
    quoteId: z.string().uuid(),
  })
  .strict();

const PublishQuoteSchema = z
  .object({
    action: z.literal('publish'),
    expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
    tenantId: z.string().uuid(),
    quoteId: z.string().uuid(),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
    contractorAddress: z.string().max(300).optional(),
    contractorEmail: z.string().max(200).optional(),
    contractorPhone: z.string().max(64).optional(),
  })
  .strict();

const OverrunAlertSchema = z
  .object({
    action: z.literal('overrun_alert'),
    tenantId: z.string().uuid(),
    contactId: z.string().uuid().optional(),
    reviewedQuoteId: z.string().uuid(),
    revisedIncVatDkk: z.number().nonnegative().optional(),
    revisedExVatDkk: z.number().nonnegative().optional(),
    idempotencyKey: z.string().min(1).max(200).optional(),
  })
  .strict();

const CompleteQuoteSchema = z
  .object({
    action: z.literal('complete'),
    tenantId: z.string().uuid(),
    quoteId: z.string().uuid(),
    completedAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

const OffersPostSchema = z.discriminatedUnion('action', [
  CreateQuoteSchema,
  UpdateQuoteSchema,
  ReviewQuoteSchema,
  PublishQuoteSchema,
  OverrunAlertSchema,
  CompleteQuoteSchema,
  z.object({
    action: z.literal('progress'), tenantId: z.string().uuid(), quoteId: z.string().uuid(),
    percent: z.number().int().min(0).max(99), expectedUpdatedAt: z.string().datetime({ offset: true }),
  }).strict(),
]);

export async function GET(request: Request): Promise<Response> {
  const session = await apiSession();
  if (!session) return jsonError('Unauthorized', 401);

  const url = new URL(request.url);
  const contactId = url.searchParams.get('contactId') || '';
  const tenantId = url.searchParams.get('tenantId') || '';

  if (!UUID_RE.test(contactId)) {
    return jsonError('Valid contactId query parameter is required', 400);
  }
  if (tenantId) {
    if (!UUID_RE.test(tenantId)) return jsonError('Invalid tenantId', 400);
    if (!session.isAgency && !session.tenantIds.includes(tenantId)) {
      return jsonError('Forbidden: workspace mismatch', 403);
    }
  }

  const [quotes, overrunAlerts, media] = await Promise.all([
    listContractorQuotes(session.userId, contactId),
    listQuoteOverrunAlerts(session.userId, contactId),
    listContactMedia(session.userId, contactId, 10).catch(() => []),
  ]);

  // Read-only summaries of the stored inspections so the owner can see what
  // informed a quote. No new endpoint: this rides on the existing offer list.
  const photoInspections = media
    .map((item) => ({
      id: item.id,
      fileName: item.file_name,
      mediaKind: item.media_kind,
      summary: (summarisePhotoInspection(item.ai_inspection_json) || (item.description ?? '')).slice(0, 160),
    }))
    .filter((item) => item.summary)
    .slice(0, 5);

  return NextResponse.json({
    ok: true,
    quotes,
    overrunAlerts,
    photoInspections,
  });
}

export async function POST(request: Request): Promise<Response> {
  const session = await apiMutationSession();
  if (!session) {
    return jsonError('Unauthorized: authenticated owner or agency session required', 401);
  }

  const raw = await readJson(request);
  const normalized = typeof raw.action === 'string' ? raw : { ...raw, action: 'create' };
  const parsed = OffersPostSchema.safeParse(normalized);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid formal offer request', 400);
  }

  const body = parsed.data;
  const auth = authorizeAuthenticatedMutation(session, body.tenantId);
  if (!auth.ok) {
    return jsonError(auth.error, auth.status);
  }

  try {
    if (!session.isAgency && (body.action === 'progress' || body.action === 'complete' || body.action === 'review' || body.action === 'publish')) {
      const [access] = await withUser(session.userId, tx => tx`select public.is_tenant_owner(${body.tenantId}::uuid) as allowed`);
      if (!access?.allowed) return jsonError('Only the owner or agency can perform this offer action', 403);
    }
    if (body.action === 'progress') {
      await recordPartialQuoteWork({ ...body, userId: session.userId });
      return NextResponse.json({ ok: true });
    }
    if (body.action === 'create') {
      const expectedTotalIncVatDkk =
        Math.round(body.baseExVatDkk * (1 + body.vatRate) * 100) / 100;
      const amountCheck = reconcileQuoteAmounts({
        baseExVatDkk: body.baseExVatDkk,
        vatRate: body.vatRate,
        totalIncVatDkk: body.totalIncVatDkk ?? expectedTotalIncVatDkk,
        lineItems: body.lineItems,
      });
      if (!amountCheck.ok) {
        return NextResponse.json(
          { error: amountCheck.issues.map((issue) => issue.message).join('; '), issues: amountCheck.issues },
          { status: 400 },
        );
      }

      // Creation is not a human review: the draft must be reviewed explicitly
      // before publish, so reviewed_at stays null here.
      const personalizedPricingUsed = detectPersonalizedPricingUsed(body.lineItems);
      if (personalizedPricingUsed && body.personalizedPricingDisclosed !== true) {
        return NextResponse.json(
          {
            error:
              'Personalized automated pricing was applied to this quote and must be explicitly disclosed before it can be created (§ 8).',
            issues: [
              {
                code: 'MISSING_PERSONALIZED_PRICING_DISCLOSURE',
                message:
                  'Personalized automated pricing was applied to this quote and must be explicitly disclosed before it can be created (§ 8).',
              },
            ],
          },
          { status: 400 },
        );
      }
      const quote = await createContractorQuoteRecord({
        tenantId: body.tenantId,
        contactId: body.contactId,
        projectId: body.projectId ?? null,
        sourceEstimateId: body.sourceEstimateId ?? null,
        idempotencyKey: body.idempotencyKey ?? null,
        quoteKind: body.quoteKind,
        tradeCategory: body.tradeCategory,
        title: body.title,
        scopeSummary: body.scopeSummary,
        contractorName: body.contractorName,
        cvrNumber: body.cvrNumber,
        contractorContact: body.contractorContact,
        paymentTerms: body.paymentTerms,
        personalizedPricingDisclosed: body.personalizedPricingDisclosed,
        baseExVatDkk: body.baseExVatDkk,
        vatRate: body.vatRate,
        totalIncVatDkk: body.totalIncVatDkk,
        // Store only reconciled, customer-facing lines (no internal COGS
        // labels) so the frozen acceptance snapshot is clean from the start.
        lineItems: body.lineItems
          ? buildCustomerFacingLineItems(
              body.lineItems,
              body.totalIncVatDkk ?? expectedTotalIncVatDkk,
              body.vatRate,
            )
          : undefined,
        reviewedByUserId: null,
        expiresAt: body.expiresAt ?? null,
      });
      const idempotentReplay = Boolean(quote.idempotentReplay);
      return NextResponse.json(
        { ok: true, quote, idempotentReplay },
        { status: idempotentReplay ? 200 : 201 },
      );
    }

    if (body.action === 'update') {
      const updated = await updateContractorQuoteDraftRecord({
        expectedUpdatedAt: body.expectedUpdatedAt,
        tenantId: body.tenantId,
        quoteId: body.quoteId,
        reviewedByUserId: session.userId,
        title: body.title,
        scopeSummary: body.scopeSummary,
        contractorName: body.contractorName,
        cvrNumber: body.cvrNumber,
        contractorContact: body.contractorContact,
        paymentTerms: body.paymentTerms,
        personalizedPricingDisclosed: body.personalizedPricingDisclosed,
        baseExVatDkk: body.baseExVatDkk,
        vatRate: body.vatRate,
        totalIncVatDkk: body.totalIncVatDkk,
        lineItems: body.lineItems,
        expiresAt: body.expiresAt,
      });
      return NextResponse.json({ ok: true, quote: updated });
    }

    if (body.action === 'review') {
      const existing = await getContractorQuote(session.userId, body.quoteId);
      if (!existing || existing.tenant_id !== body.tenantId) {
        return jsonError('Contractor quote not found in this workspace', 404);
      }
      // An explicit human review step: records reviewer + timestamp without
      // changing any commercial content. Publish requires this to have happened.
      const reviewed = await updateContractorQuoteDraftRecord({
        reviewOnly: true,
        expectedUpdatedAt: body.expectedUpdatedAt ?? new Date(existing.updated_at).toISOString(),
        tenantId: body.tenantId,
        quoteId: body.quoteId,
        reviewedByUserId: session.userId,
      });
      return NextResponse.json({ ok: true, quote: reviewed });
    }

    if (body.action === 'publish') {
      const existing = await getContractorQuote(session.userId, body.quoteId);
      if (!existing || existing.tenant_id !== body.tenantId) {
        return jsonError('Contractor quote not found in this workspace', 404);
      }
      if (body.expectedUpdatedAt && Date.parse(body.expectedUpdatedAt) !== new Date(existing.updated_at).getTime()) {
        return jsonError('Quote changed. Refresh before publishing.', 409);
      }
      // Never self-certify the human review at publish time: the review must be
      // recorded by a separate, earlier action.
      if (!existing.reviewed_at || !existing.reviewed_by_user_id) {
        return NextResponse.json(
          {
            error:
              'Authenticated contractor review (reviewer + timestamp) is required before publishing.',
            issues: [
              {
                code: 'MISSING_HUMAN_REVIEW',
                message:
                  'Authenticated contractor review (reviewer + timestamp) is required before publishing.',
              },
            ],
          },
          { status: 409 },
        );
      }

      let resolvedContractorContact: string | null = null;
      if (existing.quote_kind === 'formal_offer') {
        const trader = resolveTraderIdentity({
          contact: existing.contractor_contact,
          explicitAddress: body.contractorAddress,
        });
        const resolvedEmail = body.contractorEmail?.trim() || trader.email || '';
        const resolvedPhone = body.contractorPhone?.trim() || trader.phone || '';
        const resolvedAddress = trader.address;

        const amountCheck = reconcileQuoteAmounts({
          baseExVatDkk: existing.base_ex_vat_dkk,
          vatRate: existing.vat_rate,
          totalIncVatDkk: existing.total_inc_vat_dkk,
          lineItems: existing.line_items_json,
        });
        const personalizedPricingUsed = detectPersonalizedPricingUsed(
          existing.line_items_json,
        );

        const validation = validateFormalOfferPublishable({
          id: existing.id,
          tenantId: existing.tenant_id,
          contactId: existing.contact_id,
          versionNumber: existing.version_number,
          quoteKind: 'formal_offer',
          status: existing.status,
          tradeCategory: existing.trade_category,
          title: existing.title,
          scopeSummary: existing.scope_summary,
          contractorName: existing.contractor_name,
          cvrNumber: existing.cvr_number,
          contractorAddress: resolvedAddress ?? '',
          contractorEmail: resolvedEmail,
          contractorPhone: resolvedPhone,
          paymentTerms: existing.payment_terms,
          personalizedPricingUsed,
          personalizedPricingDisclosed: existing.personalized_pricing_disclosed,
          totalIncVatDkk: existing.total_inc_vat_dkk,
          vatRate: existing.vat_rate,
          lineItems: buildCustomerFacingLineItems(
            existing.line_items_json,
            existing.total_inc_vat_dkk,
            existing.vat_rate,
          ),
          reviewedByUserId: existing.reviewed_by_user_id,
          reviewedAt: existing.reviewed_at,
          publishedAt: existing.published_at,
          expiresAt: body.expiresAt ?? existing.expires_at,
        });
        const issues = [...validation.issues, ...amountCheck.issues];
        const effectiveExpiresAt = body.expiresAt ?? existing.expires_at;
        if (effectiveExpiresAt && Date.parse(effectiveExpiresAt) <= Date.now()) {
          issues.push({
            code: 'OFFER_EXPIRED',
            message: 'Offer validity deadline has already passed; set a future expiresAt before publishing.',
          });
        }
        if (trader.rejectedAddress) {
          issues.push({
            code: 'INVALID_TRADER_ADDRESS',
            message: `"${trader.rejectedAddress}" is not a valid § 8 trader address; provide a street, house number and postal code.`,
          });
        }
        if (issues.length > 0) {
          return NextResponse.json(
            {
              error: issues.map((i) => i.message).join('; '),
              issues,
            },
            { status: 400 },
          );
        }

        if (body.contractorEmail || body.contractorPhone || body.contractorAddress) {
          resolvedContractorContact = [
            resolvedEmail,
            resolvedPhone,
            resolvedAddress || '',
          ]
            .filter(Boolean)
            .join(' · ');
        }
      }

      const published = await publishContractorQuoteRecord({
        expectedUpdatedAt: new Date(existing.updated_at).toISOString(),
        tenantId: body.tenantId,
        quoteId: body.quoteId,
        reviewedByUserId: existing.reviewed_by_user_id,
        expiresAt: body.expiresAt ?? null,
        contractorContact: resolvedContractorContact,
      });

      if (published.quote_kind !== 'formal_offer') {
        return NextResponse.json({ ok: true, quote: published, token: null, offerUrl: null });
      }
      const token = signFormalOfferToken(
        {
          tenantId: published.tenant_id,
          contactId: published.contact_id,
          quoteId: published.id,
          versionNumber: published.version_number,
        },
        computeFormalOfferTokenTtlSeconds(published.expires_at),
      );
      const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin;
      const offerUrl = `${origin}/offer/${token}`;

      return NextResponse.json({
        ok: true,
        quote: published,
        token,
        offerUrl,
      });
    }

    if (body.action === 'overrun_alert') {
      const result = await createOrGetOverrunAlertRecord({
        tenantId: body.tenantId,
        contactId: body.contactId,
        reviewedQuoteId: body.reviewedQuoteId,
        revisedIncVatDkk: body.revisedIncVatDkk,
        revisedExVatDkk: body.revisedExVatDkk,
        idempotencyKey: body.idempotencyKey,
      });

      const evaluation = evaluateEstimateOverrunAlert(
        result.baselineIncVatDkk,
        result.revisedIncVatDkk,
        {
          reviewedQuoteId: body.reviewedQuoteId,
          reviewedVersion: result.reviewedVersion,
        },
      );

      return NextResponse.json(
        {
          ok: true,
          ...result,
          // `overrunPct` from the record is a percentage (15 = +15 %) kept for
          // API compatibility; `overrunPctRatio` is the documented ratio (0.15).
          overrunPctRatio: evaluation.overrunPct,
          warningMessageDa: evaluation.warningMessageDa,
          warningMessageEn: evaluation.warningMessageEn,
          legalBasis: evaluation.legalBasis,
        },
        { status: result.triggered && !result.idempotentReplay ? 201 : 200 },
      );
    }

    const completed = await completeContractorQuoteWorkRecord({
      tenantId: body.tenantId,
      quoteId: body.quoteId,
      completedAt: body.completedAt,
    });
    return NextResponse.json({ ok: true, quote: completed });
  } catch (err: unknown) {
    if (err instanceof OfferTransitionError) {
      return jsonError(err.message, err.statusCode);
    }
    const message = err instanceof Error ? err.message : 'Formal offer operation failed';
    return jsonError(message, 422);
  }
}
