// Run from web with node --env-file=.env.local scripts/check-client.mjs
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import postgres from 'postgres';

const admin = new URL(process.env.DATABASE_ADMIN_URL);
const app = new URL(process.env.DATABASE_URL);
if (![admin,app].every(url => ['127.0.0.1','localhost'].includes(url.hostname) &&
  !url.search && url.port === admin.port)) throw new Error('Use local PostgreSQL URLs without overrides.');
const name = 'scalix_qa_' + randomBytes(8).toString('hex');
const connect = url => postgres(url.href, {max:1, connect_timeout:4, onnotice:()=>{}});
const root = connect(admin);
let created = false;
let db;
try {
  await root.unsafe('create database ' + name);
  created = true;
  admin.pathname = app.pathname = '/' + name;
  db = connect(admin);
  const dir = '../db/migrations/';
  for (const migration of readdirSync(dir).filter(file => file.endsWith('.sql')).sort()) {
    await db.unsafe(readFileSync(dir + migration, 'utf8'));
  }
  const run = spawnSync(process.execPath,['--import','tsx','--test','scripts/client-widget-check.ts'],{
    env: {...process.env, DATABASE_URL:app.href, DATABASE_ADMIN_URL:admin.href},
    stdio:'inherit', timeout:60_000,
  });
  process.exitCode = run.status ?? 1;
} finally {
  if (db) await db.end();
  if (created) await root.unsafe('drop database ' + name + ' with (force)');
  await root.end();
}
