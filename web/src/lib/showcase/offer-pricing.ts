/**
 * The commercial offer, in one place.
 *
 * Canonical currency is EUR (owner decision 2026-12-18):
 *   - 450 EUR/month for the full system without Google Business Profile work.
 *   - 1.300 EUR for three months prepaid, which includes GBP management
 *     (the Manager-access invite is only sent after that payment).
 *   - 250 EUR/month for receptionist-only (same relative position as before).
 *
 * DKK is still what the database and the Danish copy use, so it is derived at
 * a fixed display rate. It is an approximation, never a second source of truth.
 */

export const OFFER_FULL_MONTHLY_EUR = 450 as const;
export const OFFER_PREPAID_3M_EUR = 1300 as const;
export const OFFER_RECEPTIONIST_ONLY_EUR = 325 as const;

/** Fixed display rate; Danish copy says "ca." because this is not a quote. */
export const EUR_TO_DKK = 7.46;

const round5 = (value: number) => Math.round(value / 5) * 5;

export const eurToDkk = (eur: number) => round5(eur * EUR_TO_DKK);

export const OFFER_FULL_MONTHLY_DKK = eurToDkk(OFFER_FULL_MONTHLY_EUR);
export const OFFER_PREPAID_3M_DKK = eurToDkk(OFFER_PREPAID_3M_EUR);
export const OFFER_RECEPTIONIST_ONLY_DKK = eurToDkk(OFFER_RECEPTIONIST_ONLY_EUR);

/** The effective monthly rate inside the prepaid bundle (1.300 / 3). */
export const OFFER_PREPAID_MONTHLY_EUR = Math.round(OFFER_PREPAID_3M_EUR / 3);

export const formatEur = (eur: number) => `${eur.toLocaleString('da-DK')} €`;
export const formatDkk = (eur: number) => `${eurToDkk(eur).toLocaleString('da-DK')} kr.`;

/** Danish copy: EUR first, the DKK approximation in brackets. */
export const offerDa = (eur: number) => `${formatEur(eur)} (ca. ${formatDkk(eur)})`;

export const APPROVED_EUR_AMOUNTS: ReadonlySet<number> = new Set([
  0,
  OFFER_FULL_MONTHLY_EUR,
  OFFER_PREPAID_3M_EUR,
  OFFER_PREPAID_MONTHLY_EUR,
  OFFER_RECEPTIONIST_ONLY_EUR,
]);

export const APPROVED_DKK_AMOUNTS: ReadonlySet<number> = new Set([
  0,
  OFFER_FULL_MONTHLY_DKK,
  OFFER_PREPAID_3M_DKK,
  OFFER_RECEPTIONIST_ONLY_DKK,
]);
