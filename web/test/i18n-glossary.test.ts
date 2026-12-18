import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GLOSSARY } from '../src/lib/i18n/glossary';
import { Term } from '../src/components/ui/Term';

// Next injects the automatic JSX runtime; tsx compiles these sources with the
// classic runtime, so give the classic runtime its global React.
(globalThis as { React?: typeof React }).React = React;

const EXPECTED_KEYS = [
  'pipeline',
  'lead',
  'caller',
  'workspace',
  'offer',
  'estimate',
  'inspection',
  'escalation',
  'stage',
  'receptionist',
  'aiAssistant',
  'knowledgeBase',
] as const;

test('glossary covers every portal term in both languages', () => {
  assert.deepEqual(Object.keys(GLOSSARY).sort(), [...EXPECTED_KEYS].sort());
  for (const key of EXPECTED_KEYS) {
    const entry = GLOSSARY[key];
    assert.ok(entry.term.trim().length > 0, `${key} has a term name`);
    assert.ok(entry.da.trim().length > 0, `${key} has a Danish definition`);
    assert.ok(entry.en.trim().length > 0, `${key} has an English definition`);
    assert.notEqual(entry.da, entry.en, `${key} keeps the two languages distinct`);
  }
});

test('Term renders the word with a native details explanation, Danish first', () => {
  const html = renderToStaticMarkup(
    React.createElement(Term, { k: 'pipeline' }, 'Pipeline'),
  );
  assert.match(html, /Pipeline/);
  assert.match(html, /<details/);
  assert.match(html, /<summary/);
  assert.match(html, /aria-label="Forklaring: Pipeline"/);
  assert.match(html, /lang="da"/);
  assert.match(html, /lang="en"/);
  assert.ok(
    html.indexOf('lang="da"') < html.indexOf('lang="en"'),
    'the Danish block is rendered before the English one',
  );
  assert.ok(html.includes(GLOSSARY.pipeline.da), 'Danish definition is rendered');
  assert.ok(html.includes(GLOSSARY.pipeline.en), 'English definition is rendered');
});

test('Term defaults its label to the glossary term name', () => {
  const html = renderToStaticMarkup(React.createElement(Term, { k: 'caller' }));
  assert.match(html, /Caller/);
  assert.match(html, /aria-label="Forklaring: Caller"/);
});
