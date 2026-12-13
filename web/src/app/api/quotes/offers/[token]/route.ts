import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/auth/session';
import { canUseCustomerLink } from '@/lib/auth/customer-links';
import { jsonError, readJson } from '@/lib/api-utils';
import { verifyFormalOfferToken } from '@/lib/quotes/offer-tokens';
import {
  acceptContractorQuoteRecord,
  getPublicFormalOfferByTokenRecord,
  OfferTransitionError,
  recordCustomerWithdrawalRecord,
  type AcceptedOfferSnapshot,
} from '@/lib/db/trusted-records';
import {
  buildFormalOfferConfirmationArtifact,
  buildWithdrawalNoticeAndModelFormDa,
  evaluateWithdrawalEligibility,
  FORMAL_OFFER_ACCEPT_CTA_LABEL,
  getTradeComplaintBodies,
  type TradeCategory,
} from '@/lib/quotes/quote-compliance';
import {
  buildCustomerFacingLineItems,
  reconcileQuoteAmounts,
  resolveTraderIdentity,
} from '@/lib/quotes/offer-integrity';

export const dynamic = 'force-dynamic';

const OfferCustomerActionSchema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('accept').default('accept'),
      ctaLabel: z.string().min(1),
      expectedVersionNumber: z.number().int().positive().optional(),
      expectedTotalIncVatDkk: z.number().nonnegative().optional(),
      earlyStartRequested: z.boolean().default(false),
      earlyStartAcknowledged: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      action: z.literal('withdraw'),
    })
    .strict(),
]);

function toIsoString(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toOptionalIsoString(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function splitContactChannels(contactStr: string, fallbackEmail: string, fallbackPhone: string) {
  const trader = resolveTraderIdentity({
    contact: contactStr,
    fallbackEmail,
    fallbackPhone,
  });
  return {
    address: trader.address,
    email: trader.email || 'kontakt@virksomhed.dk',
    phone: trader.phone || '00000000',
  };
}

function buildConfirmationFromFrozenSnapshot(
  snapshot: AcceptedOfferSnapshot,
  fallbackOwnerEmail: string,
  fallbackOwnerPhone: string,
  canonicalSnapshotSha256?: string | null,
) {
  const { address, email, phone } = splitContactChannels(
    snapshot.contractorContact,
    fallbackOwnerEmail,
    fallbackOwnerPhone,
  );
  const tradeCategory: TradeCategory =
    snapshot.tradeCategory === 'technical_installation' ? 'technical_installation' : 'construction';

  const lineItems = buildCustomerFacingLineItems(
    snapshot.lineItems,
    snapshot.totalIncVatDkk,
    snapshot.vatRate,
  );

  return buildFormalOfferConfirmationArtifact({
    offer: {
      id: snapshot.quoteId,
      tenantId: snapshot.tenantId,
      contactId: snapshot.contactId,
      versionNumber: snapshot.versionNumber,
      quoteKind: 'formal_offer',
      status: 'published',
      tradeCategory,
      title: snapshot.title,
      scopeSummary: snapshot.scopeSummary,
      contractorName: snapshot.contractorName,
      cvrNumber: snapshot.cvrNumber,
      contractorAddress: address || 'Adresse ikke oplyst',
      contractorEmail: email,
      contractorPhone: phone,
      paymentTerms: snapshot.paymentTerms,
      personalizedPricingUsed: snapshot.personalizedPricingDisclosed,
      personalizedPricingDisclosed: snapshot.personalizedPricingDisclosed,
      totalIncVatDkk: snapshot.totalIncVatDkk,
      vatRate: snapshot.vatRate,
      lineItems,
      reviewedByUserId: snapshot.reviewedByUserId,
      reviewedAt: toOptionalIsoString(snapshot.reviewedAt),
      publishedAt: toOptionalIsoString(snapshot.publishedAt),
      expiresAt: toOptionalIsoString(snapshot.expiresAt),
    },
    ctaLabel: snapshot.acceptedCtaLabel || FORMAL_OFFER_ACCEPT_CTA_LABEL,
    earlyStartRequested: snapshot.earlyStartRequested,
    earlyStartAcknowledged: snapshot.earlyStartAcknowledged,
    acceptedAtIso: toIsoString(snapshot.acceptedAt),
    durableDeliveredAtIso: toIsoString(snapshot.acceptedAt),
    overrideSha256: canonicalSnapshotSha256 ?? undefined,
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  const verified = verifyFormalOfferToken(token);
  if (!verified) {
    return jsonError('Invalid or expired formal offer link', 403);
  }

  if (!canUseCustomerLink(await getSession(), verified.tenantId)) {
    return jsonError('Forbidden', 403);
  }

  const offer = await getPublicFormalOfferByTokenRecord({
    tenantId: verified.tenantId,
    contactId: verified.contactId,
    quoteId: verified.quoteId,
    versionNumber: verified.versionNumber,
  });

  if (!offer) {
    return jsonError('Formal offer not found', 404);
  }

  const url = new URL(request.url);
  const format = url.searchParams.get('format');

  if (format === 'html' || format === 'pdf') {
    if (!offer.accepted_snapshot_json || !offer.accepted_at) {
      return jsonError('Durable confirmation is only available after offer acceptance', 409);
    }
    const artifact = buildConfirmationFromFrozenSnapshot(
      offer.accepted_snapshot_json,
      offer.owner_email,
      offer.owner_phone,
      offer.accepted_artifact_sha256,
    );
    const snapshotSha256 = offer.accepted_artifact_sha256 || artifact.sha256;

    if (format === 'html') {
      const htmlSha256 = createHash('sha256').update(artifact.html, 'utf8').digest('hex');
      return new Response(artifact.html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Disposition': `attachment; filename="ordrebekraeftelse-${offer.id}-v${offer.version_number}.html"`,
          'X-Artifact-Sha256': htmlSha256,
          'X-Snapshot-Sha256': snapshotSha256,
          'Cache-Control': 'no-store',
        },
      });
    }

    const pdfSha256 = createHash('sha256').update(artifact.pdfBytes).digest('hex');
    return new Response(new Uint8Array(artifact.pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="ordrebekraeftelse-${offer.id}-v${offer.version_number}.pdf"`,
        'X-Artifact-Sha256': pdfSha256,
        'X-Snapshot-Sha256': snapshotSha256,
        'Cache-Control': 'no-store',
      },
    });
  }

  const complaintBodies = getTradeComplaintBodies(offer.trade_category);
  const { address, email, phone } = splitContactChannels(
    offer.contractor_contact,
    offer.owner_email,
    offer.owner_phone,
  );

  // The withdrawal clock only starts at acceptance. Before that we must not
  // present the publication date as an "aftaleindgåelse" date.
  const acceptedAtIso = offer.accepted_at ? toIsoString(offer.accepted_at) : null;
  const withdrawal = acceptedAtIso
    ? (() => {
        const evaluation = evaluateWithdrawalEligibility({
          acceptedAtIso,
          durableConfirmationDeliveredAtIso: acceptedAtIso,
          withdrawnAtIso: offer.withdrawn_at ? toIsoString(offer.withdrawn_at) : null,
          completedAtIso: offer.completed_at ? toIsoString(offer.completed_at) : null,
          earlyStartRequested: offer.early_start_requested,
          earlyStartAcknowledged: offer.early_start_acknowledged,
          totalIncVatDkk: offer.total_inc_vat_dkk,
        });
        return buildWithdrawalNoticeAndModelFormDa({
          contractorName: offer.contractor_name,
          cvrNumber: offer.cvr_number,
          contractorAddress: address || 'Adresse ikke oplyst',
          contractorEmail: email,
          contractorPhone: phone,
          title: offer.title,
          acceptedAtIso,
          deadlineIso: evaluation.effectiveDeadlineIso,
          earlyStartRequested: offer.early_start_requested,
          earlyStartAcknowledged: offer.early_start_acknowledged,
        });
      })()
    : buildWithdrawalNoticeAndModelFormDa({
        contractorName: offer.contractor_name,
        cvrNumber: offer.cvr_number,
        contractorAddress: address || 'Adresse ikke oplyst',
        contractorEmail: email,
        contractorPhone: phone,
        title: offer.title,
        acceptedAtIso: null,
        deadlineIso: null,
        earlyStartRequested: offer.early_start_requested,
        earlyStartAcknowledged: offer.early_start_acknowledged,
      });

  const isExpired = Boolean(
    offer.expires_at && Date.parse(toIsoString(offer.expires_at)) <= Date.now(),
  );

  return NextResponse.json({
    ok: true,
    offer: {
      ...offer,
      line_items_json: buildCustomerFacingLineItems(
        offer.line_items_json,
        offer.total_inc_vat_dkk,
        offer.vat_rate,
      ),
    },
    isExpired,
    trader: { address: address ?? null, email, phone },
    acceptCtaLabel: FORMAL_OFFER_ACCEPT_CTA_LABEL,
    complaintBodies,
    withdrawal,
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  const verified = verifyFormalOfferToken(token);
  if (!verified) {
    return jsonError('Invalid or expired formal offer link', 403);
  }

  if (!canUseCustomerLink(await getSession(), verified.tenantId)) {
    return jsonError('Forbidden', 403);
  }

  const raw = await readJson(request);
  const normalized = typeof raw.action === 'string' ? raw : { ...raw, action: 'accept' };
  const parsed = OfferCustomerActionSchema.safeParse(normalized);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid offer action payload', 400);
  }

  const body = parsed.data;

  try {
    if (body.action === 'withdraw') {
      // Always stamp server time for customer withdrawals (never trust client-supplied withdrawnAt).
      const withdrawn = await recordCustomerWithdrawalRecord({
        tenantId: verified.tenantId,
        quoteId: verified.quoteId,
        contactId: verified.contactId,
      });
      return NextResponse.json({ ok: true, quote: withdrawn });
    }

    if (
      body.expectedVersionNumber !== undefined &&
      body.expectedVersionNumber !== verified.versionNumber
    ) {
      return jsonError('Offer version mismatch: stale offer authorization', 409);
    }

    const existing = await getPublicFormalOfferByTokenRecord({
      tenantId: verified.tenantId,
      contactId: verified.contactId,
      quoteId: verified.quoteId,
      versionNumber: verified.versionNumber,
    });
    if (!existing) {
      return jsonError('Formal offer not found', 404);
    }
    const amountCheck = reconcileQuoteAmounts({
      baseExVatDkk: existing.base_ex_vat_dkk,
      vatRate: existing.vat_rate,
      totalIncVatDkk: existing.total_inc_vat_dkk,
      lineItems: existing.line_items_json,
    });
    if (!amountCheck.ok) {
      return jsonError(
        `Offer amounts do not reconcile and cannot be accepted: ${amountCheck.issues.map((issue) => issue.message).join('; ')}`,
        409,
      );
    }
    if (
      body.expectedTotalIncVatDkk !== undefined &&
      Math.abs(body.expectedTotalIncVatDkk - existing.total_inc_vat_dkk) > 0.01
    ) {
      return jsonError('Offer total mismatch against reviewed offer version', 409);
    }

    const accepted = await acceptContractorQuoteRecord({
      tenantId: verified.tenantId,
      contactId: verified.contactId,
      quoteId: verified.quoteId,
      expectedVersionNumber: verified.versionNumber,
      acceptedCtaLabel: body.ctaLabel,
      earlyStartRequested: body.earlyStartRequested,
      earlyStartAcknowledged: body.earlyStartAcknowledged,
    });

    return NextResponse.json({
      ok: true,
      quote: accepted,
      sha256: accepted.accepted_artifact_sha256,
      confirmationHtmlUrl: `/api/quotes/offers/${token}?format=html`,
      confirmationPdfUrl: `/api/quotes/offers/${token}?format=pdf`,
    });
  } catch (err: unknown) {
    if (err instanceof OfferTransitionError) {
      return jsonError(err.message, err.statusCode);
    }
    const message = err instanceof Error ? err.message : 'Offer action failed';
    return jsonError(message, 422);
  }
}
