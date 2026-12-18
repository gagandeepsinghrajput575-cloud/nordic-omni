import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  accentSoft,
  embedThemeScript,
  normalizeEmbedAccent,
  normalizeEmbedTheme,
} from '@/lib/theme/embed-theme';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const widget = read('public/widget.js');
const embedPage = read('src/app/embed/[slug]/page.tsx');

// -----------------------------------------------------------------------------
// Launcher: restyled, backwards compatible, forwards the theme
// -----------------------------------------------------------------------------

test('the launcher keeps every existing snippet attribute working', () => {
  for (const attribute of [
    'data-tenant',
    'data-contact',
    'data-mode',
    'data-primary-color',
    'data-label',
    'data-greeting',
  ]) {
    assert.ok(widget.includes(`getAttribute('${attribute}')`), `${attribute} must still be read`);
  }
  // The new theme attribute is optional, never required.
  assert.match(widget, /getAttribute\('data-theme'\)/);
});

test('the launcher resolves an explicit theme first and the OS preference second', () => {
  assert.match(widget, /themeAttr === 'light' \|\| themeAttr === 'dark'/);
  assert.match(widget, /prefers-color-scheme: dark/);
  assert.match(widget, /\? themeAttr : \(prefersDark \? 'dark' : 'light'\)/);
});

test('the launcher wears the portal type and surface palette', () => {
  assert.match(widget, /Satoshi/);
  assert.match(widget, /Inter/);
  // Portal ramp values, inlined because the launcher runs on third-party sites.
  assert.match(widget, /#151618/, 'dark panel');
  assert.match(widget, /#ffffff/, 'light panel');
  assert.match(widget, /#141413/, 'light ink');
  assert.match(widget, /#f2f1ed/, 'dark ink');
  assert.match(widget, /border-radius:20px/, 'portal extra-large radius');
  // The old hard-coded near-black panel must be gone.
  assert.doesNotMatch(widget, /background:#0F1115/);
});

test('the launcher validates the accent and keeps a portal fallback', () => {
  assert.match(widget, /#\(\[0-9a-f\]\{3\}\|\[0-9a-f\]\{6\}\)/i);
  assert.match(widget, /var defaultAccent = theme === 'dark' \? '#e08256' : '#a84323'/);
  // Label ink is chosen by contrast rather than assumed to be white.
  assert.match(widget, /readableInk\(color\)/);
  assert.match(widget, /return onWhite >= onInk \? '#ffffff' : '#141413'/);
});

test('the launcher forwards the resolved theme and accent into the iframe URL', () => {
  assert.match(widget, /'\/embed\/' \+ encodeURIComponent\(tenantSlug\)/);
  assert.match(widget, /\?theme=' \+ encodeURIComponent\(theme\)/);
  assert.match(widget, /&accent=' \+ encodeURIComponent\(color\)/);
});

// -----------------------------------------------------------------------------
// Embed page: sanitised theme + accent before paint
// -----------------------------------------------------------------------------

test('the embed page accepts only a known theme word', () => {
  assert.equal(normalizeEmbedTheme('dark'), 'dark');
  assert.equal(normalizeEmbedTheme(' LIGHT '), 'light');
  assert.equal(normalizeEmbedTheme(['dark', 'light']), 'dark');
  for (const junk of ['', 'sepia', 'dark;alert(1)', null, undefined, 7, {}]) {
    assert.equal(normalizeEmbedTheme(junk), null, `${String(junk)} must be ignored`);
  }
});

test('the embed page accepts only a plain hex accent', () => {
  assert.equal(normalizeEmbedAccent('#A84323'), '#a84323');
  assert.equal(normalizeEmbedAccent('#abc'), '#aabbcc');
  assert.equal(normalizeEmbedAccent('  #e08256  '), '#e08256');
  assert.equal(normalizeEmbedAccent(['#fff', '#000']), '#ffffff');
  for (const junk of ['', 'red', '#12', '#12345', '#1234567', "#fff');alert(1)", null, undefined]) {
    assert.equal(normalizeEmbedAccent(junk), null, `${String(junk)} must be ignored`);
  }
});

test('the soft accent tint follows the surface it sits on', () => {
  assert.equal(accentSoft('#a84323', 'light'), 'rgba(168, 67, 35, 0.08)');
  assert.equal(accentSoft('#a84323', 'dark'), 'rgba(168, 67, 35, 0.12)');
});

test('the pre-paint script is omitted when nothing valid was passed', () => {
  assert.equal(embedThemeScript(null, null), null);
  // Junk normalises to null before reaching the script.
  assert.equal(embedThemeScript(normalizeEmbedTheme('sepia'), normalizeEmbedAccent('red')), null);
});

test('the pre-paint script applies the theme and accent to the document element', () => {
  const script = embedThemeScript('dark', '#e08256');
  assert.ok(script);
  assert.match(script, /r\.dataset\.theme='dark'/);
  assert.match(script, /r\.classList\.remove\('light','dark'\);r\.classList\.add\('dark'\)/);
  assert.match(script, /r\.style\.colorScheme='dark'/);
  assert.match(script, /setProperty\('--accent-primary','#e08256'\)/);
  assert.match(script, /setProperty\('--accent-soft','rgba\(224, 130, 86, 0\.12\)'\)/);
  // Interpolated values stay inside their validated alphabet.
  assert.doesNotMatch(script, /[<>]/);
});

test('the embed page wires the validated values in before the chat paints', () => {
  assert.match(embedPage, /normalizeEmbedTheme\(resolvedSearchParams\?\.theme\)/);
  assert.match(embedPage, /normalizeEmbedAccent\(resolvedSearchParams\?\.accent\)/);
  assert.match(embedPage, /embedThemeScript\(embedTheme, embedAccent\)/);
  assert.match(embedPage, /dangerouslySetInnerHTML=\{\{ __html: themeScript \}\}/);
  // The local surface keeps the choice even after ThemeProvider hydrates.
  assert.match(embedPage, /theme-\$\{embedTheme\}/);
  assert.match(embedPage, /'--accent-primary': embedAccent/);
});
