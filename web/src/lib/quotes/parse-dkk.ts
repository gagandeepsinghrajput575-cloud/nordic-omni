// Interpret three trailing digits as grouping. Reject malformed monetary inputs.
export function parseDkk(value: string): number {
  const raw = value.trim().replace(/^(?:dkk|kr\.?)\s*|\s*(?:dkk|kr\.?)$/gi, '').trim();
  let normalized: string;
  if (/^\d+(?:[.,]\d{1,2})?$/.test(raw)) normalized = raw.replace(',', '.');
  else if (/^[1-9]\d{0,2}([. \u00a0\u202f])\d{3}(?:\1\d{3})*(?:,\d{1,2})?$/.test(raw)) normalized = raw.replace(/[.\s]/g, '').replace(',', '.');
  else if (/^[1-9]\d{0,2}(?:,\d{3})+(?:\.\d{1,2})?$/.test(raw)) normalized = raw.replaceAll(',', '');
  else return NaN;
  const amount = Number(normalized);
  return Number.isSafeInteger(Math.round(amount * 100)) ? amount : NaN;
}
