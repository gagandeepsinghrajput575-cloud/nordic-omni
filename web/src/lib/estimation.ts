import { parseDkk } from './quotes/parse-dkk';
import type { z } from 'zod';
import { PricingItemSchema } from '@/contracts/schemas';

/** Catalog-grounded estimates. The model may choose the item, never the amount. */
export type CatalogItem = z.infer<typeof PricingItemSchema>;

export interface Estimate {
  catalogItemId: string;
  service: string;
  minimum: number;
  maximum: number;
  midpoint: number;
  squareMeters: number | null;
  vatIncluded: boolean;
}

export class EstimateError extends Error {}

function positiveNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function legacyNumber(token: string): number | null {
  const value = parseDkk(token);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const LEGACY_NUMBER = String.raw`\d+(?:[.,]\d+)*`;
const LEGACY_BRACKET = new RegExp(
  String.raw`typisk\s+(${LEGACY_NUMBER})\s*-\s*(${LEGACY_NUMBER})`,
  'i',
);

function legacyBracket(unit: string): [number, number] | null {
  const match = LEGACY_BRACKET.exec(unit);
  if (!match) return null;
  const low = legacyNumber(match[1]);
  const high = legacyNumber(match[2]);
  return low !== null && high !== null && low <= high ? [low, high] : null;
}

export function inferVatIncluded(item: CatalogItem): boolean {
  if (typeof item.vat_included === 'boolean') return item.vat_included;
  if (/ekskl\.?\s*moms/i.test(item.unit) && !/inkl\.?\s*moms/i.test(item.unit)) {
    return false;
  }
  // Canonical default (owner decision 2026-12-13): catalog prices are consumer
  // prices, so an unlabeled item is already VAT-included. This matches the chat
  // prompt and the Python estimator; the card must not add 25% a second time.
  return true;
}

export function calculateEstimate(
  catalog: readonly CatalogItem[],
  catalogItemId: string,
  squareMeters: unknown,
): Estimate {
  const candidate = catalog.find((entry) => entry?.id === catalogItemId);
  const parsed = PricingItemSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new EstimateError('This project type is not configured for a valid estimate.');
  }
  const item = parsed.data;
  if (typeof item.vat_included !== 'boolean' && /ekskl\.?\s*moms/i.test(item.unit) && /inkl\.?\s*moms/i.test(item.unit)) {
    throw new EstimateError('Conflicting VAT labels. Confirm the VAT basis.');
  }

  let low = positiveNumber(item.estimate_min_dkk);
  let high = positiveNumber(item.estimate_max_dkk);
  if (low === null || high === null) {
    const legacy = legacyBracket(item.unit);
    if (legacy) [low, high] = legacy;
  }
  if (low === null || high === null) {
    throw new EstimateError('No valid estimate bracket is configured for this project.');
  }

  const inferredModel =
    /kvadratmeter|m²/i.test(item.unit)
      ? 'per_square_meter'
      : /pr\.?\s*time|timetakst|\bhour\b/i.test(item.unit)
        ? 'per_hour'
        : /udrykningsgebyr|call-out|udrykning/i.test(item.unit)
          ? 'callout'
          : 'fixed';
  const model = item.estimate_model ?? inferredModel;

  let scope: number | null = null;
  if (squareMeters !== null && squareMeters !== undefined) {
    scope = positiveNumber(squareMeters);
    if (scope === null || scope > 100_000) {
      throw new EstimateError('Square meters must be a positive, realistic number.');
    }
  }

  if (model === 'per_square_meter') {
    if (scope === null) throw new EstimateError('Square meters are required for this estimate.');
    low *= scope;
    high *= scope;
    if (!Number.isFinite(low) || !Number.isFinite(high)) {
      throw new EstimateError('The estimate exceeds the supported numeric range.');
    }
  } else if (model === 'per_hour') {
    if (scope === null) throw new EstimateError('Explicit hours are required for hourly estimates.');
    const hours = scope;
    low *= hours;
    high *= hours;
    scope = null; // Hours must never be persisted as square metres.
    if (!Number.isFinite(low) || !Number.isFinite(high)) {
      throw new EstimateError('The estimate exceeds the supported numeric range.');
    }
  } else {
    // Scope can be useful dialogue context, but is not part of a fixed/callout price.
    scope = null;
  }

  return {
    catalogItemId,
    service: item.service,
    minimum: low,
    maximum: high,
    midpoint: Math.round((low + high) / 2),
    squareMeters: scope,
    vatIncluded: inferVatIncluded(item),
  };
}

export function explicitHours(text: string): number | null {
  const matches = [...text.matchAll(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*(?:hours?|hrs?|timer?)\b/gi)];
  if (matches.length !== 1 || /\d\s*(?:-|–|to|til)\s*\d+\s*(?:hours?|hrs?|timer?)\b/i.test(text)) return null;
  const n = Number(matches[0][1].replace(',', '.'));
  return n > 0 && n <= 100000 ? n : null;
}

export function legacyQuantity(item: CatalogItem | undefined, area: number | null | undefined, text: string) {
  const hourly = item?.estimate_model === 'per_hour' || (!item?.estimate_model && /pr\.?\s*time|timetakst|\bhour\b/i.test(item?.unit ?? ''));
  return hourly ? explicitHours(text) : area;
}
