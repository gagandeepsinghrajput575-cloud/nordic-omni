import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answeredSetupSlots,
  isSetupComplete,
  parseCachedProspectState,
  setupAnswerRows,
} from '../src/components/showcase/ProspectJourneyAssistant';

test('setup completion needs three answers and every one non-empty', () => {
  assert.equal(isSetupComplete([]), false);
  assert.equal(isSetupComplete(['Murer', 'København']), false);
  assert.equal(isSetupComplete(['Murer', 'København', '   ']), false);
  assert.equal(isSetupComplete(['Murer', '', 'Vi ringer altid']), false);
  assert.equal(isSetupComplete(['Murer', 'København', 'Vi ringer altid']), true);
});

test('progress slots light per answered non-empty slot, not as a prefix', () => {
  assert.deepEqual(answeredSetupSlots([]), [false, false, false]);
  assert.deepEqual(answeredSetupSlots(['Murer']), [true, false, false]);
  assert.deepEqual(answeredSetupSlots(['', 'København']), [false, true, false]);
  assert.deepEqual(answeredSetupSlots(['Murer', '', 'Vi ringer altid']), [true, false, true]);
});

test('empty positional markers are skipped rows, not blank answer cards', () => {
  const rows = setupAnswerRows(['Murer', '', '   ', 'Ekstra']);
  assert.deepEqual(rows.map((row) => row.skipped), [false, true, true, false]);
  assert.deepEqual(rows.map((row) => row.index), [0, 1, 2, 3]);
});

test('the cached session restores skipped keys and drops unknown ones', () => {
  const cached = parseCachedProspectState(
    JSON.stringify({
      token: 'tok_123',
      answers: ['Murer', ''],
      setupDeclined: false,
      skippedKeys: ['area', 'bogus', 42],
    }),
  );
  assert.deepEqual(cached, {
    token: 'tok_123',
    answers: ['Murer', ''],
    setupDeclined: false,
    skippedKeys: ['area'],
  });
});

test('a legacy cache without skipped keys still hydrates', () => {
  const cached = parseCachedProspectState(
    JSON.stringify({ token: 'tok_123', answers: ['Murer'], setupDeclined: true }),
  );
  assert.deepEqual(cached, {
    token: 'tok_123',
    answers: ['Murer'],
    setupDeclined: true,
    skippedKeys: [],
  });
});

test('malformed or missing cache is ignored', () => {
  assert.equal(parseCachedProspectState(null), null);
  assert.equal(parseCachedProspectState('not json'), null);
  assert.equal(parseCachedProspectState('null'), null);
});
