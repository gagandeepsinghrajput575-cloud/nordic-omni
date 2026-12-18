import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pipelineValueDkk } from '../src/lib/db/queries';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

const overviewSource = () => read('src/components/portal/PortalOverview.tsx');
const leadsSource = () => read('src/app/(client)/portal/leads/page.tsx');
const boardSource = () => read('src/components/portal/CallerDirectory.tsx');

test('Today stat tiles navigate to the board', () => {
  const source = overviewSource();
  assert.match(source, /const boardHref = .*'\/portal\/leads'/);
  assert.match(source, /const bookedBoardHref = .*'\/portal\/leads\?stage=booked'/);
  assert.match(source, /href=\{bookedBoardHref\}/);
  assert.match(source, /href=\{boardHref\}/);
  assert.equal((source.match(/<Stat\b/g) ?? []).length, 2, 'both tiles stay real Stat tiles');
  assert.match(source, /min-h-11/);
});

test('Leads & Pipeline stat boxes are links into the board', () => {
  const source = leadsSource();
  assert.equal((source.match(/className="card-interactive/g) ?? []).length, 3);
  assert.doesNotMatch(source, /<div className="card-interactive/);
  assert.match(source, /href="\/portal\/leads"/);
  assert.match(source, /href="\/portal\/leads\?stage=closed_won"/);
  assert.match(source, /min-h-11/);
});

test('?stage focuses the column without sorting cards', () => {
  const source = boardSource();
  assert.match(source, /const \[focusStage, setFocusStage\]/);
  assert.match(source, /setFocusStage\(initialStage\)/);
  assert.match(source, /columnRefs/);
  assert.match(source, /scrollIntoView\(/);
  assert.match(source, /inline: 'center'/);
  assert.match(source, /data-focused=/);
  assert.doesNotMatch(source, /\.sort\(/);
});

test('pipeline value follows a price change and a new contact', () => {
  const base = [{ estimated_value_dkk: 4_000, pipeline_stage: 'qualified' }];
  const before = pipelineValueDkk(base);

  const repriced = pipelineValueDkk([{ estimated_value_dkk: 6_500, pipeline_stage: 'qualified' }]);
  assert.equal(repriced, before + 2_500, 'editing a price moves the total');

  const withNewContact = pipelineValueDkk([
    ...base,
    { estimated_value_dkk: 1_200, pipeline_stage: 'new_lead' },
  ]);
  assert.equal(withNewContact, before + 1_200, 'a new contact with a disclosed price moves the total');

  // The pipeline view may exclude lost deals, but the exclusion is still derived
  // from the current rows rather than a stored number.
  assert.equal(
    pipelineValueDkk(
      [
        { estimated_value_dkk: 900, pipeline_stage: 'booked' },
        { estimated_value_dkk: 500, pipeline_stage: 'closed_lost' },
      ],
      { excludeClosedLost: true },
    ),
    900,
  );
});

test('overview pipeline total is derived from contacts on every read', () => {
  const source = read('src/lib/db/queries.ts');
  const start = source.indexOf('export async function getTenantOverview');
  assert.ok(start > -1);
  const fn = source.slice(start, start + 1_400);
  assert.match(fn, /from contacts/);
  assert.match(fn, /sum\(estimated_value_dkk\)/);
  assert.match(fn, /pipeline_stage <> 'closed_lost'/);
  assert.doesNotMatch(fn, /cache\(/);
  assert.doesNotMatch(source, /export const getTenantOverview = cache\(/);
});

test('owner-facing lead score is renamed to lead quality with the number first', () => {
  const feedback = read('src/components/ui/feedback.tsx');
  assert.match(feedback, /label = 'Lead quality'/);
  assert.doesNotMatch(feedback, /Lead score/);
  assert.ok(
    feedback.indexOf('{score}</span>') < feedback.indexOf('h-1.5 w-16'),
    'the score number renders before the bar',
  );

  const board = boardSource();
  assert.match(board, /dict\.labels\.leadQuality/);
  assert.match(board, /label=\{`\$\{contact\.lead_score\} · \$\{dict\.labels\.leadQuality\}`\}/);
  assert.doesNotMatch(board, /Kvalificeringsscore/);

  const locale = read('src/lib/i18n/locale.ts');
  assert.match(locale, /leadQuality: 'Kundekvalitet'/);
  assert.match(locale, /leadQuality: 'Lead quality'/);
  assert.match(locale, /quality: 'Kvalitet'/);
  assert.match(locale, /quality: 'Quality'/);
});
