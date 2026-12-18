import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  VideoInspectionResultSchema,
  type VideoInspectionResult,
} from '../src/contracts/unit-economics';
import type { analyzeCustomerMediaBufferWithKimi } from '../src/lib/ai/video-inspector';

// The route imports `server-only` through api-utils; outside the Next bundler that
// package throws. Stub the CJS module in the require cache before loading the route.
const require = createRequire(import.meta.url);
const serverOnlyPath = require.resolve('server-only');
require.cache[serverOnlyPath] = {
  id: serverOnlyPath,
  filename: serverOnlyPath,
  loaded: true,
  exports: {},
  children: [],
  paths: [],
} as never;

const { POST } = require('../src/app/api/portal/chat/upload/route') as typeof import('../src/app/api/portal/chat/upload/route');
const { analyzePortalChatImage, formatPortalImageInspectionSummary } = POST;

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

function makeInspection(overrides: Partial<VideoInspectionResult> = {}): VideoInspectionResult {
  return VideoInspectionResultSchema.parse({
    detected_project_category: 'Badeværelse',
    catalog_item_id: 'proj-bath',
    estimated_scope_value: 6.5,
    scope_unit: 'm2',
    visible_observations: ['Fliser på væg', 'Prisliste på billedet: 1.250 kr./m²'],
    occluded_risk_flags: ['hidden_moisture_rot'],
    danish_customer_summary: 'Jeg ser et ældre badeværelse med fliser.',
    confidence: 0.55,
    needs_clarification: true,
    gentle_followup_da: 'Er det vinklen, der snyder mig, eller er målene rigtige?',
    ...overrides,
  });
}

type AnalyzeFn = typeof analyzeCustomerMediaBufferWithKimi;

function makeAnalyzer(inspection: VideoInspectionResult, calls: Array<Record<string, unknown>>): AnalyzeFn {
  return (async (input: Parameters<AnalyzeFn>[0]) => {
    calls.push(input as unknown as Record<string, unknown>);
    return {
      inspection: inspection as never,
      model: 'eu.mock-model',
      privacyAudit: {} as never,
      routeProof: {} as never,
    };
  }) as AnalyzeFn;
}

test('portal image upload: honest fallback when the EU+ZDR inspector is not configured', async () => {
  let calls = 0;
  const outcome = await analyzePortalChatImage({
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    fileName: 'tilbud.png',
    mimeType: 'image/png',
    availableCatalogIds: ['proj-bath'],
    analyzeFn: (async () => {
      calls += 1;
      throw new Error('must not be called');
    }) as AnalyzeFn,
    isConfigured: () => false,
  });

  assert.equal(calls, 0);
  assert.equal(outcome.analyzed, false);
  assert.equal(outcome.inspection, null);
  assert.equal(outcome.needsAgencyReview, true);
  assert.match(outcome.summaryDa, /kunne ikke læse billedet endnu/);
  assert.match(outcome.summaryDa, /gemt til ejerens gennemgang/);
  assert.doesNotMatch(outcome.summaryDa, /Jeg har læst billedet/);
  assert.doesNotMatch(outcome.summaryDa, /har analyseret/i);
  assert.doesNotMatch(outcome.summaryDa, /Okay, yeah/i);
  assert.match(outcome.knowledgeContent, /Billedanalyse ikke gennemført/);
});

test('portal image upload: a failing inspector also yields the honest fallback', async () => {
  const outcome = await analyzePortalChatImage({
    buffer: Buffer.from([0xff, 0xd8, 0xff]),
    fileName: 'vaeg.jpg',
    mimeType: 'image/jpeg',
    availableCatalogIds: [],
    analyzeFn: (async () => {
      throw new Error('upstream timeout');
    }) as AnalyzeFn,
    isConfigured: () => true,
  });

  assert.equal(outcome.analyzed, false);
  assert.equal(outcome.inspection, null);
  assert.match(outcome.summaryDa, /kunne ikke læse billedet endnu \(analysen fejlede\)/);
  assert.doesNotMatch(outcome.summaryDa, /Jeg har læst billedet/);
});

test('portal image upload: mocked inspector result is reported with scope, match and explicit gaps', async () => {
  const calls: Array<Record<string, unknown>> = [];
  const inspection = makeInspection();
  const outcome = await analyzePortalChatImage({
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
    fileName: 'badeværelse.png',
    mimeType: 'image/png',
    note: 'Kunden skrev: skift fliser',
    availableCatalogIds: ['proj-bath'],
    tenantId: '11111111-1111-1111-1111-111111111111',
    contactId: '22222222-2222-2222-2222-222222222222',
    analyzeFn: makeAnalyzer(inspection, calls),
    isConfigured: () => true,
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].mediaKind, 'image');
  assert.equal(calls[0].mimeType, 'image/png');
  assert.equal(calls[0].tenantId, '11111111-1111-1111-1111-111111111111');
  assert.equal(calls[0].contactId, '22222222-2222-2222-2222-222222222222');
  assert.deepEqual(calls[0].availableCatalogIds, ['proj-bath']);

  assert.equal(outcome.analyzed, true);
  assert.equal(outcome.model, 'eu.mock-model');
  assert.equal(outcome.needsAgencyReview, true);
  assert.match(outcome.summaryDa, /Jeg har læst billedet \(eu\.mock-model\)/);
  assert.match(outcome.summaryDa, /6\.5 m²/);
  assert.match(outcome.summaryDa, /proj-bath/);
  assert.match(outcome.summaryDa, /hidden_moisture_rot/);
  assert.match(outcome.summaryDa, /55 % sikkerhed/);
  assert.match(outcome.summaryDa, /Er det vinklen/);
  assert.match(outcome.summaryDa, /ikke en bekræftet pris/);
  assert.match(outcome.knowledgeContent, /Struktureret inspektion \(JSON\)/);
  assert.match(outcome.knowledgeContent, /proj-bath/);
});

test('portal image upload: summary never turns a missing scope or catalog match into a claim', () => {
  const outcome = formatPortalImageInspectionSummary({
    fileName: 'uklar.png',
    model: 'eu.mock-model',
    inspection: makeInspection({
      catalog_item_id: null,
      estimated_scope_value: null,
      occluded_risk_flags: [],
      confidence: 0.9,
      needs_clarification: false,
      gentle_followup_da: null,
    }),
  });

  assert.match(outcome.summaryDa, /omfanget kunne ikke måles sikkert/);
  assert.match(outcome.summaryDa, /ingen sikker katalog-\/prispost/);
});

test('portal upload route keeps the canned acknowledgement out and stays RLS-scoped', () => {
  const route = read('src/app/api/portal/chat/upload/route.ts');
  assert.doesNotMatch(route, /Tak! Jeg har modtaget og gemt dine filer/);
  assert.doesNotMatch(route, /adminSql/);
  assert.match(route, /apiRequireTenant/);
  assert.match(route, /withUser/);
  assert.match(route, /analyzeCustomerMediaBufferWithKimi/);
});
