import test from 'node:test';
import assert from 'node:assert/strict';
import { buyerGuidance, classifyBuyer } from '../src/lib/showcase/sales-reply';

test('a haggling or doubting prospect is read as skeptical', () => {
  assert.equal(classifyBuyer([{ role: 'owner', text: 'Det er da for dyrt - kan du gøre det billigere?' }]), 'skeptical');
  assert.equal(classifyBuyer([{ role: 'owner', text: 'Hvordan ved jeg at det ikke bare er snyd? Har I garanti?' }]), 'skeptical');
  assert.equal(classifyBuyer([
    { role: 'assistant', text: 'Hej' },
    { role: 'owner', text: 'Alle siger det er for dyrt, hvorfor skal jeg betale mere?' },
  ]), 'skeptical');
});

test('a plainly curious or testing prospect stays normal', () => {
  assert.equal(classifyBuyer([{ role: 'owner', text: 'Okay, hvordan virker det hvis kunden ringer om aftenen?' }]), 'normal');
  assert.equal(classifyBuyer([{ role: 'owner', text: 'Jeg vil gerne prøve at se hvordan den svarer på dansk' }]), 'normal');
  assert.equal(classifyBuyer([]), 'normal');
});

test('a bare price complaint counts as haggling', () => {
  assert.equal(classifyBuyer([{ role: 'owner', text: 'Det er dyrt.' }]), 'skeptical');
  assert.equal(classifyBuyer([{ role: 'owner', text: 'That is expensive.' }]), 'skeptical');
});

test('each profile carries different closing instructions', () => {
  const skeptical = buyerGuidance('skeptical');
  assert.match(skeptical, /never discount below the hard floor/);
  assert.match(skeptical, /never promise rankings or results/);
  assert.match(skeptical, /concrete proof/);
  const normal = buyerGuidance('normal');
  assert.match(normal, /Answer the question first/);
  assert.match(normal, /one small step/);
});
