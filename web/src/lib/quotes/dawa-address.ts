import type { BuildingType } from '@/contracts/unit-economics';

export interface DawaAddressEnrichment {
  normalizedAddress: string;
  municipality: string | null;
  postalCode: string | null;
  city: string | null;
  floorNumber: number | null;
  buildingTypeHint: BuildingType | null;
}

export type DanishAddressLookupStatus =
  | 'resolved'
  | 'ambiguous'
  | 'no_match'
  | 'unauthorized'
  | 'unavailable';

export interface DanishAddressLookupResult {
  status: DanishAddressLookupStatus;
  enrichment: DawaAddressEnrichment | null;
  candidates: string[];
  /** Non-sensitive diagnostic reason (never contains tokens or credentials). */
  reason?: string;
}

interface DawaRawAddress {
  adressebetegnelse?: string;
  etage?: string | null;
  dør?: string | null;
  adgangsadresse?: {
    kommune?: { navn?: string | null } | null;
    postnummer?: { nr?: string | null; navn?: string | null } | null;
  } | null;
}

interface AdressevaelgerSearchHit {
  type?: string;
  id?: string;
  titel?: string;
  husnummerId?: string;
}

interface AdressevaelgerSearchResponse {
  status?: string;
  beskrivelse?: string;
  fund?: AdressevaelgerSearchHit[];
}

interface AdressevaelgerHusnummerResponse {
  status?: string;
  beskrivelse?: string;
  husnummer?: {
    postnummer?: { postnr?: string | null; navn?: string | null } | null;
    navngivenvejkommunedel?: { kommune?: string | null; vejkode?: string | null } | null;
  } | null;
}

const DEFAULT_ADRESSEVAELGER_BASE_URL = 'https://adressevaelger.dk';
const DEFAULT_ADRESSEVAELGER_TOKEN = 'adressevaelger123';

/** Common Danish 4-digit kommunekoder from DAR/DAGI (zero external lookup needed). */
const KOMMUNE_CODE_TO_NAME: Record<string, string> = {
  '0101': 'København',
  '0147': 'Frederiksberg',
  '0151': 'Ballerup',
  '0153': 'Brøndby',
  '0155': 'Dragør',
  '0157': 'Gentofte',
  '0159': 'Gladsaxe',
  '0161': 'Glostrup',
  '0163': 'Herlev',
  '0165': 'Albertslund',
  '0167': 'Hvidovre',
  '0169': 'Høje-Taastrup',
  '0173': 'Lyngby-Taarbæk',
  '0175': 'Rødovre',
  '0183': 'Ishøj',
  '0185': 'Tårnby',
  '0187': 'Vallensbæk',
  '0190': 'Furesø',
  '0201': 'Allerød',
  '0210': 'Fredensborg',
  '0217': 'Helsingør',
  '0219': 'Hillerød',
  '0223': 'Hørsholm',
  '0230': 'Rudersdal',
  '0240': 'Egedal',
  '0250': 'Frederikssund',
  '0253': 'Greve',
  '0259': 'Køge',
  '0265': 'Roskilde',
  '0269': 'Solrød',
  '0461': 'Odense',
  '0561': 'Esbjerg',
  '0621': 'Kolding',
  '0630': 'Vejle',
  '0730': 'Randers',
  '0740': 'Silkeborg',
  '0751': 'Aarhus',
  '0851': 'Aalborg',
};

export function parseDanishFloor(etage: string | null | undefined): number | null {
  if (!etage) return null;
  const clean = etage.trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'st' || clean === 'stuen' || clean === 'kl' || clean === 'kælder') return 0;
  const num = Number.parseInt(clean, 10);
  if (Number.isInteger(num) && num >= 0 && num <= 50) return num;
  return null;
}

export function normalizeDawaAddressPayload(raw: DawaRawAddress | null | undefined): DawaAddressEnrichment | null {
  if (!raw || typeof raw !== 'object') return null;
  const normalizedAddress = String(raw.adressebetegnelse ?? '').trim();
  if (!normalizedAddress) return null;

  const municipality = raw.adgangsadresse?.kommune?.navn?.trim() || null;
  const postalCode = raw.adgangsadresse?.postnummer?.nr?.trim() || null;
  const city = raw.adgangsadresse?.postnummer?.navn?.trim() || null;
  const floorNumber = parseDanishFloor(raw.etage);
  const hasApartmentUnit = Boolean(raw.etage?.trim() || raw.dør?.trim());

  return {
    normalizedAddress,
    municipality,
    postalCode,
    city,
    floorNumber,
    buildingTypeHint: hasApartmentUnit ? 'apartment' : null,
  };
}

function redactCredentials(input: string): string {
  return input.replace(/([?&]token=)[^&\s]+/gi, '$1[REDACTED]');
}

function extractPostalAndCityFromTitle(titel: string): { postalCode: string | null; city: string | null } {
  const match = titel.match(/,\s*(\d{4})\s+(.+)$/);
  if (!match) return { postalCode: null, city: null };
  return {
    postalCode: match[1].trim(),
    city: match[2].trim(),
  };
}

function extractFloorAndApartmentFromTitle(titel: string): {
  floorNumber: number | null;
  hasApartmentUnit: boolean;
} {
  // Danish DAR titles format apartments like "Bredgade 10, 3. th, 1260 København K" or ", st. tv,"
  const parts = titel.split(',').map((p) => p.trim());
  if (parts.length < 3) {
    return { floorNumber: null, hasApartmentUnit: false };
  }
  const unitSegment = parts[1];
  if (!unitSegment || /^\d{4}\b/.test(unitSegment)) {
    return { floorNumber: null, hasApartmentUnit: false };
  }
  const floorMatch = unitSegment.match(/^(st|stuen|kl|kælder|\d{1,2})\.?(?:\s+(?:th|tv|mf|\d+))?$/i);
  if (floorMatch) {
    return {
      floorNumber: parseDanishFloor(floorMatch[1]),
      hasApartmentUnit: true,
    };
  }
  if (/\b(?:th|tv|mf|lejl)\b/i.test(unitSegment)) {
    return { floorNumber: null, hasApartmentUnit: true };
  }
  return { floorNumber: null, hasApartmentUnit: false };
}

function normalizeForComparison(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveMunicipalityFromCode(code: string | null | undefined): string | null {
  if (!code) return null;
  const padded = code.trim().padStart(4, '0');
  return KOMMUNE_CODE_TO_NAME[padded] ?? null;
}

/**
 * Deterministic lookup against Klimadatastyrelsen's official Adressevælger API
 * (https://adressevaelger.dk — the official successor to DAWA, which closed 1 Oct 2026).
 *
 * Explicitly distinguishes:
 * - 'resolved': single unambiguous Danish address with verified postal code / municipality
 * - 'ambiguous': multiple distinct matching addresses (never silently picks hit #1)
 * - 'no_match': query returned zero matching addresses
 * - 'unauthorized': API rejected the configured token (HTTP 401/403)
 * - 'unavailable': network failure, timeout, or upstream 5xx/malformed payload
 *
 * Credentials/tokens are read from config/env and NEVER written to logs.
 */
export async function lookupDanishAddress(
  addressQuery: string | null | undefined,
  options?: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
    baseUrl?: string;
    token?: string;
  },
): Promise<DanishAddressLookupResult> {
  const query = addressQuery?.trim() ?? '';
  if (query.length < 3) {
    return { status: 'no_match', enrichment: null, candidates: [], reason: 'query_too_short' };
  }

  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 3500;
  const baseUrl = (
    options?.baseUrl ??
    process.env.ADRESSEVAELGER_BASE_URL ??
    DEFAULT_ADRESSEVAELGER_BASE_URL
  ).replace(/\/+$/, '');
  const token = (
    options?.token ??
    process.env.ADRESSEVAELGER_TOKEN ??
    DEFAULT_ADRESSEVAELGER_TOKEN
  ).trim();

  if (!token) {
    return {
      status: 'unauthorized',
      enrichment: null,
      candidates: [],
      reason: 'missing_token',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const searchUrl =
      `${baseUrl}/adresser/soeg?tekst=${encodeURIComponent(query)}&maksimum=5&token=${encodeURIComponent(token)}`;
    const res = await fetchFn(searchUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (res.status === 401 || res.status === 403) {
      return {
        status: 'unauthorized',
        enrichment: null,
        candidates: [],
        reason: `http_${res.status}`,
      };
    }
    if (!res.ok) {
      return {
        status: 'unavailable',
        enrichment: null,
        candidates: [],
        reason: `http_${res.status}`,
      };
    }

    const payload = (await res.json()) as AdressevaelgerSearchResponse | null;
    if (!payload || typeof payload !== 'object') {
      return { status: 'unavailable', enrichment: null, candidates: [], reason: 'invalid_json' };
    }
    if (payload.status && payload.status !== 'ok') {
      const desc = String(payload.beskrivelse ?? '').toLowerCase();
      if (/token|auth|adgang|ugyldig\s*nøgle|unauthorized/i.test(desc)) {
        return { status: 'unauthorized', enrichment: null, candidates: [], reason: 'api_auth_error' };
      }
      return { status: 'unavailable', enrichment: null, candidates: [], reason: 'api_error' };
    }

    const rawHits = Array.isArray(payload.fund) ? payload.fund : [];
    const usableHits = rawHits.filter(
      (h): h is Required<Pick<AdressevaelgerSearchHit, 'titel'>> & AdressevaelgerSearchHit =>
        Boolean(h && typeof h.titel === 'string' && h.titel.trim().length > 0),
    );

    if (usableHits.length === 0) {
      return { status: 'no_match', enrichment: null, candidates: [] };
    }

    // Filter to concrete address/house-number hits (a bare 'vejnavn' street without house number is ambiguous)
    const concreteHits = usableHits.filter((h) => h.type !== 'vejnavn');
    if (concreteHits.length === 0) {
      return {
        status: 'ambiguous',
        enrichment: null,
        candidates: usableHits.slice(0, 5).map((h) => h.titel.trim()),
        reason: 'street_only_without_house_number',
      };
    }

    // Determine whether hits collapse to one unambiguous address or are genuinely ambiguous
    let chosen: (Required<Pick<AdressevaelgerSearchHit, 'titel'>> & AdressevaelgerSearchHit) | null = null;
    if (concreteHits.length === 1) {
      chosen = concreteHits[0];
    } else {
      const normalizedQuery = normalizeForComparison(query);
      const exactTitleMatch = concreteHits.find(
        (h) => normalizeForComparison(h.titel) === normalizedQuery,
      );
      if (exactTitleMatch) {
        chosen = exactTitleMatch;
      } else {
        // Check if query explicitly included a 4-digit Danish postal code that uniquely narrows to 1 building
        const queryPostal = query.match(/\b(\d{4})\b/)?.[1] ?? null;
        if (queryPostal) {
          const matchingPostal = concreteHits.filter(
            (h) => extractPostalAndCityFromTitle(h.titel).postalCode === queryPostal,
          );
          const uniqueHusnumre = new Set(
            matchingPostal.map((h) => h.husnummerId || h.id || h.titel),
          );
          if (matchingPostal.length === 1) {
            chosen = matchingPostal[0];
          } else if (uniqueHusnumre.size === 1 && matchingPostal.length > 0) {
            // Multiple apartments in the exact same building & postal code: still ambiguous on unit unless exact
            return {
              status: 'ambiguous',
              enrichment: null,
              candidates: matchingPostal.slice(0, 5).map((h) => h.titel.trim()),
              reason: 'multiple_units_in_building',
            };
          }
        }
      }
    }

    if (!chosen) {
      return {
        status: 'ambiguous',
        enrichment: null,
        candidates: concreteHits.slice(0, 5).map((h) => h.titel.trim()),
        reason: 'multiple_matching_addresses',
      };
    }

    const titel = chosen.titel.trim();
    const fromTitle = extractPostalAndCityFromTitle(titel);
    const floorInfo = extractFloorAndApartmentFromTitle(titel);

    let postalCode = fromTitle.postalCode;
    let city = fromTitle.city;
    let municipality: string | null = null;

    const husnummerId = chosen.husnummerId || (chosen.type === 'husnummer' ? chosen.id : undefined);
    if (husnummerId) {
      try {
        const hnUrl = `${baseUrl}/husnumre/${encodeURIComponent(husnummerId)}?token=${encodeURIComponent(token)}`;
        const hnRes = await fetchFn(hnUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (hnRes.ok) {
          const hnPayload = (await hnRes.json()) as AdressevaelgerHusnummerResponse | null;
          const hn = hnPayload?.husnummer;
          if (hn?.postnummer?.postnr) postalCode = hn.postnummer.postnr.trim();
          if (hn?.postnummer?.navn) city = hn.postnummer.navn.trim();
          const kommuneCode = hn?.navngivenvejkommunedel?.kommune;
          municipality = resolveMunicipalityFromCode(kommuneCode);
        }
      } catch {
        // Non-fatal: we still have verified normalizedAddress + postalCode + city from /adresser/soeg
      }
    }

    return {
      status: 'resolved',
      enrichment: {
        normalizedAddress: titel,
        municipality,
        postalCode,
        city,
        floorNumber: floorInfo.floorNumber,
        buildingTypeHint: floorInfo.hasApartmentUnit ? 'apartment' : null,
      },
      candidates: [titel],
    };
  } catch (err) {
    const safeMsg = redactCredentials(err instanceof Error ? err.message : String(err));
    console.warn('[danish-address] lookup unavailable:', safeMsg);
    return {
      status: 'unavailable',
      enrichment: null,
      candidates: [],
      reason: 'network_or_timeout',
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Backwards-compatible wrapper returning address enrichment ONLY when a single
 * unambiguous Danish address is resolved (returns null on ambiguous, no_match,
 * unauthorized, or unavailable).
 */
export async function lookupDanishAddressDawa(
  addressQuery: string | null | undefined,
  options?: { fetchFn?: typeof fetch; timeoutMs?: number; baseUrl?: string; token?: string },
): Promise<DawaAddressEnrichment | null> {
  const result = await lookupDanishAddress(addressQuery, options);
  return result.status === 'resolved' ? result.enrichment : null;
}
