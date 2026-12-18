import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDanishVatOnce, evaluateEstimateOverrunAlert } from '../src/lib/quotes/quote-compliance';
import { moneyDkk } from '../src/lib/quotes/money';
import { calculateEstimate, explicitHours, legacyQuantity } from '../src/lib/estimation';
import { settingCommand, settingsPreview, settingRevision } from '../src/lib/copilot/settings-change';
import { ownerEvidence } from '../src/lib/copilot/memory-evidence';
import { confirmedRule, prepareSalesReply, turnActions } from '../src/lib/showcase/sales-reply';
import { demoPrice, emergencyFee, guardDemoReply, qualify } from '../src/lib/showcase/receptionist-guard';
import { receptionistFacts } from '../src/lib/showcase/receptionist-facts';
import { detectDeterministicChatEscalation } from '../src/lib/ai/customer-chat';
import { OFFER_FULL_MONTHLY_EUR, OFFER_RECEPTIONIST_ONLY_EUR } from '../src/lib/showcase/offer-pricing';
import type { BusinessHours } from '../src/contracts/schemas';

const rate = { id:'hour', service:'Labour', unit:'pr. time', estimate_model:'per_hour' as const,
  estimate_min_dkk:550,estimate_max_dkk:600, price_dkk:550,vat_included:false };
const snapshot = { business_hours: {} as BusinessHours, pricing_catalog:[rate], rules:[] };
const preview = (text: string) => settingsPreview(settingCommand(text)!,snapshot,false);
test('decimal half up and strict threshold on a single VAT basis', () => {
  assert.equal(applyDanishVatOnce(1.005,true),1.01);
  assert.equal(applyDanishVatOnce(1.004,false),1.26);
  assert.equal(evaluateEstimateOverrunAlert(80,115,{baselineBasis:'ex_vat'}).triggered,false);
  assert.equal(evaluateEstimateOverrunAlert(100,115.01).triggered,true);
  assert.throws(()=>moneyDkk(Infinity));
  assert.equal(moneyDkk(350,0.25,32,10)+moneyDkk(550,0.25,12),23650);
  assert.equal(moneyDkk(350,0.25,36,10)+moneyDkk(550,0.25,12),25575);
});
test('area never supplies hours and hours are never saved as area',()=>{
  assert.equal(explicitHours('4-6 hours'),null);
  assert.equal(legacyQuantity(rate,32,'32 m²'),null);
  assert.throws(()=>calculateEstimate([rate],rate.id,null));
  assert.equal(calculateEstimate([rate],rate.id,legacyQuantity(rate,32,'4 timer')).squareMeters,null);
});
test('owner previews check exact days, reject schedules and ambiguous 8-5',()=>{
  const result=preview('Change our opening hours weekdays to 08:00-17:00');
  assert.ok('hours' in result && result.hours);
  assert.equal(result.hours.fri.close,'17:00');
  assert.equal(result.hours.sun,undefined);
  assert.ok('error' in preview('Change our hours to 8-5 starting Monday'));
  assert.ok('error' in preview('Set opening hours Monday 25:00-26:00'));
  assert.equal(settingCommand('What are our opening hours?'),null);
});
test('single rate change and revision isolation',()=>{
  const result=preview('Set hourly rate to 1.250,50 kr.');
  assert.ok('catalog' in result && result.catalog);
  assert.equal(result.catalog[0].price_dkk,1250.5);
  assert.equal(rate.price_dkk,550);
  assert.ok('error' in settingsPreview('hourly rate to 850',{...snapshot,pricing_catalog:[rate,rate]},false));
  assert.notEqual(settingRevision('a','b',snapshot), settingRevision('c','b',snapshot));
  assert.notEqual(settingRevision('a','b',snapshot), settingRevision('a','b',{...snapshot,rules:['changed']}));
});
test('confirmed rules, preferences and decisions are distinct',()=>{
  assert.equal(confirmedRule('S0 test',['S0 test']),null);
  assert.equal(confirmedRule('Made Up ApS',['Made Up ApS']),null);
  assert.equal(confirmedRule('Silkeborg',['We cover Silkeborg']), 'Silkeborg');
  assert.equal(ownerEvidence('I bought the full plan',['I prefer the full plan']),false);
  assert.equal(ownerEvidence('I prefer the full plan',['I prefer the full plan.']),true);
});
test('targeted downsell without stale comparison and no unsupported billing terms',()=>{
  const turns=[{role:'owner' as const,text:'Can I get just the receptionist?'}];
  const reply=prepareSalesReply(turns,'en',`The receptionist alone costs €${OFFER_RECEPTIONIST_ONLY_EUR} per month.`,[],false,true);
  assert.equal(reply.showDownsellCards,true);
  assert.equal(reply.showCostComparisonCards,false);
  assert.ok(!reply.reply.includes(`€${OFFER_FULL_MONTHLY_EUR}`));
  assert.ok(prepareSalesReply(turns,'en',`Only €${OFFER_RECEPTIONIST_ONLY_EUR} with free setup.`,[],true).problems.length);
});
test('handoff, acknowledged gap and testing are separate actions',()=>{
  assert.equal(turnActions('Does Outlook work?', 'I cannot confirm it.',null).gap,'Outlook');
  assert.equal(turnActions('Talk to a human','OK',null).handoff,true);
  assert.equal(turnActions('Do not call me','OK',null).handoff,false);
});
const business = receptionistFacts({pricing_catalog:[
  {id:'tile',service:'Fliser',unit:'pr. m²',price_dkk:800,vat_included:true},
  {id:'urgent',service:'Akut udrykning',unit:'udkald',price_dkk:2500,vat_included:true},
]});
test('server calculates corrected area and rejects generated money',()=>{
  const scope = {squareMeters:6};
  assert.match(demoPrice('Pris på fliser?',business,scope,true)!,/4.800/);
  scope.squareMeters=9;
  assert.match(guardDemoReply('Total 42.000 kr.','Hvad koster det?',business,scope,true),/7.200/);
  assert.match(demoPrice('Tiles 350 kr per m²',business,scope,false)!,/VAT/);
  assert.equal(qualify('Budget 25000 kr next week',{}).timelineNote,'next week');
});
test('emergency uses known call-out fee only',()=>{
  assert.equal(detectDeterministicChatEscalation('vand under vasken',{})?.reason,'high_value_emergency');
  assert.match(emergencyFee(business,true),/2.500/);
  assert.equal(emergencyFee(receptionistFacts({}),false),'');
});

import { emergencyState, rememberJob } from '../src/lib/showcase/receptionist-guard';
import { extractScopeAndRefusalsFromMessage, mergeProjectScope } from '../src/lib/identity/customer-linking';

test('a bathroom description is saved before the price follow-up', () => {
  const facts = receptionistFacts({pricing_catalog:[
    { id:'bath', service:'Badeværelse', unit:'pr. m²', price_dkk:1000, vat_included:true },
  ]});
  const description = 'Jeg skal have renoveret et badeværelse på 6 m²';
  const {patch} = extractScopeAndRefusalsFromMessage(description);
  const {scope} = mergeProjectScope({}, patch);
  rememberJob(description, facts, scope, true);
  assert.equal(scope.projectType,'Badeværelse');
  assert.match(demoPrice('Hvad koster det cirka?',facts,scope,true)!,/6\.000 kr/);
  const next = mergeProjectScope(scope, {squareMeters:9});
  assert.match(demoPrice('How much approximately?',facts,next.scope,false)!,/9\.000 kr/);
  assert.doesNotMatch(guardDemoReply('Det bliver 29500','Tak',facts,scope,true), /29500/);
});
test('separate rooms are added once, explicit areas and ambiguous dimensions are protected', () => {
  const area = (s:string) => extractScopeAndRefusalsFromMessage(s).patch.squareMeters;
  assert.equal(area('Badeværelse på 5 x 4 meter'),20);
  assert.equal(area('Two rooms 5 x 4 m and 3 × 4 m'),32);
  assert.equal(area('5 x 4 meter, actually 18 m²'),18);
  assert.equal(area('5 x 4 x 3 m'),undefined);
  assert.equal(area('5 x 4 cm'),undefined);
});
test('unresolved emergencies persist until resolution or a new enquiry', () => {
  assert.equal(emergencyState('Vand under vasken',true,false),true);
  assert.equal(emergencyState('What about the price?',false,true),true);
  assert.equal(emergencyState('Lækagen er stoppet',false,true),false);
  assert.equal(emergencyState('New project',false,undefined),false);
});
test('staffing comparison wins over unsolicited plan mention',()=>{
  const result = prepareSalesReply([{role:'owner',text:'Hvad koster en fysisk receptionist?'}],'da',
    'En fysisk receptionist koster typisk 24.000–33.000 kr. Vores receptionist koster 2.400 kr.',[],true,false);
  assert.equal(result.showDownsellCards,false);
  assert.equal(result.showCostComparisonCards,true);
});
test('combined binding and headcount questions keep handoff voluntary',()=>{
  const owner='Er der binding, og hvor mange ansatte har I?';
  const result=prepareSalesReply([{role:'owner',text:owner}],'da','Vi kan hjælpe med opkald.',[],false);
  assert.match(result.reply,/ingen binding/);
  assert.match(result.reply,/Scalix Elite/);
  assert.equal(turnActions(owner,result.reply,null).handoff,true);
  assert.equal(turnActions(owner+' Kontakt mig ikke.',result.reply,null).handoff,false);
  assert.equal(turnActions('What does it do?','Try the receptionist now.',null).invite,true);
});

test('waste applies only to materials and never silently increases labour',()=>{
  const facts = receptionistFacts({pricing_catalog:[
    {id:'materials',service:'Flooring materials',unit:'pr. m²',price_dkk:350,vat_included:false},
  ]});
  const material = demoPrice('How much for flooring materials with 10% waste?',facts,{squareMeters:32},false);
  assert.match(material!,/15\.400 kr/);
  assert.match(demoPrice('How much for tiles with 10% waste?',business,{squareMeters:32},false)!,/verify/);
});

test('the emergency record does not hijack the next job, service area or hours', () => {
  for (const text of ['Dækker du Odense?', 'Det er faktisk 9 m²', 'Hvad med en varmepumpe?', 'What are your opening hours?']) {
    assert.equal(emergencyState(text,false,true),false,text);
  }
  assert.equal(emergencyState('Vand under vasken i Odense',true,false),true);
  assert.equal(emergencyState('Det er løst',false,true),false);
});

test('tiled rooms retain the unaffected room after a correction',()=>{
  for (const description of ['Fliser i to rum: 5 x 4 meter og 3 × 4 meter', 'Fliser 5×4 + 3×4']) {
    const a = mergeProjectScope({},extractScopeAndRefusalsFromMessage(description).patch);
    assert.deepEqual(a.scope.roomAreas,[20,12]);
    assert.equal(a.scope.squareMeters,32);
    for(const text of ['4x4 i stedet for 3x4', 'Rum 2 er 4 × 4 meter i stedet for 3 × 4 meter', '4 x 4 instead of 3 x 4']) {
      const b = mergeProjectScope(a.scope,extractScopeAndRefusalsFromMessage(text,a.scope).patch);
      assert.equal(b.scope.squareMeters,36,text);
      assert.deepEqual(b.scope.roomAreas,[20,16]);
      assert.doesNotMatch(guardDemoReply('20 + 16 = 36',text,business,b.scope,true),/\+|=/);
    }
  }
  assert.equal(extractScopeAndRefusalsFromMessage('Fliser på 60 x 60 cm').patch.squareMeters,undefined);
});

test('both languages recognise explicit receptionist-only intent',()=>{
  for(const language of ['da','en'] as const) {
    const da = language==='da';
    const prepared=prepareSalesReply([{role:'owner',text:da?'Kan jeg kun få receptionisten?':'I only want the receptionist.'}],language,
      da?`Ja, receptionist-only koster ${OFFER_RECEPTIONIST_ONLY_EUR} €/md.`:`The receptionist alone costs €${OFFER_RECEPTIONIST_ONLY_EUR} per month.`,[],false,true);
    assert.equal(prepared.showDownsellCards,true);
    assert.equal(prepared.showCostComparisonCards,false);
    assert.deepEqual(prepared.problems,[]);
    assert.doesNotMatch(prepared.reply,/receptionist-only/i);
  }
});

test('crew size questions and team deferrals offer verification without claiming consent',()=>{
  const owner = 'Vi er 9 mand. Er der binding?';
  const answer = prepareSalesReply([{role:'owner',text:owner}],'da','Den fulde løsning har ingen binding.',[],false);
  assert.equal(turnActions(owner,answer.reply,null).handoff,true);
  assert.ok(turnActions(owner,answer.reply,null).gap);
  assert.equal(turnActions('Vi er 9 mand.', 'Tak.',null).handoff,false);
  assert.equal(turnActions('Er det muligt?', 'Det skal teamet bekræfte.',null).handoff,true);
  assert.equal(turnActions('Please do not contact me', 'The team must verify the limit.',null).handoff,false);
  assert.equal(turnActions('How does this work?', 'You can try the receptionist here.', null).invite,true);
  assert.equal(turnActions('I do not want a test', 'Try the receptionist.', null).invite,false);
});

test('Danish liability choices and singular address are preserved',()=>{
  const turn = prepareSalesReply([{role:'owner',text:'Hvem har ansvaret?'}],'da','I godkender tilbuddet.',[],false);
  assert.match(turn.reply,/Du godkender/);
  assert.ok(turn.options.length);
});
