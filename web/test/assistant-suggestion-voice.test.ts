import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DICTIONARY } from '../src/lib/i18n/locale';

const read = (relPath: string) => readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');

interface Pair {
  da: string;
  en: string;
}

/**
 * Extract statically written t('da', 'en') pairs from a TSX source file.
 * Template literals with interpolation cannot be checked statically and are skipped.
 */
function extractPairs(source: string): Pair[] {
  const pattern = /\bt\(\s*(['"`])((?:(?!\1)[^\\]|\\.)*)\1\s*,\s*(['"`])((?:(?!\3)[^\\]|\\.)*)\3\s*,?\s*\)/gs;
  const pairs: Pair[] = [];
  for (const match of source.matchAll(pattern)) {
    const da = match[2];
    const en = match[4];
    if (da.includes('${') || en.includes('${')) continue;
    pairs.push({ da, en });
  }
  return pairs;
}

const OWNED_SURFACES = [
  'src/components/portal/ClientDirectChatPanel.tsx',
  'src/components/showcase/OwnerAssistantPreview.tsx',
] as const;

test('every assistant suggestion has both a Danish and an English string', () => {
  for (const surface of OWNED_SURFACES) {
    const pairs = extractPairs(read(surface));
    assert.ok(pairs.length > 0, `${surface} should contain localised strings`);
    for (const { da, en } of pairs) {
      assert.ok(da.trim().length > 0, `missing Danish text in ${surface}: ${en}`);
      assert.ok(en.trim().length > 0, `missing English text in ${surface}: ${da}`);
    }
  }
});

test("no assistant suggestion starts from the owner's Jeg/I point of view", () => {
  for (const surface of OWNED_SURFACES) {
    for (const { da, en } of extractPairs(read(surface))) {
      assert.doesNotMatch(da, /^Jeg\b/, `${surface} has an owner-voice Danish suggestion: ${da}`);
      assert.doesNotMatch(en, /^I\b/, `${surface} has an owner-voice English suggestion: ${en}`);
    }
  }
});

test('feedback chips ask the assistant to improve itself, not the owner', () => {
  const pairs = extractPairs(read('src/components/portal/ClientDirectChatPanel.tsx'));
  const feedback = pairs.filter(pair => /gøre dig bedre|make you better/.test(`${pair.da} ${pair.en}`));
  assert.ok(feedback.length >= 2, 'both feedback chips should address the assistant as "you"');
  for (const pair of feedback) {
    assert.match(pair.da, /dig/);
    assert.match(pair.en, /you/);
    assert.doesNotMatch(pair.da, /blive bedre/);
    assert.doesNotMatch(pair.en, /Help me get better/);
  }
});

test('starter prompts are instructions to the assistant, not owner self-talk', () => {
  const source = read('src/components/portal/ClientDirectChatPanel.tsx');
  assert.doesNotMatch(source, /giv mig min to-do liste|give me my to-do list/);
  assert.match(source, /Lav dagens to-do liste ud fra min pipeline/);
  assert.match(source, /Build today's to-do list from my pipeline/);
});

test('the UI dictionary keeps Danish and English in sync', () => {
  const shape = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(shape)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, inner]) => [key, shape(inner)]))
        : typeof value;
  assert.deepEqual(shape(DICTIONARY.da), shape(DICTIONARY.en));
  assert.notDeepEqual(DICTIONARY.da, DICTIONARY.en);
});
