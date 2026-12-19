import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'https://34.53.211.94.sslip.io';
const TENANT = process.env.TENANT_ID;
const WEBSITE = process.env.BRAIN_WEBSITE;
const jar = fs.readFileSync('/tmp/pw/cj.txt', 'utf8');
const session = jar.split('\n').find((l) => l.includes('\tomni_session\t'))?.split('\t').pop();
if (!session) throw new Error('no omni_session in cj.txt');
const expires = Number(jar.split('\n').find((l) => l.includes('\tomni_session\t'))?.split('\t')[4] || 0);

const b = await chromium.launch();
const ctx = await b.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 1000 } });
await ctx.addCookies([{ name: 'omni_session', value: session, domain: '34.53.211.94.sslip.io', path: '/', httpOnly: true, secure: true, expires }]);
const p = await ctx.newPage();
p.setDefaultTimeout(20000);
await p.goto(`${BASE}/agency/clients/${TENANT}`, { waitUntil: 'domcontentloaded' });
console.log('url', p.url());
if (p.url().includes('/login')) throw new Error('agency session expired');

await p.getByRole('tab').first().waitFor();
await p.waitForTimeout(800);
await p.getByRole('tab', { name: /Knowledge/i }).click();
await p.getByRole('tab', { name: /Knowledge/i }).and(p.locator('[aria-selected=true]')).waitFor();
const site = p.locator('#brain-website');
await site.scrollIntoViewIfNeeded();
await site.fill(WEBSITE); if (process.env.BRAIN_NOTES) await p.locator('#brain-notes').fill(process.env.BRAIN_NOTES);
console.log('filled website');
await p.getByRole('button', { name: /Compile draft/i }).first().click();
console.log('clicked compile');
// wait for the compile action to finish: either a draft review or an alert
const approve = p.getByRole('button', { name: /Approve for chat and voice/i }).first();
try {
  await approve.waitFor({ state: 'visible', timeout: 180000 });
  console.log('draft ready');
} catch (e) {
  const body = await p.locator('body').innerText();
  console.log('NO DRAFT. body tail:', body.slice(-2500));
  await p.screenshot({ path: `/tmp/pw/brain-compile-fail.png`, fullPage: true });
  await b.close();
  process.exit(2);
}
const panelText = await p.locator('body').innerText();
const summaryIdx = panelText.indexOf('AI brain');
console.log('PANEL:', panelText.slice(summaryIdx, summaryIdx + 2500).replace(/\n{2,}/g, '\n'));
await p.screenshot({ path: '/tmp/pw/brain-draft.png', fullPage: true });
await approve.click();
console.log('clicked approve');
await p.waitForTimeout(8000);
const after = await p.locator('body').innerText();
const i = after.indexOf('AI brain');
console.log('AFTER:', after.slice(i, i + 800).replace(/\n{2,}/g, '\n'));
await p.screenshot({ path: '/tmp/pw/brain-approved.png', fullPage: true });
await b.close();
