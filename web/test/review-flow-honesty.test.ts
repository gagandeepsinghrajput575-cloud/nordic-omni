import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('review copy is honest: the owner sends/shares, nothing is sent automatically', () => {
  const button = read('src/components/portal/AskReviewButton.tsx');
  const form = read('src/app/(client)/portal/settings/BusinessDetailsForm.tsx');
  const actions = read('src/lib/copilot/tenant-actions.ts');

  for (const [name, src] of [
    ['AskReviewButton.tsx', button],
    ['BusinessDetailsForm.tsx', form],
    ['tenant-actions.ts', actions],
  ] as const) {
    assert.doesNotMatch(src, /Send automatisk den høflige anmeldelsesbesked/, `${name} still claims automatic sending`);
    assert.doesNotMatch(src, /triggered automatically/, `${name} still claims automatic triggering`);
    assert.doesNotMatch(src, /Sender en høflig besked med direkte anmeldelses-popup/, `${name} still claims it sends a message`);
    assert.doesNotMatch(src, /Sends a polite message that opens a quick review popup/, `${name} still claims it sends a message`);
  }

  assert.match(button, /Du sender eller deler den selv/);
  assert.match(button, /You send or share it yourself/);
  assert.match(form, /Der sendes intet automatisk/);
  assert.match(form, /Nothing is sent automatically/);
  assert.match(actions, /Der sendes intet automatisk/);
  assert.match(actions, /Nothing is sent automatically/);

  // Review submissions remain the customer's own write; the copilot never writes google_reviews.
  assert.doesNotMatch(actions, /(?:insert\s+into|update)\s+public\.google_reviews/i);
});

test('review link request asks first and never mints a token before confirmation', () => {
  const actions = read('src/lib/copilot/tenant-actions.ts');
  const start = actions.indexOf('3b-1b.');
  const end = actions.indexOf('3b-1c.');
  assert.ok(start >= 0 && end > start, 'review link section must exist');
  const section = actions.slice(start, end);

  assert.match(section, /reviewLinkCompletionState\(/);
  assert.match(section, /stagePendingReviewLink\(/);
  assert.match(section, /reviewLinkAskReply\(/);
  assert.doesNotMatch(section, /signReviewToken\(/);

  assert.match(actions, /payload\.kind === 'review_link'/);
  assert.match(actions, /confirmPendingReviewLink\(/);
});

test('review link trigger engages for a named or tagged customer', () => {
  const actions = read('src/lib/copilot/tenant-actions.ts');
  assert.match(actions, /if \(input\.leadQuestion && !reviewLinkRequested\) return null;/);
  assert.match(actions, /resolveContactIdForReviewLink\(/);
  assert.match(actions, /input\.contactId \?\?/);

  const childScript = `
    import assert from 'node:assert/strict';
    import { isReviewLinkRequest, reviewLinkContactHint } from './src/lib/copilot/tenant-actions.ts';

    assert.equal(isReviewLinkRequest('send anmeldelseslink til Mette Hansen'), true);
    assert.equal(isReviewLinkRequest('@Mette Hansen send anmeldelseslink'), true);
    assert.equal(isReviewLinkRequest('kan du sende et anmeldelseslink?'), true);
    assert.equal(isReviewLinkRequest('hvad koster en rejse?'), false);

    assert.equal(reviewLinkContactHint('@Mette Hansen send anmeldelseslink'), 'Mette Hansen');
    assert.equal(reviewLinkContactHint('send anmeldelseslink til Mette Hansen'), 'Mette Hansen');
    assert.equal(reviewLinkContactHint('send anmeldelseslink til @Mette'), 'Mette');
    assert.equal(reviewLinkContactHint('send anmeldelseslink til kunden Mette Hansen'), 'Mette Hansen');
  `;
  execFileSync(
    process.execPath,
    [
      '--conditions=react-server',
      ...process.execArgv.filter((arg) => arg !== '--test' && !arg.startsWith('--test-')),
      '--input-type=module',
      '-e',
      childScript,
    ],
    { cwd: process.cwd(), encoding: 'utf8' },
  );
});

test('review link state and copy logic', () => {
  const childScript = `
    import assert from 'node:assert/strict';
    import {
      reviewLinkCompletionState,
      reviewLinkAskReply,
      reviewLinkNeedsCompletedJobReply,
      reviewLinkPreparedReply,
    } from './src/lib/copilot/tenant-actions.ts';

    assert.equal(
      reviewLinkCompletionState({ hasCompletedJob: true, pipelineStage: 'closed_won', hasCompletedQuote: false }),
      'ready',
    );
    assert.equal(
      reviewLinkCompletionState({ hasCompletedJob: false, pipelineStage: 'closed_won', hasCompletedQuote: false }),
      'can_complete_job',
    );
    assert.equal(
      reviewLinkCompletionState({ hasCompletedJob: false, pipelineStage: 'qualified', hasCompletedQuote: true }),
      'can_complete_job',
    );
    assert.equal(
      reviewLinkCompletionState({ hasCompletedJob: false, pipelineStage: 'qualified', hasCompletedQuote: false }),
      'needs_completed_job',
    );

    const readyDa = reviewLinkAskReply(true, 'ready');
    assert.match(readyDa, /Skal jeg gøre anmeldelseslinket klar til at sende\\?/);
    assert.match(readyDa, /Intet sendes automatisk/);
    assert.doesNotMatch(readyDa, /automatisk sendt|sender automatisk|har sendt|er blevet sendt/);

    const completeDa = reviewLinkAskReply(true, 'can_complete_job');
    assert.match(completeDa, /Skal jeg gøre anmeldelseslinket klar til at sende\\?/);
    assert.match(completeDa, /markerer jeg opgaven som udført/);
    assert.match(completeDa, /Intet sendes automatisk/);

    const readyEn = reviewLinkAskReply(false, 'ready');
    assert.match(readyEn, /Should I prepare the review link to send\\?/);
    assert.match(readyEn, /Nothing is sent automatically/);

    const fallback = reviewLinkNeedsCompletedJobReply(true);
    assert.equal(fallback.split('\\n').length, 1, 'fallback must stay one line');
    assert.match(fallback, /Markér opgaven som udført/);

    const prepared = reviewLinkPreparedReply(true, true, '/review/test-token');
    assert.match(prepared, /Opgaven er nu markeret som udført/);
    assert.match(prepared, /\\/review\\/test-token/);
    assert.match(prepared, /Intet er sendt/);
    assert.doesNotMatch(prepared, /automatisk sendt|sender automatisk|har sendt|er blevet sendt/);

    const preparedExisting = reviewLinkPreparedReply(false, false, '/review/test-token');
    assert.match(preparedExisting, /Here is the prepared review message/);
    assert.match(preparedExisting, /Nothing has been sent/);
  `;
  execFileSync(
    process.execPath,
    [
      '--conditions=react-server',
      ...process.execArgv.filter((arg) => arg !== '--test' && !arg.startsWith('--test-')),
      '--input-type=module',
      '-e',
      childScript,
    ],
    { cwd: process.cwd(), encoding: 'utf8' },
  );
});
