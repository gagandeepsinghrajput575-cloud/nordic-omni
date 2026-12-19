import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const DIR = fileURLToPath(new URL('.', import.meta.url));
const bank = JSON.parse(readFileSync(DIR + 'quiz-bank.json', 'utf8'));
const BASE = 'https://34.53.211.94.sslip.io/api/widget/qa-integ-2612181340';
const VISITOR_ID = 'valquiz-w1-20261218a';
const WINDOW_MS = 5 * 60_000;
const MAX_PER_WINDOW = 29; // stay just under the server's 30/5min
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const answersPath = DIR + 'answers.json';
const jsonlPath = DIR + 'answers.jsonl';
let answers = existsSync(answersPath) ? JSON.parse(readFileSync(answersPath, 'utf8')) : [];
const done = new Set(answers.map((a) => a.id));
const stamps = [];

async function post(message, language) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const now = Date.now();
    while (stamps.length && now - stamps[0] > WINDOW_MS) stamps.shift();
    if (stamps.length >= MAX_PER_WINDOW) {
      const wait = WINDOW_MS - (Date.now() - stamps[0]) + 2000;
      console.log(`pacing: waiting ${Math.round(wait / 1000)}s for rate window`);
      await sleep(wait);
    }
    stamps.push(Date.now());
    const started = Date.now();
    const res = await fetch(BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorId: VISITOR_ID, message, language }),
      signal: AbortSignal.timeout(120000),
    });
    const text = await res.text();
    if (res.status === 429) {
      const retry = Number(res.headers.get('retry-after') || 300);
      console.log(`429 on attempt ${attempt}; waiting ${retry}s`);
      await sleep((retry + 2) * 1000);
      continue;
    }
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { httpStatus: res.status, durationMs: Date.now() - started, raw: text, json };
  }
  return { httpStatus: 429, durationMs: 0, raw: 'rate limited after retries', json: null };
}

for (const q of bank.questions) {
  if (done.has(q.id)) continue;
  const r = await post(q.question, q.language);
  const record = {
    id: q.id,
    topic: q.topic,
    language: q.language,
    question: q.question,
    visitorId: VISITOR_ID,
    at: new Date().toISOString(),
    httpStatus: r.httpStatus,
    durationMs: r.durationMs,
    ok: r.json?.ok ?? null,
    reply: r.json?.reply ?? null,
    language_out: r.json?.language ?? null,
    escalation: r.json?.escalation ?? null,
    estimate: r.json?.estimate ?? null,
    inspection: r.json?.inspection ?? null,
    raw: r.json ? undefined : r.raw,
  };
  answers.push(record);
  appendFileSync(jsonlPath, JSON.stringify(record) + '\n');
  writeFileSync(answersPath, JSON.stringify({ meta: { visitorId: VISITOR_ID, base: BASE, count: answers.length }, answers }, null, 2));
  console.log(`${q.id} [${r.httpStatus}] ${String(record.reply).slice(0, 110).replace(/\n/g, ' ')}`);
  await sleep(1500);
}
console.log(`done: ${answers.length} answers -> ${answersPath}`);
