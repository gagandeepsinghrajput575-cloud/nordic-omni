import type { AcceptedOfferSnapshot } from '../db/trusted-records';
import { buildCustomerFacingLineItems, detectPersonalizedPricingUsed, resolveTraderIdentity } from './offer-integrity';
import { buildFormalOfferConfirmationArtifact, FORMAL_OFFER_ACCEPT_CTA_LABEL, type TradeCategory } from './quote-compliance';

function toOptionalIsoString(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

export function splitContactChannels(contactStr: string, fallbackEmail: string, fallbackPhone: string) {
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

export function buildConfirmationFromFrozenSnapshot(
  snapshot: AcceptedOfferSnapshot,
  fallbackOwnerEmail: string,
  fallbackOwnerPhone: string,
) {
  const { address, email, phone } = splitContactChannels(
    snapshot.contractorContact,
    snapshot.confirmationEmail ?? fallbackOwnerEmail,
    snapshot.confirmationPhone ?? fallbackOwnerPhone,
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
      personalizedPricingUsed: detectPersonalizedPricingUsed(snapshot.lineItems),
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
    acceptedAtIso: snapshot.acceptedAt,
    deferReceiptDeadline: snapshot.snapshotVersion >= 3,
    durableDeliveredAtIso: snapshot.durableConfirmationDeliveredAtIso,
  });
}

