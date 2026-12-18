import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, extname, join, relative } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..');
const repoRoot = join(webRoot, '..');
const read = (path: string) => readFileSync(join(webRoot, path), 'utf8');
const exists = (path: string) => existsSync(join(webRoot, path));

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (['node_modules', '.next', '.next-dev', '.git'].includes(entry)) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...sourceFiles(full));
    else if (['.ts', '.tsx', '.js', '.jsx', '.mjs'].includes(extname(entry))) out.push(full);
  }
  return out;
}

const sources = sourceFiles(join(webRoot, 'src')).map((file) => ({
  file: relative(repoRoot, file),
  text: readFileSync(file, 'utf8'),
}));

function importersOf(moduleName: string): string[] {
  const pattern = new RegExp(`(?:from\\s*['"][^'"]*${moduleName}['"]|import\\(\\s*['"][^'"]*${moduleName}['"])`);
  return sources.filter(({ text }) => pattern.test(text)).map(({ file }) => file);
}

test('unreachable client-facing modules stay deleted', () => {
  // ShowcaseExperience and useBrowserVoice were restored on 2026-12-17 for the
  // classic voice-first showcase (?view=classic) and are reachable again.
  for (const path of [
    'src/components/showcase/OwnerSetupAssistant.tsx',
    'src/components/showcase/ProspectReceptionistPreview.tsx',
    'src/components/portal/owner-story/OwnerStoryStage.tsx',
    'src/components/portal/owner-story/ownerStoryData.ts',
    'src/components/leads/PipelineIntelligenceHeader.tsx',
  ]) {
    assert.equal(exists(path), false, `${path} must be deleted`);
  }
});

test('no live source imports the deleted modules', () => {
  for (const moduleName of [
    'OwnerSetupAssistant', 'ProspectReceptionistPreview',
    'OwnerStoryStage', 'PipelineIntelligenceHeader',
  ]) {
    assert.deepEqual(importersOf(moduleName), [], `${moduleName} must have zero live importers`);
  }
});

test('modules kept for a live consumer are still present', () => {
  // Live in the showcase settings surface.
  assert.equal(exists('src/components/showcase/ShowcaseSettingsPreview.tsx'), true);
  // Kept: web/test/design-system.test.ts reads and asserts this module.
  assert.equal(exists('src/components/ui/motion.tsx'), true);
  // Kept: the root test/showcase-checklist.test.ts imports the engine.
  assert.equal(exists('src/lib/showcase/owner-assistant-engine.ts'), true);
});

test('client_chat_messages is no longer mirrored from agency_client_messages', () => {
  for (const path of ['src/lib/db/client-chat.ts', 'src/lib/db/trusted-records.ts']) {
    const source = read(path);
    assert.doesNotMatch(source, /client_chat_messages/, `${path} must not write the mirror`);
    assert.match(source, /agency_client_messages/, `${path} must keep the real table`);
  }
});

test('the unused LiveKit React components dependency is gone', () => {
  const pkg = JSON.parse(read('package.json')) as { dependencies?: Record<string, string> };
  assert.equal(pkg.dependencies?.['@livekit/components-react'], undefined);
});

test('globally orphaned CSS classes are removed but live and dynamic ones remain', () => {
  const css = read('src/app/globals.css');
  for (const orphan of [
    'animate-rise', 'app-sidebar', 'app-toolbar', 'auth-demo', 'call-wrap',
    'el-glass-soft', 'mode-chip', 'nav-indicator', 'page-enter', 'rule-accent',
    'showcase-facts', 'showcase-video-guide', 'showcase-video-replay',
    'theme-option', 'theme-switcher', 'workspace-switcher',
  ]) {
    assert.doesNotMatch(css, new RegExp(`\\.${orphan}(?![\\w-])`), `.${orphan} must be removed`);
  }
  // Still live.
  assert.match(css, /\.enter\b/);
  assert.match(css, /\.showcase-video-scrim\b/);
  // Dynamically composed from a template, so the literal never appears in JSX.
  for (const dynamic of ['badge-accent', 'badge-danger', 'notice-success', 'devc-tok-num']) {
    assert.match(css, new RegExp(`\\.${dynamic}(?![\\w-])`), `.${dynamic} is built dynamically and must stay`);
  }
});
