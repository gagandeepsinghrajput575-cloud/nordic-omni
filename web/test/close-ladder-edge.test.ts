import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyBuyer, closeStage, confirmedRule, prepareSalesReply } from '../src/lib/showcase/sales-reply';
import {
  describeProspectSetup,
  nextProspectSetupQuestion,
  placeProspectSetupAnswer,
} from '../src/lib/showcase/prospect-setup';

const owner = (text: string) => ({ role: 'owner' as const, text });
const assistant = (text: string) => ({ role: 'assistant' as const, text });

test('a price question on the very first owner turn is offer, not close', () => {
  assert.equal(closeStage([owner('Hvad koster det?')], 0), 'offer');
  assert.equal(closeStage([owner('What does it cost?')], 0), 'offer');
});

test('price question then buy intent advances offer -> close', () => {
  assert.equal(closeStage([owner('Hvad koster det?')], 0), 'offer');
  assert.equal(
    closeStage([owner('Hvad koster det?'), assistant('Det koster 450 euro om måneden.'), owner('Okay, jeg vil gerne købe den')], 0),
    'close',
  );
});

test('buy intent before setup is complete goes straight to close (leapfrogs setup)', () => {
  // Current behavior: an explicit buy intent bypasses setup gating entirely.
  // This matches the existing close-ladder test ("Let's do it", setup 0) and is
  // treated as intended: a ready buyer is not sent back to qualifying.
  assert.equal(closeStage([owner('Jeg vil gerne bestille den nu')], 0), 'close');
  assert.equal(closeStage([owner('Sign me up')], 0), 'close');
});

test('a scope-narrowing downsell is an offer, never a close', () => {
  assert.equal(closeStage([owner('Vi vil starte med receptionisten alene')], 0), 'offer');
  assert.equal(closeStage([owner('Kun receptionisten, tak')], 0), 'offer');
  assert.equal(closeStage([owner('Receptionist-only please')], 0), 'offer');
  assert.equal(closeStage([owner('Vi vil starte, men uden tilbud')], 0), 'offer');
});

test('after a declined setup, price still offers and buy intent still closes', () => {
  const declined = [owner('Nej tak, spring opsætningen over'), assistant('Det er helt fint. Hvad kan jeg ellers hjælpe med?')];
  assert.equal(closeStage([...declined, owner('Hvad koster det så?')], 0), 'offer');
  assert.equal(
    closeStage([...declined, owner('Hvad koster det så?'), assistant('Det koster 450 euro om måneden.'), owner('Fint, jeg vil gerne købe')], 0),
    'close',
  );
});

test('a skipped slot keeps positional alignment for the answer to the next slot', () => {
  const afterSkip = placeProspectSetupAnswer([], 1, 'København');
  assert.deepEqual(afterSkip, ['', 'København']);
  assert.equal(nextProspectSetupQuestion(afterSkip)?.key, 'preVisit');
  const afterNext = placeProspectSetupAnswer(afterSkip, 2, 'Vi ringer altid tilbage');
  assert.deepEqual(afterNext, ['', 'København', 'Vi ringer altid tilbage']);
  assert.equal(nextProspectSetupQuestion(afterNext), null);
  // The answer stays attached to its slot instead of shifting into the skipped one.
  assert.deepEqual(
    describeProspectSetup(afterNext).map((entry) => entry.answer),
    ['', 'København', 'Vi ringer altid tilbage'],
  );
});

test('an empty-string skip marker is never re-asked after reload', () => {
  const answers = placeProspectSetupAnswer([], 0, '');
  assert.deepEqual(answers, ['']);
  assert.equal(nextProspectSetupQuestion(answers)?.key, 'area');
  // Reload passes the same answers with no skippedKeys list.
  assert.equal(nextProspectSetupQuestion([...answers])?.key, 'area');
  // All-position markers resolve the loop.
  assert.equal(nextProspectSetupQuestion(['', '', '']), null);
});

test('skippedKeys-only skips are not persisted in answers and are re-asked after reload (caveat)', () => {
  // Current behavior: skippedKeys is request state, not part of the stored
  // answers. A reload that only restores answers loses the skip and re-asks.
  // Callers must persist an empty marker for every skip (route.ts places one
  // when a later slot is answered, but not for a skip of the last slot).
  assert.equal(nextProspectSetupQuestion(['Vi tager alle opgaver'], { skippedKeys: ['area'] })?.key, 'preVisit');
  assert.equal(nextProspectSetupQuestion(['Vi tager alle opgaver'])?.key, 'area');
});

test('English owner turns drive the ladder', () => {
  assert.equal(closeStage([owner('How does it work?')], 0), 'open');
  assert.equal(closeStage([assistant('Hi!'), owner('How does it work?')], 0), 'qualify');
  assert.equal(closeStage([owner('What is the price per month?')], 0), 'offer');
  assert.equal(closeStage([owner("I'll take it")], 0), 'close');
  assert.equal(closeStage([owner('How do I buy it?')], 0), 'close');
});

test('English purchase forms are close', () => {
  assert.equal(closeStage([owner('I want to buy it')], 0), 'close');
  assert.equal(closeStage([owner("I'd like to buy it")], 0), 'close');
  assert.equal(closeStage([owner('I would like to order it')], 0), 'close');
  assert.equal(closeStage([owner('Ready to start')], 0), 'close');
  assert.equal(closeStage([owner('How do I get started?')], 0), 'close');
  assert.equal(closeStage([owner('Sign up')], 0), 'close');
});

test('Danish start requests are close, but a bare "starte" is not', () => {
  assert.equal(closeStage([owner('Hvordan kommer vi i gang?')], 0), 'close');
  assert.equal(closeStage([owner('Kom i gang')], 0), 'close');
  assert.equal(closeStage([owner('Hvordan starter vi?')], 0), 'close');
  assert.notEqual(closeStage([owner('Jeg vil gerne starte med at se hvordan det virker')], 0), 'close');
});

test('English owner turns classify the buyer', () => {
  assert.equal(classifyBuyer([owner('Can you show me a demo?')]), 'normal');
  assert.equal(classifyBuyer([owner("That's too expensive")]), 'skeptical');
  assert.equal(classifyBuyer([owner('How do I know this works?')]), 'skeptical');
  assert.equal(classifyBuyer([owner('Sounds good, how does it work?')]), 'normal');
});

test('classifyBuyer weighs haggling above a test request', () => {
  assert.equal(classifyBuyer([owner("It's too expensive. Can you show me a demo?")]), 'skeptical');
});

test('classifyBuyer never lets a test request cancel a doubt signal', () => {
  assert.equal(classifyBuyer([owner('How do I know this is not a scam? Can you show me a test?')]), 'skeptical');
  assert.equal(classifyBuyer([owner('Hvordan ved jeg det virker? Kan jeg prøve en test?')]), 'skeptical');
});

test('an assistant-only conversation stays open', () => {
  assert.equal(closeStage([assistant('Hej, hvad kan jeg hjælpe med?')], 0), 'open');
  assert.equal(closeStage([assistant('Vil du prøve testen?')], 3), 'open');
});

test('plan words alone are not a price question', () => {
  for (const text of ['Jeg vil gerne se planen', 'Kan jeg se pakken?', 'Har I et abonnement?', 'Send invoice', 'What about the plan?'])
    assert.notEqual(closeStage([owner(text)], 0), 'offer', text);
});

test('explicit price questions still offer', () => {
  for (const text of ['Hvad koster det?', 'Koster det mere?', 'Hvad er prisen?', 'What is the price?', 'What does it cost?', 'How much is it?'])
    assert.equal(closeStage([owner(text)], 0), 'offer', text);
});

test('proof requires a real test affordance', () => {
  const history = [owner('Vi tager alle opgaver'), assistant('Tak for det.'), owner('Vi vil gerne høre mere')];
  assert.equal(closeStage([...history, assistant('Testen tager kun to minutter.')], 3), 'prove');
  assert.equal(closeStage([...history, assistant('Du kan høre et testopkald.')], 3), 'offer');
  assert.equal(closeStage([...history, assistant('Prøv at ringe til os.')], 3), 'offer');
  assert.equal(closeStage([...history, assistant('Ring til os på nummeret.')], 3), 'offer');
  assert.equal(closeStage([...history, assistant('Vi har testede regler klar.')], 3), 'offer');
});

test('confirmedRule keeps substantive rules with amounts but rejects labels and yes/no', () => {
  assert.equal(confirmedRule('småting under 5.000 kr.', ['småting under 5.000 kr. gider jeg ikke køre efter']), 'småting under 5.000 kr.');
  assert.equal(confirmedRule('Vi tager kun opgaver over 10.000 DKK', ['Vi tager kun opgaver over 10.000 DKK']), 'Vi tager kun opgaver over 10.000 DKK');
  assert.equal(confirmedRule('ja', ['ja']), null);
  assert.equal(confirmedRule('Nej tak.', ['Nej tak.']), null);
  assert.equal(confirmedRule('S0 test', ['S0 test']), null);
  assert.equal(confirmedRule('Made Up ApS', ['Made Up ApS']), null);
  assert.equal(confirmedRule('Silkeborg', ['We cover Silkeborg']), 'Silkeborg');
});

test('guarantee and lead-count promises are flagged, honest limits are not', () => {
  const problems = (reply: string) => prepareSalesReply([owner('Hvad kan I love?')], 'da', reply, [], false).problems;
  assert.ok(problems('Du er garanteret flere kunder.').some(p => /unsupported promise/.test(p)));
  assert.ok(problems('Du får flere opkald om måneden.').some(p => /unsupported promise/.test(p)));
  assert.ok(problems('Vi giver dig 10 leads hver måned.').some(p => /unsupported promise/.test(p)));
  assert.ok(!problems('Vi kan ikke garantere flere opkald eller en bedre placering.').some(p => /unsupported promise/.test(p)));
  assert.ok(!problems('Vi giver dig ikke 10 opkald om måneden.').some(p => /unsupported promise/.test(p)));
  assert.ok(!problems('Der er ingen binding, og prisen er fast.').some(p => /unsupported promise/.test(p)));
});

test('subscription amount guard rejects a derived prepaid monthly rate and names it', () => {
  const result = prepareSalesReply([owner('Hvad koster det?')], 'da',
    'Den fulde løsning koster 450 € (ca. 3.355 kr.) om måneden. Tre måneder forud koster 1.300 € (ca. 9.700 kr.), svarende til ca. 433 € om måneden.',
    [], false);
  assert.ok(result.problems.some(problem => problem.includes('433 €')), result.problems.join('\n'));
});

test('subscription amount guard does not treat the owner threshold as a price', () => {
  const result = prepareSalesReply(
    [owner('Hvad koster det? Småting under 5.000 kr. gider jeg ikke køre efter.')], 'da',
    'Den fulde løsning koster 450 € (ca. 3.355 kr.) om måneden med 0 kr. i opsætning. Din regel om under 5.000 kr. kan receptionisten følge.',
    [], false);
  assert.ok(!result.problems.some(problem => /subscription amounts/.test(problem)), result.problems.join('\n'));
});

test('a budget objection never re-adds an already asked follow-up', () => {
  const earlier = 'Er det selve månedsprisen, eller er du i tvivl om, hvor meget tid det sparer dig?';
  const turns = [
    owner('Det lyder dyrt.'),
    assistant(earlier),
    owner('Hvorfor skulle jeg vælge jer og ikke en billigere konkurrent?'),
  ];
  const result = prepareSalesReply(turns, 'da',
    'Den fulde løsning koster 450 € (ca. 3.355 kr.) om måneden, og receptionisten alene koster 250 € (ca. 1.865 kr.).',
    [], false);
  assert.ok(!result.problems.some(problem => /follow-ups/.test(problem)), result.problems.join('\n'));
});
