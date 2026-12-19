import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findRateCardConflicts,
  formatRateCardForAi,
  parseDanishAmount,
  parseRateCard,
  servicePrice,
} from '../src/lib/pricing/rate-card';

test('empty or malformed input yields an empty card, never a throw', () => {
  for (const input of [null, undefined, {}, 'x', 42, [null, 'x', {}]]) {
    const card = parseRateCard(input);
    assert.equal(card.source, 'empty');
    assert.equal(card.hourlyRateDkk, null);
  }
});

test('a flat Danish catalog fills the structured slots', () => {
  const card = parseRateCard([
    { id: 'a', service: 'Timetakst', price_dkk: 795, unit: 'pr. time inkl. moms', vat_included: true },
    { id: 'b', service: 'Fremkørsel', price_dkk: 495, unit: 'pr. besøg inkl. moms' },
    { id: 'c', service: 'Minimum', price_dkk: 1590, unit: '2 timer' },
    { id: 'd', service: 'Aften/weekend', price_dkk: null, unit: '×1,5' },
    { id: 'e', service: 'Materialepåslag', price_dkk: null, unit: '15 %' },
    { id: 'f', service: 'Badeværelse', estimate_min_dkk: 95000, estimate_max_dkk: 165000, unit: 'typisk' },
  ]);
  assert.equal(card.hourlyRateDkk, 795);
  assert.equal(card.calloutFeeDkk, 495);
  assert.equal(card.minimumHours, 2);
  assert.equal(card.afterHoursMultiplier, 1.5);
  assert.equal(card.materialMarkupPct, 15);
  assert.equal(card.vatIncluded, true);
  assert.equal(card.services.length, 1);
  assert.equal(servicePrice(card, 'Badeværelse'), 95000);
});

test('the hourly rate comes from the catalog, with an explicit fallback', () => {
  assert.equal(parseRateCard([{ service: 'Timetakst', price_dkk: 795, unit: 'time' }]).hourlyRateDkk, 795);
  const mixed = parseRateCard([{ service: 'Tag', price_dkk: 100, unit: 'm²' }], 800);
  assert.equal(mixed.hourlyRateDkk, 800);
  assert.equal(mixed.source, 'mixed');
});

test('VAT is stated when known and called out when not', () => {
  const incl = formatRateCardForAi(parseRateCard([{ service: 'Timepris', price_dkk: 795, unit: 'inkl. moms' }]), 'da');
  assert.match(incl, /795 kr\. inkl\. moms/);
  const unknown = formatRateCardForAi(parseRateCard([{ service: 'Timepris', price_dkk: 795, unit: 'pr. time' }]), 'da');
  assert.match(unknown, /moms ikke angivet/);
});

test('missing slots say no price is known so the model cannot invent one', () => {
  const text = formatRateCardForAi(parseRateCard([]), 'en');
  assert.match(text, /Hourly rate: no price known/);
  assert.match(text, /Call-out per visit: no price known/);
  assert.match(text, /Never compute a new price/);
});

test('numbers are read in Danish and English money formats', () => {
  assert.equal(parseDanishAmount('95.000'), 95000);
  assert.equal(parseDanishAmount('1.590,50 kr.'), 1590.5);
  assert.equal(parseDanishAmount('1 300'), 1300);
  assert.equal(parseDanishAmount('725 DKK'), 725);
  assert.equal(parseDanishAmount('n/a'), null);
});

test('conflicts catch a stale hourly rate and a free-driving claim, not unrelated numbers', () => {
  const card = parseRateCard([
    { service: 'Timetakst', price_dkk: 795, unit: 'inkl. moms' },
    { service: 'Fremkørsel', price_dkk: 495, unit: 'inkl. moms' },
    { service: 'Badeværelse', estimate_min_dkk: 95000, estimate_max_dkk: 165000, unit: 'typisk' },
  ]);
  const knowledge = [
    'Vores timepris er 725 kr. i hverdagen.',
    'Fremkørsel er gratis inden for Storkøbenhavn.',
    'Et nyt badeværelse koster typisk 95.000-165.000 kr.',
    'Vi har åbent i 2024 og kan træffes på +45 20 11 22 33.',
    'Vi arbejder i op til 120 m² store hjem.',
  ].join('\n');
  const conflicts = findRateCardConflicts(card, knowledge);
  const kinds = conflicts.map((conflict) => conflict.kind);
  assert.ok(kinds.includes('hourly'));
  assert.ok(kinds.includes('free_callout'));
  assert.equal(kinds.includes('service'), false, 'the bathroom range matches the card');
  assert.equal(conflicts.length, 2, JSON.stringify(conflicts));
});
