/**
 * Fix lane V5 (Zenith Mode-B remediation, client-experience mission).
 *
 * Covers:
 *  A#5  hours must never be persisted as square meters
 *  A#6  unbacked prose prices beside a Template-A card
 *  B#10 TS/Python area + postcode parser parity (shared fixture)
 *  #4   active project scope passed into scope extraction
 *  #5   shared pipeline stage list (booked is not nulled)
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  ensureChatComplianceReply,
  parseChatResult,
  stripOutOfRangeEstimateProse,
} from '../src/lib/ai/customer-chat';
import { scopeValueForSquareMeters } from '../src/lib/ai/receptionist-text-turn';
import { extractScopeAndRefusalsFromMessage } from '../src/lib/identity/customer-linking';
import { buildTemplateAIndication } from '../src/lib/quotes/quote-compliance';

const readSource = (relPath: string) => readFileSync(new URL(relPath, import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// A#5: hours are not square meters
// ---------------------------------------------------------------------------

test('A#5: only area-priced units may write a m² scope value', () => {
  assert.equal(scopeValueForSquareMeters('m2', 12), 12);
  assert.equal(scopeValueForSquareMeters('hour', 12), null);
  assert.equal(scopeValueForSquareMeters('lm', 12), null);
  assert.equal(scopeValueForSquareMeters('point', 12), null);
  assert.equal(scopeValueForSquareMeters('callout', 12), null);
  assert.equal(scopeValueForSquareMeters(undefined, 12), null);
  assert.equal(scopeValueForSquareMeters('m2', 0), null);

  const source = readSource('../src/lib/ai/receptionist-text-turn.ts');
  // The old "m2 or hour -> scopeValue" shortcut must be gone, and hours must
  // still be surfaced as hours.
  assert.doesNotMatch(source, /pricingUnit === 'm2' \|\|/);
  assert.match(source, /estimatedHoursMin: isHourPriced/);
});

// ---------------------------------------------------------------------------
// A#6: prose prices beside a Template-A card
// ---------------------------------------------------------------------------

test('A#6: prose prices outside the card range are stripped while the card is kept', () => {
  const templateA = buildTemplateAIndication({
    minIncVatDkk: 100_000,
    maxIncVatDkk: 150_000,
    language: 'da',
  });
  const reply = ensureChatComplianceReply({
    reply: 'Opgaven koster cirka 95.000 kr., men prisindikationen er 120.000 kr. inkl. moms.',
    isDanish: true,
    hasPriorAiTurn: true,
    templateA,
    templateARange: { min: 100_000, max: 150_000 },
  });
  assert.doesNotMatch(reply, /95\.000/);
  assert.match(reply, /120\.000/);
  assert.ok(reply.includes('UFORPLIGTENDE AI-PRISINDIKATION'), 'the card must survive');
});

test('A#6: the ±2% tolerance keeps edge prices and strips everything beyond', () => {
  const range = { min: 100_000, max: 150_000 };
  assert.match(stripOutOfRangeEstimateProse('Det er 98.000 kr.', true, range), /98\.000/);
  assert.match(stripOutOfRangeEstimateProse('Det er 153.000 kr.', true, range), /153\.000/);
  assert.doesNotMatch(stripOutOfRangeEstimateProse('Det er 97.000 kr.', true, range), /97\.000/);
  assert.doesNotMatch(stripOutOfRangeEstimateProse('Det er 154.000 kr.', true, range), /154\.000/);
});

test('A#6: without a verified range the strict guard still removes prose prices', () => {
  const strict = ensureChatComplianceReply({
    reply: 'Det koster 120.000 kr. for hele opgaven.',
    isDanish: true,
    hasPriorAiTurn: true,
  });
  assert.doesNotMatch(strict, /120\.000/);
});

// ---------------------------------------------------------------------------
// B#10: TS/Python parser parity on one shared fixture
// ---------------------------------------------------------------------------

interface ParityCase {
  name: string;
  text: string;
}

interface ParityProjection {
  name: string;
  squareMeters: number | null;
  houseFootprintMeters: number | null;
  postcode: string | null;
}

const parityFixture = JSON.parse(
  readFileSync(
    new URL('../../agent-worker/tests/fixtures/scope_parity_v5.json', import.meta.url),
    'utf8',
  ),
) as { cases: ParityCase[] };

test('B#10: TS and Python scope parsers agree on the shared fixture', () => {
  const tsOutputs: ParityProjection[] = parityFixture.cases.map(({ name, text }) => {
    const { patch } = extractScopeAndRefusalsFromMessage(text);
    return {
      name,
      squareMeters: patch.squareMeters ?? null,
      houseFootprintMeters: patch.houseFootprintMeters ?? null,
      postcode: patch.postcode ?? null,
    };
  });

  const agentWorkerDir = fileURLToPath(new URL('../../agent-worker', import.meta.url));
  const pythonBin = `${agentWorkerDir}/.venv/bin/python`;
  const pyScript = `
import json, sys
from services.call_memory import build_structured_call_summary
cases = json.load(sys.stdin)["cases"]
out = []
for case in cases:
    summary = build_structured_call_summary(
        [{"role": "user", "content": case["text"]}], language="da"
    )
    patch = summary["scope_patch"]
    out.append({
        "name": case["name"],
        "squareMeters": patch.get("square_meters"),
        "houseFootprintMeters": patch.get("house_footprint_meters"),
        "postcode": patch.get("postcode"),
    })
print(json.dumps(out))
`;
  const pyStdout = execFileSync(pythonBin, ['-c', pyScript], {
    cwd: agentWorkerDir,
    input: JSON.stringify({ cases: parityFixture.cases }),
    encoding: 'utf8',
  });
  const pyOutputs = JSON.parse(pyStdout) as ParityProjection[];

  assert.equal(pyOutputs.length, tsOutputs.length);
  for (let i = 0; i < tsOutputs.length; i += 1) {
    assert.deepEqual(
      pyOutputs[i],
      tsOutputs[i],
      `TS/Python parity mismatch on fixture "${tsOutputs[i].name}"`,
    );
  }

  // The three named divergences, pinned explicitly.
  const byName = new Map(tsOutputs.map((entry) => [entry.name, entry]));
  assert.deepEqual(byName.get('sq-ft-is-area-not-postcode'), {
    name: 'sq-ft-is-area-not-postcode',
    squareMeters: 130.06,
    houseFootprintMeters: null,
    postcode: null,
  });
  assert.equal(byName.get('year-is-not-postcode')?.postcode, null);
  assert.equal(byName.get('currency-is-not-postcode')?.postcode, null);
});

// ---------------------------------------------------------------------------
// #4: active scope reaches the extractor
// ---------------------------------------------------------------------------

test('#4: the live chat turn passes the active project scope into extraction', () => {
  const source = readSource('../src/lib/ai/receptionist-text-turn.ts');
  assert.match(
    source,
    /extractScopeAndRefusalsFromMessage\(\s*text,\s*projectBeforeTurn\?\.current_scope_json/,
  );

  // Behavior the argument protects: a general correction must keep roof origin.
  const first = extractScopeAndRefusalsFromMessage('tagflade 140 m2');
  assert.equal(first.patch.areaSource, 'roof');
  const corrected = extractScopeAndRefusalsFromMessage('nu er arealet 120 m2', first.patch);
  assert.equal(corrected.patch.squareMeters, 120);
  assert.equal(corrected.patch.areaSource, 'roof');
});

// ---------------------------------------------------------------------------
// #5: shared pipeline stages
// ---------------------------------------------------------------------------

test('#5: a model-returned booked stage is kept instead of nulled', () => {
  const parsed = parseChatResult({
    reply: 'Vi har booket en besigtigelse.',
    intent: 'inspection',
    stage: 'booked',
  });
  assert.equal(parsed.stage, 'booked');
});
