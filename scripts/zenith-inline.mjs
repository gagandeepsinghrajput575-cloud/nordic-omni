#!/usr/bin/env node
/**
 * zenith-inline - a zero-dependency mission harness for Cline.
 *
 * Zenith's runtime spawns worker agents over ACP, which needs a model
 * credential. This harness keeps the same discipline (mission charter,
 * falsifiable contract, one owner per assertion, evidence before a gate,
 * no silent scope shrink) while the Cline session itself does the work.
 *
 * Usage:
 *   node scripts/zenith-inline.mjs init <slug> "<one-line brief>"
 *   node scripts/zenith-inline.mjs validate <slug>
 *   node scripts/zenith-inline.mjs status <slug>
 *   node scripts/zenith-inline.mjs record <slug> <VAL-ID> <pass|fail> "<note>" [evidence-file]
 *   node scripts/zenith-inline.mjs gate <slug>
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MISSIONS = resolve(process.cwd(), '.zenith/missions');
const TYPES = new Set(['work', 'validate', 'gate']);
const VERDICTS = new Set(['pass', 'fail']);

const missionDir = (slug) => join(MISSIONS, slug);
const tasksPath = (slug) => join(missionDir(slug), 'tasks.json');
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const writeJson = (path, value) => writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
const fail = (message) => { console.error(`\u2716 ${message}`); process.exitCode = 1; return false; };
const ok = (message) => { console.log(`\u2714 ${message}`); return true; };

function load(slug) {
  if (!existsSync(tasksPath(slug))) throw new Error(`mission "${slug}" not found; run init first`);
  const data = readJson(tasksPath(slug));
  data.assertions ??= [];
  data.tasks ??= [];
  data.verdicts ??= {};
  return data;
}

function init(slug, brief) {
  if (!slug || !/^[a-z0-9-]+$/.test(slug)) throw new Error('slug must be lowercase letters, digits and hyphens');
  if (!brief) throw new Error('a brief is required');
  if (existsSync(tasksPath(slug))) throw new Error(`mission "${slug}" already exists`);
  const dir = missionDir(slug);
  for (const sub of ['contract', 'evidence', 'attempts', 'decisions']) mkdirSync(join(dir, sub), { recursive: true });
  writeFileSync(join(dir, 'brief.md'), `# Brief\n\n${brief}\n`);
  writeFileSync(
    join(dir, 'mission.md'),
    `# Mission: ${slug}\n\n## Accepted scope\n${brief}\n\n## Non-goals\n- (write what you are not doing)\n`,
  );
  writeJson(tasksPath(slug), { assertions: [], verdicts: {}, tasks: [] });
  ok(`created ${dir}`);
  console.log('Next: add contract/<VAL-ID>.md files and assertions/tasks in tasks.json, then run validate.');
}

function validate(slug) {
  const dir = missionDir(slug);
  const { assertions, tasks } = load(slug);
  const ids = new Set(tasks.map((task) => task.id));
  if (ids.size !== tasks.length) return fail('duplicate task id');

  for (const task of tasks) {
    if (!TYPES.has(task.type)) return fail(`${task.id}: type must be work, validate or gate`);
    if (task.type === 'gate' && task.skill) return fail(`${task.id}: a gate must not carry a skill`);
    if (task.type !== 'gate' && !task.skill) return fail(`${task.id}: ${task.type} needs a skill`);
    for (const dep of task.depends_on ?? []) {
      if (!ids.has(dep)) return fail(`${task.id}: unknown dependency "${dep}"`);
    }
    for (const target of task.targets ?? []) {
      if (!assertions.includes(target)) return fail(`${task.id}: unknown target "${target}"`);
    }
  }

  // Cycle check (Kahn): every task must eventually become runnable.
  const indegree = new Map(tasks.map((task) => [task.id, (task.depends_on ?? []).length]));
  const queue = tasks.filter((task) => indegree.get(task.id) === 0).map((task) => task.id);
  const seen = new Set();
  while (queue.length) {
    const id = queue.shift();
    seen.add(id);
    for (const task of tasks) {
      if ((task.depends_on ?? []).includes(id)) {
        indegree.set(task.id, indegree.get(task.id) - 1);
        if (indegree.get(task.id) === 0) queue.push(task.id);
      }
    }
  }
  if (seen.size !== tasks.length) return fail('dependency cycle detected');

  for (const assertion of assertions) {
    if (!existsSync(join(dir, 'contract', `${assertion}.md`))) return fail(`missing contract/${assertion}.md`);
    const owners = tasks.filter((task) => task.type === 'work' && (task.targets ?? []).includes(assertion));
    if (owners.length !== 1) return fail(`${assertion}: expected exactly 1 work owner, found ${owners.length}`);
  }

  return ok(`${assertions.length} assertions, ${tasks.length} tasks valid`);
}

function status(slug) {
  const { assertions, tasks, verdicts } = load(slug);
  console.log(`\nMission ${slug}\n`);
  console.log('Assertions');
  for (const assertion of assertions) {
    const owner = tasks.find((task) => task.type === 'work' && (task.targets ?? []).includes(assertion));
    const verdict = verdicts[assertion]?.verdict ?? '-';
    console.log(`  ${assertion.padEnd(28)} owner=${(owner?.id ?? 'NONE').padEnd(5)} verdict=${verdict}`);
  }
  console.log('\nTasks');
  for (const task of tasks) {
    console.log(`  ${String(task.id).padEnd(5)} ${String(task.type).padEnd(9)} ${String(task.status ?? 'pending').padEnd(10)} -> ${(task.targets ?? []).join(', ')}`);
  }
  console.log('');
}

function record(slug, assertion, verdict, note, evidence) {
  if (!VERDICTS.has(verdict)) throw new Error('verdict must be pass or fail');
  const dir = missionDir(slug);
  const data = load(slug);
  if (!data.assertions.includes(assertion)) throw new Error(`unknown assertion "${assertion}"`);
  if (evidence && !existsSync(resolve(evidence))) throw new Error(`evidence file not found: ${evidence}`);
  const entry = { verdict, note: note ?? '', evidence: evidence ?? null, at: new Date().toISOString() };
  data.verdicts[assertion] = entry;
  writeJson(tasksPath(slug), data);
  writeFileSync(
    join(dir, 'evidence', `${assertion}.md`),
    `# ${assertion}: ${verdict}\n\n- At: ${entry.at}\n- Note: ${entry.note}\n- Evidence: ${entry.evidence ?? '(none cited)'}\n`,
  );
  ok(`${assertion} recorded as ${verdict}`);
}

function gate(slug) {
  const { assertions, verdicts } = load(slug);
  if (assertions.length === 0) return fail('the contract is empty; a gate cannot seal nothing');
  let blocked = 0;
  for (const assertion of assertions) {
    const entry = verdicts[assertion];
    const passed = entry?.verdict === 'pass';
    if (!passed) blocked += 1;
    console.log(`  ${passed ? '\u2714' : '\u2716'} ${assertion.padEnd(28)} ${entry?.verdict ?? 'no verdict'}`);
  }
  if (blocked > 0) return fail(`${blocked} of ${assertions.length} assertions are not proven; the gate stays closed`);
  return ok('gate open: every assertion has a passing verdict');
}

function main(argv) {
  const [command, slug, ...rest] = argv;
  switch (command) {
    case 'init': return init(slug, rest.join(' '));
    case 'validate': return validate(slug);
    case 'status': return status(slug);
    case 'record': return record(slug, rest[0], rest[1], rest.slice(2).join(' '), process.env.EVIDENCE ?? null);
    case 'gate': return gate(slug);
    default:
      console.log('usage: zenith-inline.mjs <init|validate|status|record|gate> <slug> [...]');
      process.exitCode = 2;
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
