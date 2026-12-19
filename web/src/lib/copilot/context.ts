/**
 * Builds the co-pilot's grounded context from real rows.
 *
 * This is the only place where the co-pilot learns anything, and it deliberately
 * imports nothing but RLS-scoped readers. If a read fails, the corresponding
 * fact becomes `null` — the engine then says "I can't read that" rather than
 * treating a failure as zero. Silently turning an outage into "0 calls" would be
 * a factual lie dressed as data.
 */

import {
  getTenantFacts,
  getTenantOverview,
  listContractorQuotes,
  listOpenEscalations,
} from '@/lib/db/queries';
import type { CopilotContext, GroundedCatalogItem } from '@/lib/copilot/engine';
import { formatRateCardForAi, parseRateCard, servicePrice } from '@/lib/pricing/rate-card';

function toCatalog(
  rows: ReadonlyArray<{ id: string; service: string; price_dkk?: number | null; unit?: string | null }> | null | undefined,
): GroundedCatalogItem[] {
  if (!rows) return [];
  return rows.map((row) => ({
    id: row.id,
    service: row.service,
    price_dkk: typeof row.price_dkk === 'number' ? row.price_dkk : 0,
    unit: row.unit ?? 'fast pris',
  }));
}

/** Resolve a number, or null when the read itself failed. */
function nullable(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * The co-pilot context plus the authoritative, formatted rate card. The extra
 * field is additive: every consumer typed against `CopilotContext` still works,
 * and prompt assembly can cite the same structured numbers as the other AIs
 * instead of free text.
 */
export type CopilotContextWithRateCard = CopilotContext & { rateCard: string };

export async function buildCopilotContext(
  userId: string,
  tenantId: string,
  language: 'da-DK' | 'en-US',
): Promise<CopilotContextWithRateCard | null> {
  const tenant = await getTenantFacts(userId, tenantId);
  if (!tenant) return null;

  const [overview, escalations] = await Promise.all([
    getTenantOverview(userId, tenantId).catch(() => null),
    listOpenEscalations(userId, tenantId, 50).catch(() => null),
  ]);

  const hours = tenant.business_hours ?? null;
  const hourlyRateDkk =
    (tenant as { hourly_rate_dkk?: number | null }).hourly_rate_dkk ?? null;
  const rateCard = parseRateCard(tenant.pricing_catalog, hourlyRateDkk);
  const rateCardText = formatRateCardForAi(rateCard, language === 'da-DK' ? 'da' : 'en');
  // The rate card is authoritative: when it knows a service's price, that price
  // replaces the raw catalog value the co-pilot would otherwise quote.
  const catalog = toCatalog(tenant.pricing_catalog).map((row) => {
    const authoritative = servicePrice(rateCard, row.id) ?? servicePrice(rateCard, row.service);
    return authoritative === null ? row : { ...row, price_dkk: authoritative };
  });
  const normalizedHours: CopilotContext['businessHours'] = hours
    ? Object.fromEntries(
        Object.entries(hours).map(([day, value]) => [
          day,
          { open: value.open, close: value.close, closed: value.closed },
        ]),
      )
    : null;

  return {
    tenantId,
    tenantName: tenant.name,
    ownerName: tenant.owner_name,
    language,
    metrics: {
      contacts: nullable(overview?.contacts),
      calls: nullable(overview?.calls),
      booked: nullable(overview?.booked),
      messages: nullable(overview?.messages),
      pipelineDkk: nullable(overview?.pipeline_dkk),
      openEscalations: escalations ? escalations.length : null,
    },
    catalog,
    businessHours: normalizedHours,
    ownerPhone: tenant.owner_phone ?? null,
    ownerEmail: tenant.owner_email ?? null,
    activeBroadcast: tenant.active_broadcast_message ?? null,
    rateCard: rateCardText,
  };
}

// -----------------------------------------------------------------------------
// Quote / estimate acceptance state
// -----------------------------------------------------------------------------

/**
 * The lifecycle facts a co-pilot needs to answer "did the customer accept the
 * offer?" truthfully. `accepted_at` is kept even when the quote was withdrawn
 * afterwards: a withdrawal is a later event, not a reason to deny that the
 * acceptance happened.
 */
export interface ContactQuoteState {
  id: string;
  versionNumber: number;
  quoteKind: string;
  status: string;
  title: string;
  totalIncVatDkk: number | null;
  acceptedAt: string | null;
  withdrawnAt: string | null;
  withdrawalStatus: string;
  completedAt: string | null;
  updatedAt: string | null;
}

export interface QuoteStateSource {
  id: string;
  version_number: number;
  quote_kind: string;
  status: string;
  title: string;
  total_inc_vat_dkk: number | null;
  accepted_at: string | null;
  withdrawn_at: string | null;
  withdrawal_status: string;
  completed_at: string | null;
  updated_at: string | null;
}

export function toContactQuoteState(rows: ReadonlyArray<QuoteStateSource>): ContactQuoteState[] {
  return rows.map((row) => ({
    id: String(row.id),
    versionNumber: Number(row.version_number ?? 0),
    quoteKind: String(row.quote_kind ?? ''),
    status: String(row.status ?? ''),
    title: String(row.title ?? ''),
    totalIncVatDkk:
      row.total_inc_vat_dkk === null || row.total_inc_vat_dkk === undefined
        ? null
        : Number(row.total_inc_vat_dkk),
    acceptedAt: row.accepted_at ?? null,
    withdrawnAt: row.withdrawn_at ?? null,
    withdrawalStatus: String(row.withdrawal_status ?? 'none'),
    completedAt: row.completed_at ?? null,
    updatedAt: row.updated_at ?? null,
  }));
}

/**
 * Reads every contractor quote for one contact through the RLS-scoped user
 * connection. Returns `null` when the read itself failed, so the caller says
 * "I cannot read that" instead of falsely reporting "no quotes".
 */
export async function loadContactQuoteState(
  userId: string,
  tenantId: string,
  contactId: string,
): Promise<ContactQuoteState[] | null> {
  try {
    const rows = await listContractorQuotes(userId, contactId, 20);
    return toContactQuoteState(rows.filter((row) => row.tenant_id === tenantId));
  } catch {
    return null;
  }
}

/**
 * Renders quote state as prompt facts. Never says "no quotes" when the read
 * failed, and never hides an accepted_at behind a later withdrawal.
 */
export function formatQuoteStateForPrompt(
  quotes: readonly ContactQuoteState[] | null,
  language: 'da-DK' | 'en-US' = 'da-DK',
): string {
  const da = language === 'da-DK';
  if (quotes === null) {
    return da
      ? 'Tilbudsstatus kunne IKKE læses lige nu. Sig det ærligt; antag ikke at der ikke findes tilbud.'
      : 'Quote state could NOT be read right now. Say so honestly; do not assume no quotes exist.';
  }
  if (quotes.length === 0) {
    return da
      ? 'Der findes ingen registrerede tilbud til denne kunde (læsningen lykkedes).'
      : 'No contractor quotes are on file for this customer (the read succeeded).';
  }
  const lines = quotes.map((quote) => {
    const amount =
      quote.totalIncVatDkk === null
        ? da
          ? 'beløb ukendt'
          : 'amount unknown'
        : `${Math.round(quote.totalIncVatDkk).toLocaleString('da-DK')} DKK`;
    const parts = [
      `v${quote.versionNumber}`,
      quote.quoteKind || 'quote',
      `status=${quote.status || 'unknown'}`,
      quote.title ? `"${quote.title}"` : '',
      amount,
      quote.acceptedAt ? `accepted_at=${quote.acceptedAt}` : 'accepted_at=null',
      quote.withdrawnAt ? `withdrawn_at=${quote.withdrawnAt}` : '',
      quote.withdrawalStatus && quote.withdrawalStatus !== 'none'
        ? `withdrawal_status=${quote.withdrawalStatus}`
        : '',
      quote.completedAt ? `completed_at=${quote.completedAt}` : '',
    ].filter(Boolean);
    return `- ${parts.join('; ')}${quote.acceptedAt ? (da ? ' (kunden accepterede; en senere tilbagetrækning ophæver ikke, at accepten skete)' : ' (customer accepted; a later withdrawal does not erase that the acceptance happened)') : ''}`;
  });
  return [
    da
      ? 'TILBUDS- OG ACCEPTSTATUS (autoritativ, fra contractor_quotes):'
      : 'QUOTE AND ACCEPTANCE STATE (authoritative, from contractor_quotes):',
    ...lines,
  ].join('\n');
}
