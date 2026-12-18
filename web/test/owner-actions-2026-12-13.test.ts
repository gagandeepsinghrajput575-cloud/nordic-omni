import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

test('owner AI chat keeps the make-the-assistant-better action and quick voice notes', () => {
  const panel = read('src/components/portal/ClientDirectChatPanel.tsx');
  assert.match(panel, /Hjælp mig med at gøre dig bedre/);
  assert.match(panel, /Help me make you better/);
  assert.match(panel, /function toggleVoiceInput/);
  assert.match(panel, /aria-pressed=\{listening\}/);
  // Voice input respects the active language and is offered only when supported.
  assert.match(panel, /effectiveDanish \? 'da-DK' : 'en-GB'/);
  assert.match(panel, /\{voiceSupported \?/);
});

test('review flow uses the company page link and never claims automatic sending', () => {
  const button = read('src/components/portal/AskReviewButton.tsx');
  assert.match(button, /googleReviewUrl/);
  assert.match(button, /Vores side: \$\{googleReviewUrl\}/);
  assert.doesNotMatch(button, /sender denne besked automatisk/);
  assert.match(button, /Der sendes intet, før du selv sender/);
  // Google policy: an honest review may be requested, but no incentive or rating steering.
  assert.doesNotMatch(button, /gavekort|rabat|discount|incentive|5 stjerner|five stars/i);
});

test('the Layout 1 revert guide exists and documents the shell', () => {
  const guideUrl = new URL('../../docs/ui-layout-1.md', import.meta.url);
  assert.ok(existsSync(guideUrl));
  const guide = readFileSync(guideUrl, 'utf8');
  assert.match(guide, /264 px/);
  assert.match(guide, /AppShell/);
  assert.match(guide, /Rules for any change/);
});
