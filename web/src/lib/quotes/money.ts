// Use decimal digits for multiplication and round half up exactly once, to øre.
function fraction(n: number) {
  if (!Number.isFinite(n) || n < 0) throw new RangeError('Invalid non-negative monetary input');
  const [digits, exponent = '0'] = String(n).split('e');
  const [whole, decimal = ''] = digits.split('.');
  const scale = decimal.length - Number(exponent);
  return { units: BigInt(whole + decimal) * 10n ** BigInt(Math.max(0, -scale)), base: 10n ** BigInt(Math.max(0, scale)) };
}

export function moneyDkk(amount: number, vatRate = 0, quantity = 1, wastePercentage = 0) {
  const a = fraction(amount), v = fraction(vatRate), q = fraction(quantity), w = fraction(wastePercentage);
  const numerator = a.units * (v.units + v.base) * q.units * (100n * w.base + w.units);
  const denominator = a.base * v.base * q.base * w.base;
  const ore = (2n * numerator + denominator) / (2n * denominator);
  if (ore > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('Amount exceeds the supported DKK range');
  return Number(ore) / 100;
}
