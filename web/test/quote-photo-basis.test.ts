import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveInspectionBasis } from '../src/lib/quotes/quote-assistant';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('requested photo ids decide the inspection basis; recent media only backs a quote with no photo ids', () => {
  const matched = [{ id: 'a' }, { id: 'b' }];
  const recent = [{ id: 'r1' }, { id: 'r2' }];

  assert.deepEqual(resolveInspectionBasis(2, matched, recent), { id: 'a' });
  // Every requested id was foreign or unknown: an unrelated recent photo must not leak in.
  assert.equal(resolveInspectionBasis(2, [null, undefined], recent), null);
  // No requested ids at all: the most recent inspection is the legitimate basis.
  assert.deepEqual(resolveInspectionBasis(0, [], recent), { id: 'r1' });
  assert.equal(resolveInspectionBasis(0, [], []), null);
});

test('the quote draft forwards the contact photo ids and survives an endpoint without photo support', () => {
  const form = read('src/components/portal/QuoteDraftForm.tsx');
  assert.match(form, /photoIds\?: string\[\]/);
  assert.match(form, /\.\.\.\(photoIds\.length > 0 \? \{ photoIds \} : \{\}\)/);
  assert.match(form, /delete withoutPhotos\.photoIds/);
  assert.match(form, /result\.error\.includes\('photoIds'\)/);
});

test('the term explanation escapes clipping ancestors instead of relying on overflow', () => {
  const term = read('src/components/ui/Term.tsx');
  assert.match(term, /createPortal/);
  assert.match(term, /document\.body/);
  assert.match(term, /position: 'fixed'/);
});

test('the dock review chip promises preparation, not automatic sending', () => {
  const chat = read('src/components/portal/ClientDirectChatPanel.tsx');
  assert.doesNotMatch(chat, /Send anmeldelseslink/);
  assert.doesNotMatch(chat, /Send review link/);
  assert.match(chat, /Gør anmeldelseslink klar/);
  assert.match(chat, /Prepare review link/);
});
