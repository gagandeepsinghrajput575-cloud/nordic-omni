import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nextProspectSetupQuestion,
  placeProspectSetupAnswer,
  prospectSetupQuestions,
} from '../src/lib/showcase/prospect-setup';

test('asks the slots in order and stops when all are answered', () => {
  assert.equal(nextProspectSetupQuestion([])?.key, 'jobs');
  assert.equal(nextProspectSetupQuestion(['Vi tager alle opgaver'])?.key, 'area');
  assert.equal(
    nextProspectSetupQuestion(['Vi tager alle opgaver', 'København', 'Vi ringer altid tilbage']),
    null,
  );
});

test('never re-asks a skipped slot', () => {
  assert.equal(nextProspectSetupQuestion([], { skippedKeys: ['jobs'] })?.key, 'area');
  assert.equal(
    nextProspectSetupQuestion(['Vi tager alle opgaver'], { skippedKeys: ['area'] })?.key,
    'preVisit',
  );
});

test('a later answer behind a skipped slot is not re-asked', () => {
  const answers = placeProspectSetupAnswer([], 1, 'København');
  assert.deepEqual(answers, ['', 'København']);
  // Even without the skip list (for example after a reload) a stored position is resolved.
  assert.equal(nextProspectSetupQuestion(answers)?.key, 'preVisit');
  assert.equal(nextProspectSetupQuestion(answers, { skippedKeys: ['jobs'] })?.key, 'preVisit');
});

test('a declined setup has no next question', () => {
  assert.equal(nextProspectSetupQuestion([], { declined: true }), null);
  assert.equal(nextProspectSetupQuestion(['Vi tager alle opgaver'], { declined: true }), null);
});

test('the question follows the reply language', () => {
  assert.equal(nextProspectSetupQuestion([], { language: 'da' })?.question, prospectSetupQuestions[0][0]);
  assert.equal(nextProspectSetupQuestion([], { language: 'en' })?.question, prospectSetupQuestions[0][1]);
});

test('placing answers keeps earlier positions aligned and ignores unknown slots', () => {
  assert.deepEqual(placeProspectSetupAnswer([''], 0, 'Vi tager alle opgaver'), ['Vi tager alle opgaver']);
  assert.deepEqual(placeProspectSetupAnswer(['A'], 3, 'D'), ['A']);
  assert.deepEqual(placeProspectSetupAnswer(['A', 'B'], 1, 'B2'), ['A', 'B2']);
});
