import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const widget = read('public/widget.js');
const promptEditor = read('src/app/(agency)/agency/clients/[id]/PromptEditor.tsx');
const nextConfig = read('next.config.mjs');

// -----------------------------------------------------------------------------
// Cache busting
// -----------------------------------------------------------------------------

test('the install snippet pins the widget version', () => {
  assert.match(promptEditor, /const WIDGET_VERSION = '[^']+';/);
  assert.match(promptEditor, /src="\$\{origin\}\/widget\.js\?v=\$\{WIDGET_VERSION\}"/);
});

test('widget.js is revalidated instead of cached forever', () => {
  assert.match(nextConfig, /source: '\/widget\.js'/);
  assert.match(nextConfig, /key: 'Cache-Control'/);
  assert.match(nextConfig, /max-age=\d+/);
  assert.match(nextConfig, /must-revalidate|no-cache/);
});

test('the launcher resolves its origin without the version query', () => {
  // URL.origin drops the path and query, so `?v=` cannot leak into iframe URLs.
  assert.match(widget, /origin = new URL\(script\.src, window\.location\.href\)\.origin/);
  assert.doesNotMatch(widget, /script\.src\.(split|slice|replace|substring|indexOf)/);
});

// -----------------------------------------------------------------------------
// Dialog accessibility
// -----------------------------------------------------------------------------

test('the panel is a modal dialog', () => {
  assert.match(widget, /panel\.setAttribute\('role', 'dialog'\)/);
  assert.match(widget, /panel\.setAttribute\('aria-modal', 'true'\)/);
  assert.match(widget, /panel\.setAttribute\('tabindex', '-1'\)/);
});

test('opening the panel moves focus into it and closing returns focus', () => {
  assert.match(widget, /panel\.focus\(\);/);
  assert.match(widget, /if \(panel\.contains\(document\.activeElement\)\) button\.focus\(\);/);
  // Escape still closes and refocuses the launcher.
  assert.match(widget, /event\.key === 'Escape' && open\) \{ setOpen\(false\); button\.focus\(\); \}/);
});

test('Tab and Shift+Tab cycle within the panel', () => {
  assert.match(widget, /panel\.addEventListener\('keydown'/);
  assert.match(widget, /event\.key !== 'Tab'/);
  assert.match(widget, /event\.shiftKey/);
  assert.match(widget, /event\.preventDefault\(\);\s*last\.focus\(\);/);
  assert.match(widget, /event\.preventDefault\(\);\s*first\.focus\(\);/);
});

// -----------------------------------------------------------------------------
// Greeting teaser
// -----------------------------------------------------------------------------

test('the greeting teaser opens the panel through a real button', () => {
  const teaserBlock = widget.slice(widget.indexOf('var teaser = null;'), widget.indexOf('var button = document.createElement'));
  assert.ok(teaserBlock.length > 0);
  assert.match(teaserBlock, /var teaserOpen = document\.createElement\('button'\);/);
  assert.match(teaserBlock, /teaserOpen\.type = 'button';/);
  assert.match(teaserBlock, /teaserOpen\.addEventListener\('click', function \(\) \{ setOpen\(true\); \}\);/);
  // The dismiss control is a sibling, never nested inside the opener button.
  assert.match(teaserBlock, /teaser\.appendChild\(teaserOpen\);\s*teaser\.appendChild\(teaserClose\);/);
});
