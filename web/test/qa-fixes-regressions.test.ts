import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildDeterministicEscalationTurn,
  detectDeterministicChatEscalation,
  ensureChatComplianceReply,
  isLifeSafetyEmergency,
  stripUnbackedEstimateProse,
} from '../src/lib/ai/customer-chat';
import { authorizeAuthenticatedMutation } from '../src/lib/auth/guard';
import { lookupDanishAddress, lookupDanishAddressDawa } from '../src/lib/quotes/dawa-address';
import { buildContractorQuoteExplanation } from '../src/lib/quotes/quote-explainer';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('Emergency chat routing is deterministic, independent of model availability, forces urgency 5 & dire_escalated, and clears estimate/inspection', () => {
  const gasDecision = detectDeterministicChatEscalation('Det lugter af gas i kælderen!', {});
  assert.ok(gasDecision);
  assert.equal(gasDecision.reason, 'high_value_emergency');
  assert.equal(gasDecision.urgency, 5);

  const gasTurn = buildDeterministicEscalationTurn({
    ...gasDecision,
    text: 'Det lugter af gas i kælderen!',
    isDanish: true,
  });
  assert.match(gasTurn.reply, /112/);
  assert.equal(gasTurn.stage, 'dire_escalated');
  assert.equal(gasTurn.lead_score, 95);
  assert.equal(gasTurn.estimate, null);
  assert.equal(gasTurn.inspection_request, null);
  assert.equal(gasTurn.escalation?.urgency, 5);

  const waterDecision = detectDeterministicChatEscalation('Vi har et sprunget rør og vandskade!', {});
  assert.ok(waterDecision);
  assert.equal(waterDecision.reason, 'high_value_emergency');
  assert.equal(waterDecision.urgency, 5);

  const waterTurn = buildDeterministicEscalationTurn({
    ...waterDecision,
    text: 'Vi har et sprunget rør og vandskade!',
    isDanish: true,
  });
  assert.equal(waterTurn.stage, 'dire_escalated');
  assert.equal(waterTurn.lead_score, 95);
  assert.equal(waterTurn.estimate, null);
  assert.equal(waterTurn.inspection_request, null);
  assert.doesNotMatch(waterTurn.reply, /kan ikke svare sikkert/i);
});

test('A life-safety reply keeps its 112 instruction through the compliance guard, and never carries a fee', () => {
  const gasDecision = detectDeterministicChatEscalation('Det lugter af gas i kælderen!', {});
  assert.ok(gasDecision);
  const gasTurn = buildDeterministicEscalationTurn({
    ...gasDecision,
    text: 'Det lugter af gas i kælderen!',
    isDanish: true,
  });
  const guarded = ensureChatComplianceReply({
    reply: gasTurn.reply,
    isDanish: true,
    hasPriorAiTurn: true,
    templateA: null,
  });
  assert.match(guarded, /112/, 'the safety instruction must survive the price guard');

  assert.equal(isLifeSafetyEmergency('Det lugter af gas i kælderen!'), true);
  assert.equal(isLifeSafetyEmergency('Der er brand i køkkenet'), true);
  assert.equal(isLifeSafetyEmergency('Vi har et sprunget rør og vandskade!'), false);

  const turn = read('src/lib/ai/receptionist-text-turn.ts');
  const guardIndex = turn.indexOf('result.reply = ensureChatComplianceReply({');
  const feeIndex = turn.indexOf('emergencyFee(receptionistFacts({');
  assert.ok(guardIndex >= 0 && feeIndex > guardIndex, 'the fee is appended after the compliance guard, never before it');
  assert.match(turn, /if \(emergency && !isLifeSafetyEmergency\(text\)\)/);

  const guard = read('src/lib/showcase/receptionist-guard.ts');
  assert.doesNotMatch(guard, /vat \+ '\./, 'the fee sentence must not add a second period after "kr."');
});

test('Complaint routing takes precedence over generic human handoff request', () => {
  const decision = detectDeterministicChatEscalation(
    'Det her er elendigt arbejde, jeg vil klage og tale med ejeren!',
    {},
  );
  assert.ok(decision);
  assert.equal(decision.reason, 'angry_customer');
  assert.equal(decision.urgency, 4);

  const turn = buildDeterministicEscalationTurn({
    ...decision,
    text: 'Det her er elendigt arbejde, jeg vil klage og tale med ejeren!',
    isDanish: true,
  });
  assert.equal(turn.intent, 'complaint');
  assert.equal(turn.estimate, null);
  assert.equal(turn.inspection_request, null);
});

test('Formal offer mutation authorization rejects unauthenticated, local viewer fallback, and cross-tenant sessions', () => {
  const tenantA = '11111111-1111-4111-8111-111111111111';
  const tenantB = '22222222-2222-4222-8222-222222222222';

  const unauth = authorizeAuthenticatedMutation(null, tenantA);
  assert.equal(unauth.ok, false);
  if (!unauth.ok) assert.equal(unauth.status, 401);

  const localViewer = authorizeAuthenticatedMutation(
    {
      userId: '00000000-0000-4000-8000-000000000001',
      email: 'local-viewer@nordic-omni.local',
      fullName: 'Local Viewer',
      isAgency: true,
      mustChangePassword: false,
      tenantIds: [tenantA],
      isLocalViewerFallback: true,
    },
    tenantA,
  );
  assert.equal(localViewer.ok, false);
  if (!localViewer.ok) assert.equal(localViewer.status, 401);

  const wrongTenant = authorizeAuthenticatedMutation(
    {
      userId: '00000000-0000-4000-8000-000000000002',
      email: 'owner@other.dk',
      fullName: 'Other Owner',
      isAgency: false,
      mustChangePassword: false,
      tenantIds: [tenantB],
    },
    tenantA,
  );
  assert.equal(wrongTenant.ok, false);
  if (!wrongTenant.ok) assert.equal(wrongTenant.status, 403);

  const validOwner = authorizeAuthenticatedMutation(
    {
      userId: '00000000-0000-4000-8000-000000000003',
      email: 'owner@tenant-a.dk',
      fullName: 'Owner A',
      isAgency: false,
      mustChangePassword: false,
      tenantIds: [tenantA],
    },
    tenantA,
  );
  assert.equal(validOwner.ok, true);

  const offersRoute = read('src/app/api/quotes/offers/route.ts');
  assert.match(offersRoute, /apiMutationSession/);
  assert.match(offersRoute, /authorizeAuthenticatedMutation/);
});

test('Danish Adressevaelger lookup distinguishes resolved, ambiguous, no_match, unauthorized, and unavailable', async () => {
  const sampleParam = 'fixture-val-9876';
  const logged: string[] = [];
  const origWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    logged.push(args.map(String).join(' '));
  };

  try {
    const resolved = await lookupDanishAddress('Rådhuspladsen 1, 1550 København V', {
      token: sampleParam,
      fetchFn: async (input) => {
        const url = String(input);
        if (url.includes('/adresser/soeg')) {
          return new Response(
            JSON.stringify({
              status: 'ok',
              fund: [
                {
                  type: 'adresse',
                  id: 'addr-1',
                  husnummerId: 'hn-1',
                  titel: 'Rådhuspladsen 1, 1550 København V',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            status: 'ok',
            husnummer: {
              postnummer: { postnr: '1550', navn: 'København V' },
              navngivenvejkommunedel: { kommune: '0101', vejkode: '6140' },
            },
          }),
          { status: 200 },
        );
      },
    });
    assert.equal(resolved.status, 'resolved');
    assert.equal(resolved.enrichment?.postalCode, '1550');
    assert.equal(resolved.enrichment?.municipality, 'København');

    const ambiguous = await lookupDanishAddress('Østergade 10', {
      token: sampleParam,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            status: 'ok',
            fund: [
              { type: 'adresse', id: 'a1', husnummerId: 'h1', titel: 'Østergade 10, 1100 København K' },
              { type: 'adresse', id: 'a2', husnummerId: 'h2', titel: 'Østergade 10, 8000 Aarhus C' },
            ],
          }),
          { status: 200 },
        ),
    });
    assert.equal(ambiguous.status, 'ambiguous');
    assert.equal(ambiguous.enrichment, null);
    assert.equal(ambiguous.candidates.length, 2);

    const legacyAmbiguous = await lookupDanishAddressDawa('Østergade 10', {
      token: sampleParam,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            status: 'ok',
            fund: [
              { type: 'adresse', id: 'a1', husnummerId: 'h1', titel: 'Østergade 10, 1100 København K' },
              { type: 'adresse', id: 'a2', husnummerId: 'h2', titel: 'Østergade 10, 8000 Aarhus C' },
            ],
          }),
          { status: 200 },
        ),
    });
    assert.equal(legacyAmbiguous, null);

    const noMatch = await lookupDanishAddress('Fiktivvej 99999', {
      token: sampleParam,
      fetchFn: async () => new Response(JSON.stringify({ status: 'ok', fund: [] }), { status: 200 }),
    });
    assert.equal(noMatch.status, 'no_match');
    assert.equal(noMatch.enrichment, null);

    const unauth = await lookupDanishAddress('Rådhuspladsen 1', {
      token: sampleParam,
      fetchFn: async () => new Response('Unauthorized', { status: 401 }),
    });
    assert.equal(unauth.status, 'unauthorized');
    assert.equal(unauth.enrichment, null);

    const unavail = await lookupDanishAddress('Rådhuspladsen 1', {
      token: sampleParam,
      fetchFn: async () => {
        throw new Error('connect ECONNREFUSED');
      },
    });
    assert.equal(unavail.status, 'unavailable');
    assert.equal(unavail.enrichment, null);
    assert.ok(logged.every((line) => !line.includes(sampleParam)));
  } finally {
    console.warn = origWarn;
  }
});

test('stripUnbackedEstimateProse removes unbacked DKK figures when no server estimate exists', () => {
  const unbacked = stripUnbackedEstimateProse(
    'Et badeværelse på 8 m2 koster typisk 95.000–135.000 kr. inkl. moms.',
    true,
  );
  assert.doesNotMatch(unbacked, /95\.000|135\.000/);

  const compliant = ensureChatComplianceReply({
    reply: 'Det koster ca. 45.000 kr. for hele opgaven.',
    isDanish: true,
    hasPriorAiTurn: true,
    templateA: null,
  });
  assert.doesNotMatch(compliant, /45\.000/);
});

test('Quote explainer separates owner pricing lesson adjustment from template min-charge floor', () => {
  const output = buildContractorQuoteExplanation(
    {
      serviceName: 'Badeværelse',
      materialsCostExVat: 20000,
      laborCostExVat: 20000,
      fleetCostExVat: 2000,
      subcontractorsCostExVat: 0,
      overheadCostExVat: 8000,
      totalCogsExVat: 50000,
      targetGrossMargin: 0.35,
      projectedGrossProfitExVat: 33423,
      sellExVatMid: 83423,
      sellIncVatMin: 95000,
      sellIncVatMid: 104279,
      sellIncVatMax: 113500,
      minChargeExVatDkk: 15000,
      lessons: [
        {
          mistakeSummary: 'Glemte bortskaffelse',
          correctionRule: 'Læg altid 6500 kr til for bortskaffelse',
          adjustmentPct: 0,
          fixedAdderExVatDkk: 6500,
        },
      ],
    },
    true,
  );
  assert.match(output, /Ejerens gemte prisjustering/);
  assert.match(output, /\+6\.500 kr\./);
  assert.doesNotMatch(output, /Minimumspris aktiveret/);
});

test('Upload page persists priorNote from sessionStorage into submitted description', () => {
  const uploadPage = read('src/app/media/upload/page.tsx');
  assert.match(uploadPage, /priorNote\.trim\(\)/);
  assert.match(uploadPage, /submittedDescription/);
});
