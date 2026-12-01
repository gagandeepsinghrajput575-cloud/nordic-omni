import type { BuildingType } from '@/contracts/unit-economics';

export interface DawaAddressEnrichment {
  normalizedAddress: string;
  municipality: string | null;
  postalCode: string | null;
  city: string | null;
  floorNumber: number | null;
  buildingTypeHint: BuildingType | null;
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

/**
 * Deterministic lookup against Denmark's official public DAWA API (Dataforsyningen).
 * Fails open (returns null) on network error or timeout so quoting is never blocked.
 */
export async function lookupDanishAddressDawa(
  addressQuery: string | null | undefined,
  options?: { fetchFn?: typeof fetch; timeoutMs?: number },
): Promise<DawaAddressEnrichment | null> {
  const query = addressQuery?.trim() ?? '';
  if (query.length < 4) return null;

  const fetchFn = options?.fetchFn ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 3000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = `https://api.dataforsyningen.dk/adresser?q=${encodeURIComponent(query)}&per_side=1&struktur=mini`;
    const res = await fetchFn(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as unknown;
    if (!Array.isArray(payload) || payload.length === 0) return null;
    return normalizeDawaAddressPayload(payload[0] as DawaRawAddress);
  } catch (err) {
    console.warn('[dawa-address] lookup skipped:', err instanceof Error ? err.message : String(err));
    return null;
  } finally {
    clearTimeout(timer);
  }
}
