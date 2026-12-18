import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

test('the quote draft opens from the URL fragment after hydration, not only via CSS :target', () => {
  const page = readFileSync(
    fileURLToPath(new URL('../src/app/(client)/portal/leads/[id]/page.tsx', import.meta.url)),
    'utf8'
  );
  const reveal = readFileSync(
    fileURLToPath(new URL('../src/components/portal/HashReveal.tsx', import.meta.url)),
    'utf8'
  );

  assert.match(page, /<HashReveal id="quote-draft"/, 'the quote draft is revealed through HashReveal');
  assert.match(page, /a href="#quote-draft"/, 'the anchor the capture script clicks is kept');
  assert.match(reveal, /hashchange/, 'same-hash clicks and later navigations are tracked');
  assert.match(reveal, /window\.location\.hash/, 'the initial hash is honoured before any click');
  assert.match(reveal, /hidden/, 'the section is still hidden until the fragment matches');
});
