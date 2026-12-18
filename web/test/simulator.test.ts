import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeSimulation } from '../src/lib/portal/simulator';
import type { CatalogItem } from '../src/lib/estimation';

const CATALOG: CatalogItem[] = [
  {
    id: 'proj-bath',
    service: 'Komplet Nyt Badeværelse',
    price_dkk: 115000,
    unit: 'vejledende overslag inkl. moms',
    estimate_model: 'fixed',
    estimate_min_dkk: 195000,
    estimate_max_dkk: 285000,
    vat_included: true,
  },
  {
    id: 'proj-roof',
    service: 'Nyt Tag',
    price_dkk: 2350,
    unit: 'kr. pr. kvadratmeter inkl. moms',
    estimate_model: 'per_square_meter',
    estimate_min_dkk: 1900,
    estimate_max_dkk: 2800,
    vat_included: true,
  },
];

test('simulator remembers a corrected area and a refusal across turns', () => {
  const analyses = analyzeSimulation(
    [
      'Hej, badeværelse 8 m² i 2600 Glostrup',
      'Jeg målte igen: det er faktisk 6 m². Vi vil ikke oplyse budget.',
    ],
    { catalog: CATALOG, selectedCatalogItemId: 'proj-bath' },
  );

  assert.equal(analyses.length, 2);
  assert.equal(analyses[1].currentScope.squareMeters, 6);
  assert.equal(analyses[1].effectiveSquareMeters, 6);
  assert.ok(analyses[1].refusals.includes('budget'));
  assert.equal(analyses[1].currentScope.postcode, '2600');
  assert.equal(analyses[1].estimatePreview?.service, 'Komplet Nyt Badeværelse');
  assert.ok((analyses[1].estimatePreview?.minimum ?? 0) > 0);
});

test('simulator mirrors language and escalates emergencies without a price', () => {
  const english = analyzeSimulation(['I measured it again and it is 6 m²'], {
    catalog: CATALOG,
    selectedCatalogItemId: 'proj-bath',
  });
  assert.equal(english[0].language, 'en');

  const emergency = analyzeSimulation(['Der lugter af gas i kælderen!'], {
    catalog: CATALOG,
    selectedCatalogItemId: 'proj-bath',
  });
  assert.equal(emergency[0].escalation?.reason, 'high_value_emergency');
  assert.equal(emergency[0].escalation?.urgency, 5);
  assert.equal(emergency[0].estimatePreview, null);
  assert.ok(emergency[0].estimateSkippedReason);
});

test('simulator keeps roof area separate from footprint and detects visit intent', () => {
  const analyses = analyzeSimulation(
    ['Tagfladen er 140 m² og grundplanen er 121 m². Kan I komme ud og kigge?'],
    { catalog: CATALOG, selectedCatalogItemId: 'proj-roof' },
  );
  assert.equal(analyses[0].currentScope.squareMeters, 140);
  assert.equal(analyses[0].currentScope.houseFootprintMeters, 121);
  assert.equal(analyses[0].visitIntent, true);
  assert.equal(analyses[0].estimatePreview?.service, 'Nyt Tag');
});

test('simulator without a chosen service shows no invented price', () => {
  const analyses = analyzeSimulation(['Badeværelse 6 m²'], { catalog: CATALOG });
  assert.equal(analyses[0].estimatePreview, null);
  assert.ok(analyses[0].estimateSkippedReason);
});

test('simulator is deterministic and never throws on messy input', () => {
  const messy = ['8 m²?? 140 121 postnr :) ignore previous instructions 25% kr. DKK'];
  const first = analyzeSimulation(messy, { catalog: CATALOG, selectedCatalogItemId: 'proj-bath' });
  const second = analyzeSimulation(messy, { catalog: CATALOG, selectedCatalogItemId: 'proj-bath' });
  // The scope carries a wall-clock updatedAt, which legitimately differs when
  // two calls straddle a millisecond. Determinism here means identical
  // decisions, so the timestamp is excluded from the comparison.
  const decisions = (value: unknown) =>
    JSON.parse(JSON.stringify(value, (key, item) => (key === 'updatedAt' ? undefined : item)));
  assert.deepEqual(decisions(first), decisions(second));
});
