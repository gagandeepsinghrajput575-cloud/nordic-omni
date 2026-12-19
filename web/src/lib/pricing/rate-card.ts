/**
 * The workspace rate card: one structured view over `tenants.pricing_catalog`.
 *
 * Why a view and not a new storage shape: four readers already assume the
 * catalog is a flat JSON array (the voice receptionist prompt, the web chat,
 * the demo widget and the settings UI). Adding fields to an item is harmless;
 * reshaping the top level silently drops prices. So the canonical numbers stay
 * in the existing array, and every AI reads them through this module.
 *
 * The hourly rate is a catalog item ("Timetakst"), not its own column - there
 * is no `tenants.hourly_rate_dkk` in this codebase. The optional second
 * argument exists for callers that may have one in the future.
 */

export interface RateCardService {
  id: string;
  name: string;
  priceDkk: number | null;
  minDkk: number | null;
  maxDkk: number | null;
  unit: string;
}

export interface RateCard {
  currency: 'DKK';
  vatIncluded: boolean | null;
  hourlyRateDkk: number | null;
  calloutFeeDkk: number | null;
  minimumHours: number | null;
  afterHoursMultiplier: number | null;
  materialMarkupPct: number | null;
  services: RateCardService[];
  source: 'catalog' | 'mixed' | 'empty';
}

type CatalogEntry = Record<string, unknown>;

const HOURLY_RE = /timepris|timetakst|time\s*takst|hourly|pr\.?\s*time|per\s*hour|i\s*timen/i;
const CALLOUT_RE = /fremk[øo]rsel|udk[øo]rsel|k[øo]rsel|bes[øo]gsgebyr|call[\s-]?out|driving|mileage|transport/i;
const AFTER_HOURS_RE = /aften|weekend|after[\s-]?hours|overtime|helligdag/i;
const MINIMUM_RE = /^minimum\b|minimum\s*\d|\bmin\.?\s*\d/i;
const MATERIAL_RE = /materiale|materials?/i;

export function parseDanishAmount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const cleaned = value
    .replace(/[^\d,.-]/g, '')
    .replace(/^[.,-]+|[.,-]+$/g, '');
  if (!cleaned) return null;
  // Danish: 1.590,50 -> thousands dots, decimal comma.
  const normalized = cleaned.replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function inferVat(unit: string): boolean | null {
  if (/inkl\.?|incl\.?|med\s*moms/i.test(unit)) return true;
  if (/ekskl\.?|excl\.?|uden\s*moms/i.test(unit)) return false;
  return null;
}

function firstNumber(pattern: RegExp, ...values: string[]): number | null {
  for (const value of values) {
    const match = value.match(pattern);
    if (match) {
      const parsed = parseDanishAmount(match[1]);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

export function parseRateCard(pricingCatalog: unknown, hourlyRateDkk: number | null = null): RateCard {
  const items: CatalogEntry[] = Array.isArray(pricingCatalog)
    ? pricingCatalog.filter((entry): entry is CatalogEntry => typeof entry === 'object' && entry !== null)
    : [];
  const card: RateCard = {
    currency: 'DKK',
    vatIncluded: null,
    hourlyRateDkk: null,
    calloutFeeDkk: null,
    minimumHours: null,
    afterHoursMultiplier: null,
    materialMarkupPct: null,
    services: [],
    source: items.length ? 'catalog' : 'empty',
  };

  let index = 0;
  for (const item of items) {
    const name = typeof item.service === 'string' ? item.service.trim() : '';
    if (!name) continue;
    const unit = typeof item.unit === 'string' ? item.unit : '';
    const price = parseDanishAmount(item.price_dkk);
    const min = parseDanishAmount(item.estimate_min_dkk);
    const max = parseDanishAmount(item.estimate_max_dkk);
    const id = typeof item.id === 'string' && item.id ? item.id : `item-${index++}`;
    const vat = typeof item.vat_included === 'boolean' ? item.vat_included : inferVat(unit);
    if (card.vatIncluded === null && vat !== null) card.vatIncluded = vat;

    if (HOURLY_RE.test(name) && card.hourlyRateDkk === null) {
      card.hourlyRateDkk = price;
      continue;
    }
    if (CALLOUT_RE.test(name) && card.calloutFeeDkk === null) {
      card.calloutFeeDkk = price;
      continue;
    }
    if (AFTER_HOURS_RE.test(name) && card.afterHoursMultiplier === null) {
      const multiplier = parseDanishAmount(unit) ?? parseDanishAmount(name);
      if (multiplier !== null) {
        card.afterHoursMultiplier = multiplier;
        continue;
      }
    }
    if (MATERIAL_RE.test(name) && card.materialMarkupPct === null) {
      const pct = parseDanishAmount(unit) ?? parseDanishAmount(name);
      if (pct !== null) {
        card.materialMarkupPct = pct;
        continue;
      }
    }
    if (MINIMUM_RE.test(name) && card.minimumHours === null) {
      const hours = firstNumber(/(\d+(?:[.,]\d+)?)\s*(?:timer|hours?|t\b)/i, unit, name);
      if (hours !== null) {
        card.minimumHours = hours;
        continue;
      }
    }
    card.services.push({ id, name, priceDkk: price, minDkk: min, maxDkk: max, unit });
  }

  if (hourlyRateDkk !== null && card.hourlyRateDkk === null) {
    card.hourlyRateDkk = hourlyRateDkk;
    card.source = items.length ? 'mixed' : 'catalog';
  }
  const parsedAnything =
    card.hourlyRateDkk !== null ||
    card.calloutFeeDkk !== null ||
    card.minimumHours !== null ||
    card.afterHoursMultiplier !== null ||
    card.materialMarkupPct !== null ||
    card.services.length > 0;
  if (!parsedAnything) card.source = 'empty';
  return card;
}

export function servicePrice(card: RateCard, idOrName: string): number | null {
  const needle = idOrName.trim().toLowerCase();
  const match = card.services.find(
    (service) => service.id.toLowerCase() === needle || service.name.toLowerCase() === needle,
  );
  return match ? match.priceDkk ?? match.minDkk : null;
}

export function rateCardVatLabel(card: RateCard): string {
  return card.vatIncluded === true ? 'inkl. moms' : card.vatIncluded === false ? 'ekskl. moms' : '';
}

export function formatRateCardForAi(card: RateCard, language: 'da' | 'en'): string {
  const da = language === 'da';
  const vat = card.vatIncluded === true
    ? (da ? 'inkl. moms' : 'incl. VAT')
    : card.vatIncluded === false
      ? (da ? 'ekskl. moms' : 'excl. VAT')
      : (da ? 'moms ikke angivet' : 'VAT not stated');
  const money = (value: number) => `${value.toLocaleString('da-DK')} kr.`;
  const unknown = da ? 'ingen pris kendt' : 'no price known';
  const lines: string[] = [da ? '## PRISARK (autoritative priser)' : '## RATE CARD (authoritative prices)'];

  lines.push(`- ${da ? 'Timepris' : 'Hourly rate'}: ${card.hourlyRateDkk === null ? unknown : `${money(card.hourlyRateDkk)} ${vat}`}`);
  lines.push(`- ${da ? 'Fremkørsel pr. besøg' : 'Call-out per visit'}: ${card.calloutFeeDkk === null ? unknown : `${money(card.calloutFeeDkk)} ${vat}`}`);
  lines.push(`- ${da ? 'Minimum' : 'Minimum'}: ${card.minimumHours === null ? unknown : (da ? `${card.minimumHours} timer` : `${card.minimumHours} hours`)}`);
  lines.push(`- ${da ? 'Aften/weekend' : 'Evening/weekend'}: ${card.afterHoursMultiplier === null ? unknown : `×${card.afterHoursMultiplier}`}`);
  lines.push(`- ${da ? 'Materialepåslag' : 'Material markup'}: ${card.materialMarkupPct === null ? unknown : `${card.materialMarkupPct} %`}`);
  for (const service of card.services) {
    const range = service.minDkk !== null && service.maxDkk !== null
      ? `${money(service.minDkk)}-${money(service.maxDkk)}`
      : service.priceDkk !== null ? money(service.priceDkk) : unknown;
    lines.push(`- ${service.name}: ${range}${service.unit ? ` (${service.unit})` : ''}`);
  }

  lines.push(da
    ? 'Brug kun disse tal og oplys moms. Regn aldrig en ny pris eller et nyt total selv - appen beregner overslaget. Mangler en pris, så sig at den ikke er kendt, og tilbyd et besøg.'
    : 'Use only these numbers and state VAT. Never compute a new price or total yourself - the app calculates the estimate. If a price is missing, say it is not known and offer a visit.');
  return lines.join('\n');
}

export interface RateCardConflict {
  kind: 'hourly' | 'callout' | 'service' | 'free_callout';
  rateCardValue: string;
  knowledgeValue: string;
  line: string;
}

const AMOUNT_RE = /(\d{1,3}(?:[.\s]\d{3})+|\d+)\s*(?:kr|dkk|kroner)\b/gi;

function amountsIn(line: string): number[] {
  // Phone numbers and years are not prices.
  const withoutPhones = line.replace(/\+?\d{2}[\s-]?\d{2}[\s-]?\d{2}[\s-]?\d{2}/g, ' ');
  const found: number[] = [];
  for (const match of withoutPhones.matchAll(AMOUNT_RE)) {
    const value = parseDanishAmount(match[1]);
    if (value === null) continue;
    if (/^(19|20)\d{2}$/.test(match[1].replace(/\s/g, '')) && value >= 1900 && value <= 2100) continue;
    found.push(value);
  }
  return found;
}

/**
 * Free-text knowledge may explain, but it may not contradict the rate card.
 * This is the check that would have caught the 725-vs-795 hourly rate and a
 * "driving is free" claim against a 495 kr. call-out.
 */
export function findRateCardConflicts(card: RateCard, knowledgeText: string): RateCardConflict[] {
  const conflicts: RateCardConflict[] = [];
  for (const raw of knowledgeText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const amounts = amountsIn(line);

    if (HOURLY_RE.test(line) && card.hourlyRateDkk !== null) {
      for (const amount of amounts) {
        if (amount !== card.hourlyRateDkk) {
          conflicts.push({ kind: 'hourly', rateCardValue: `${card.hourlyRateDkk} kr.`, knowledgeValue: `${amount} kr.`, line });
        }
      }
    }
    if (CALLOUT_RE.test(line)) {
      if (/(gratis|free)/i.test(line) && card.calloutFeeDkk !== null && card.calloutFeeDkk > 0) {
        conflicts.push({ kind: 'free_callout', rateCardValue: `${card.calloutFeeDkk} kr.`, knowledgeValue: 'gratis', line });
      } else if (card.calloutFeeDkk !== null) {
        for (const amount of amounts) {
          if (amount !== card.calloutFeeDkk) {
            conflicts.push({ kind: 'callout', rateCardValue: `${card.calloutFeeDkk} kr.`, knowledgeValue: `${amount} kr.`, line });
          }
        }
      }
    }
    for (const service of card.services) {
      if (!line.toLowerCase().includes(service.name.toLowerCase())) continue;
      for (const amount of amounts) {
        const insideRange = service.minDkk !== null && service.maxDkk !== null
          ? amount >= service.minDkk && amount <= service.maxDkk
          : service.priceDkk !== null && amount === service.priceDkk;
        if (!insideRange) {
          conflicts.push({
            kind: 'service',
            rateCardValue: service.minDkk !== null && service.maxDkk !== null
              ? `${service.minDkk}-${service.maxDkk} kr.`
              : `${service.priceDkk} kr.`,
            knowledgeValue: `${amount} kr.`,
            line,
          });
        }
      }
    }
  }
  // One line can name several services; report each contradiction once.
  return [...new Map(
    conflicts.map((conflict) => [
      `${conflict.kind}|${conflict.rateCardValue}|${conflict.knowledgeValue}|${conflict.line}`,
      conflict,
    ]),
  ).values()];
}
