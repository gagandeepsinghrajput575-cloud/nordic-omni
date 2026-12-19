import test from 'node:test';
import assert from 'node:assert/strict';
import { closeStage } from '../src/lib/showcase/sales-reply';

const owner = (text: string) => ({ role: 'owner' as const, text });
const assistant = (text: string) => ({ role: 'assistant' as const, text });

test('the first reply is open, and the ladder qualifies once the assistant has replied', () => {
  assert.equal(closeStage([], 0), 'open');
  assert.equal(closeStage([owner('Vi kigger på en løsning til vores opkald')], 0), 'open');
  assert.equal(closeStage([
    owner('Vi kigger på en løsning til vores opkald'),
    assistant('Hvad tager I af opgaver?'),
    owner('Vi tager alle opgaver'),
  ], 0), 'qualify');
});

test('zero or partial setup keeps the first reply open', () => {
  assert.equal(closeStage([owner('Hvordan virker det?')], 0), 'open');
  assert.equal(closeStage([owner('Hvordan virker det?')], 2), 'open');
});

test('all three slots confirmed moves to prove, then offer once proof was shown', () => {
  const turns = [
    owner('Vi tager alle opgaver'),
    assistant('Tak. Hvordan kan receptionisten hjælpe?'),
    owner('Den skal tage telefonen'),
  ];
  assert.equal(closeStage(turns, 3), 'prove');
  assert.equal(closeStage([...turns, assistant('Vil du prøve testen med dine egne regler?')], 3), 'offer');
});

test('an explicit price question is offer even before setup is complete', () => {
  assert.equal(closeStage([owner('Hvad koster det om måneden?')], 0), 'offer');
  assert.equal(closeStage([owner('What does it cost?')], 1), 'offer');
});

test('an explicit buy intent is close', () => {
  assert.equal(closeStage([owner('Jeg vil gerne købe den nu')], 3), 'close');
  assert.equal(closeStage([owner('Let’s do it')], 0), 'close');
});

test('a contractor talking about their own quotes is not a price intent', () => {
  assert.equal(closeStage([assistant('Hej!'), owner('Vi bruger meget tid på tilbud til kunder')], 0), 'qualify');
});

test('the ladder never regresses after a price turn', () => {
  const price = [owner('Hvad koster det?'), assistant('Det koster 450 euro om måneden.')];
  assert.equal(closeStage(price, 0), 'offer');
  assert.equal(closeStage([...price, owner('Okay, det lyder egentlig fint')], 0), 'offer');
});

test('close stays reached and wins over a later price turn', () => {
  const bought = [owner('Jeg vil gerne købe den'), assistant('Tak!')];
  assert.equal(closeStage(bought, 0), 'close');
  assert.equal(closeStage([...bought, owner('Hvad koster det?')], 0), 'close');
});
