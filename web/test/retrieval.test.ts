import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { retrieveProduct } from '../src/lib/showcase/product-retrieval';
import { relevantCatalog, selectCustomerFacts } from '../src/lib/ai/retrieval';
import { receptionistFacts, routineHours } from '../src/lib/showcase/receptionist-facts';
import { turnActions } from '../src/lib/showcase/sales-reply';

const guide = readFileSync('src/lib/showcase/kb/scalix-sales-kb.md','utf8');
test('sales retrieval includes all relevant evidence, without unrelated sections', () => {
  const { keys, facts } = retrieveProduct(guide, 'Vi er 9 mand. Hvad koster det og er der binding?');
  assert.deepEqual(keys,['plans']);
  const evidence = JSON.stringify(facts);
  for (const n of ['4.200','2.400','12.600','unconfirmed']) assert.ok(evidence.includes(n));
  assert.doesNotMatch(evidence,/portal|LONS20/);
  const multi = retrieveProduct(guide, 'Do you record calls, draft quotes and manage Google reviews?');
  for (const key of ['plans','google','calls','screening','quotes','consent']) assert.ok(multi.keys.some(k => k === key), key);
});
test('short follow-up keeps product topic and source exclusions', () => {
  const result = retrieveProduct(guide,'Og prisen?', 'Hvordan virker Google-profilen?');
  assert.ok(result.keys.includes('google'));
  assert.ok(result.keys.includes('plans'));
  assert.ok(retrieveProduct(guide, 'Where do I change my opening hours?').keys.includes('navigation'));
  assert.ok(retrieveProduct(guide, 'Hvad koster en fysisk receptionist?').keys.includes('benchmarks'));
});
test('private notes stay out even on exact matches, published rules stay in', () => {
  const item = (category:string, title:string) => ({category, title, content:'fact'});
  const privateCategories = ['owner_memory','pending_ai_confirmation','workspace_doc','quote_measurement_preference','unclassified'];
  const result = selectCustomerFacts([
    ...privateCategories.map(category => item(category,'Varmepumpe')),
    item('guardrail','Emergency'), item('onboarding_profile','Jobs'),
    item('faq','Tagarbejde'),item('service','Varmepumper'),
  ],'Do you install heat pumps?');
  assert.deepEqual(result.map(row => row.title),['Emergency','Jobs','Varmepumper']);
  assert.deepEqual(selectCustomerFacts([], 'heat pumps'),[]);
  const research = item('researched_resource','Badeværelse');
  assert.deepEqual(selectCustomerFacts([research], 'hello'),[]);
  assert.deepEqual(selectCustomerFacts([research], 'bathroom'),[research]);
});
test('catalog lookup finds entries past the old truncation and preserves follow-up context', () => {
  const items = [...Array.from({length:60},(_,i) => ({service:'Tømrer '+i})),{service:'Badeværelser'}];
  assert.deepEqual(relevantCatalog(items,'How much for a bathroom?'),items.slice(-1));
  assert.deepEqual(relevantCatalog(items,'Hvad koster det?', 'Jeg vil have nyt badeværelse'),items.slice(-1));
});
test('routine hours keep missing days unknown and avoid hijacking other questions', () => {
  const facts = receptionistFacts({business_hours:{mon:{open:'07:00',close:'15:00'},sun:{closed:true}}});
  assert.match(routineHours('Hvornår har I åbent?',facts,true)!,/mandag 07:00–15:00/);
  assert.match(routineHours('Are you open on Sunday?',facts,false)!,/Sunday closed/);
  assert.equal(routineHours('Are you open Tuesday?',facts,false),null);
  assert.equal(routineHours('When are you open and can I book?',facts,false),null);
});
test('proposed actions respect refusals and gap metadata never copies a customer message', () => {
  assert.equal(turnActions('Kan jeg teste receptionisten?', 'Ja.', null,'','offer_test').invite,true);
  assert.equal(turnActions('Nej tak til test', 'OK.', null,'','offer_test',['Test nu']).invite,false);
  const decision = turnActions('Who is liable?', 'The team must review this.', 'liability','','offer_team_review');
  assert.ok(decision.handoff);
  assert.match(decision.gap!, /Ansvar/);
  assert.doesNotMatch(turnActions('Can you sync?', 'I cannot verify.', 'Example personal data').gap!,/personal/);
});

import { ownerEvidenceForTurn } from '../src/lib/ai/retrieval';
test('owner coaching searches past a long document preamble without sending unrelated documents', () => {
  const result = ownerEvidenceForTurn([
    { category:'workspace_doc', title:'Workbook', content:'introduction '.repeat(300)+'Varmepumper require confirmation' },
    { category:'workspace_doc', title:'Staff', content:'unrelated document' },
  ],'heat pumps');
  assert.equal(result.length,1);
  assert.match(result[0].content,/confirmation/);
});
