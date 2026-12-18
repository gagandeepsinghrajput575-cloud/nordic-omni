import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { greetingFor, greetingKeyFor } from '../src/lib/i18n/greeting';

const read = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

const at = (hour: number, minute = 0) => new Date(2026, 0, 15, hour, minute, 0);

test('greeting keys follow the local hour with clean boundaries', () => {
  const cases: Array<[number, string]> = [
    [4, 'night'],
    [5, 'morning'],
    [11, 'morning'],
    [12, 'afternoon'],
    [16, 'afternoon'],
    [17, 'evening'],
    [21, 'evening'],
    [22, 'night'],
    [0, 'night'],
  ];
  for (const [hour, key] of cases) {
    assert.equal(greetingKeyFor(at(hour)), key, `${hour}:00 should be ${key}`);
  }
});

test('greeting speaks Danish and English with the right emoji', () => {
  assert.equal(greetingFor(at(7), 'da', 'Lars Hansen').text, 'God morgen, Lars ☀️');
  assert.equal(greetingFor(at(13), 'da', 'Lars Hansen').text, 'God eftermiddag, Lars 🌤️');
  assert.equal(greetingFor(at(18), 'en', 'Lars Hansen').text, 'Good evening, Lars 🌇');
  assert.equal(greetingFor(at(23), 'en', 'Lars Hansen').text, 'Good night, Lars 🌙');
  assert.equal(greetingFor(at(23), 'da', null).text, 'Godnat 🌙');
});

test('greeting can follow a tenant time zone instead of the server clock', () => {
  // 11:30 UTC is 12:30 in Copenhagen (winter), i.e. afternoon.
  const utc = new Date('2026-01-15T11:30:00Z');
  assert.equal(greetingKeyFor(utc, 'Europe/Copenhagen'), 'afternoon');
  assert.equal(greetingKeyFor(new Date('2026-01-15T04:30:00Z'), 'Europe/Copenhagen'), 'morning');
});

test('Today is the greeting, emergency, two stats and notifications', () => {
  const overview = read('src/components/portal/PortalOverview.tsx');
  assert.match(overview, /greetingFor\(new Date\(\), locale, ownerName/);
  assert.match(overview, /stage=dire_escalated/);
  assert.match(overview, /Immediate attention required/);
  assert.match(overview, /nordic_pwa_install_dismissed/);
  assert.match(overview, /#customer-conversation/);
  assert.match(overview, /\?escalation=\$\{escalation\.id\}/);
  assert.equal((overview.match(/<Stat\b/g) ?? []).length, 2);
  // Removed from Today: promo banner, 4-stat block, pipeline card, footnote.
  assert.doesNotMatch(overview, /title="Pipeline"/);
  assert.doesNotMatch(overview, /Dit morgenoverblik/);
  assert.doesNotMatch(overview, /Tal opdateres ved hver sidevisning/);
  assert.doesNotMatch(overview, /previewChatHref \?\? "\/portal\/chat"/);
});

test('the client shell renders a phone tab bar with one sliding active indicator', () => {
  const shell = read('src/components/shell/AppShell.tsx');
  assert.match(shell, /phoneTabs/);
  assert.match(shell, /layoutId="phone-tab-indicator"/);
  assert.match(shell, /aria-current=\{active \? 'page' : undefined\}/);
  assert.match(shell, /onClick=\{\(\) => setOpen\(true\)\}/);
  const layout = read('src/app/(client)/portal/layout.tsx');
  assert.match(layout, /phoneTabs=\{phoneTabs\}/);
  assert.match(layout, /\/portal\/leads\?stage=booked/);
});

test('the tab bar reserves space for the AI dock and the guide sheet', () => {
  const css = read('src/app/globals.css');
  assert.match(css, /body:has\(\.phone-tabbar\) \{ --portal-tabbar-h:/);
  const dock = read('src/components/portal/GlobalPortalAiDock.tsx');
  assert.match(dock, /var\(--portal-tabbar-h, 0px\)/);
  const guide = read('src/components/portal/PortalGuide.tsx');
  assert.match(guide, /max-xl:bottom-\[var\(--portal-tabbar-h\)\]/);
});

test('install card stays gone once dismissed or installed', () => {
  const pwa = read('src/components/portal/PwaInstallPrompt.tsx');
  assert.match(pwa, /localStorage\.getItem\(dismissKey\)/);
  assert.match(pwa, /localStorage\.setItem\(dismissKey, '1'\)/);
  assert.match(pwa, /display-mode: standalone/);
  assert.match(pwa, /addEventListener\('appinstalled'/);
});

test('filtered Today links land on the filtered caller directory', () => {
  const directory = read('src/components/portal/CallerDirectory.tsx');
  assert.match(directory, /initialStage/);
  assert.match(directory, /initialSelectedId/);
  const page = read('src/app/(client)/portal/leads/page.tsx');
  assert.match(page, /searchParams/);
  assert.match(page, /initialStage=\{stage\}/);
});

test('the lead chat action opens the owner assistant, not the customer chat', () => {
  const lead = read('src/app/(client)/portal/leads/[id]/page.tsx');
  assert.match(lead, /\/portal\/chat\?contactId=\$\{contact\.id\}/);
  assert.doesNotMatch(lead, /href=\{`\/chat\/\$\{contact\.id\}`\}/);
  assert.match(lead, /#quote-\$\{quote\.id\}/);
});
