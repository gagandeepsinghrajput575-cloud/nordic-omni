#!/usr/bin/env node
/**
 * Screenshot any page (including authenticated ones) with zero dependencies.
 *
 * Node 24 has a global WebSocket, so this speaks the Chrome DevTools Protocol
 * directly instead of pulling in Playwright.
 *
 *   node scripts/qa-shot.mjs <url> <out.png> [cookieName=cookieValue] [width] [height]
 *
 * Emulation.setDeviceMetricsOverride gives a true viewport, so 390 px phone
 * layouts can be measured (Chrome's --window-size cannot go below 500 px).
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [url, out, cookie, width = '1440', height = '900'] = process.argv.slice(2);
if (!url || !out) {
  console.error('usage: qa-shot.mjs <url> <out.png> [name=value] [width] [height]');
  process.exit(2);
}
const chromePath = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9333 + Math.floor(Math.random() * 200);
const chrome = spawn(chromePath, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=/tmp/chrome-qa-cdp-${Date.now()}`,
  `--window-size=${width},${height}`,
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function target() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((entry) => entry.type === 'page');
      if (page) return page;
    } catch {
      // Chrome is still starting.
    }
    await sleep(200);
  }
  throw new Error('Chrome did not expose a page target');
}

try {
  const page = await target();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });

  let nextId = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++nextId;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('Network.enable');
  if (cookie) {
    // One or more name=value pairs separated by ';', scoped to the target origin.
    for (const pair of cookie.split(';')) {
      const trimmed = pair.trim();
      const index = trimmed.indexOf('=');
      if (index < 1) continue;
      await send('Network.setCookie', {
        name: trimmed.slice(0, index),
        value: trimmed.slice(index + 1),
        url,
        path: '/',
      });
    }
  }
  await send('Emulation.setDeviceMetricsOverride', {
    width: Number(width),
    height: Number(height),
    deviceScaleFactor: 1,
    mobile: Number(width) < 600,
  });

  const loaded = new Promise((resolve) => {
    const listener = (event) => {
      if (JSON.parse(event.data).method === 'Page.loadEventFired') {
        ws.removeEventListener('message', listener);
        resolve();
      }
    };
    ws.addEventListener('message', listener);
  });
  await send('Page.navigate', { url });
  await loaded;
  await sleep(3000);

  if (process.env.EVAL) {
    await send('Runtime.evaluate', { expression: process.env.EVAL });
    await sleep(900);
  }

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  ws.close();
  console.log(`wrote ${out} (${width}x${height})`);
} finally {
  chrome.kill();
}
