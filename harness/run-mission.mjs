#!/usr/bin/env node
/**
 * Local mission harness.
 *
 * Copies the *principles* of Zenith's loop without its runtime or any external
 * model credential:
 *   - contract-first: every promise is a falsifiable VAL-* file
 *   - one active owner per assertion
 *   - dependencies form an acyclic task graph
 *   - evidence floors: a task only passes with captured command output
 *   - a gate closes only when every assertion has evidence
 *
 * The Cline agent is the executor, so nothing here spawns a sub-agent.
 *
 * Usage:
 *   node harness/run-mission.mjs --new <slug> [--root <dir>]
 *   node harness/run-mission.mjs --dir <mission-dir> --check
 *   node harness/run-mission.mjs --dir <mission-dir> --run
 *   node harness/run-mission.mjs --dir <mission-dir> --report
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, cpSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const CONTRACT_FIELDS = ['Surface', 'Needs', 'Behavior', 'Evidence', 'Fail'];

function die(message) {
  console.error(`\n  ERROR  ${message}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const args = { root: join(HERE, 'missions') };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--new') args.newSlug = argv[++i];
    else if (token === '--dir') args.dir = argv[++i];
    else if (token === '--root') args.root = argv[++i];
    else if (token === '--check') args.check = true;
    else if (token === '--run') args.run = true;
    else if (token === '--report') args.report = true;
    else die(`unknown argument: ${token}`);
  }
  return args;
}

function scaffold(slug, root) {
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(slug ?? '')) die('--new needs a slug like "fix-lead-parser"');
  const target = resolve(root, slug);
  if (existsSync(target)) die(`mission already exists: ${target}`);
  mkdirSync(target, { recursive: true });
  cpSync(join(HERE, 'template'), target, { recursive: true });
  mkdirSync(join(target, 'evidence'), { recursive: true });
  mkdirSync(join(target, 'decisions'), { recursive: true });
  console.log(`Created ${target}`);
  console.log(`Next: edit mission.md, contract/*.md and tasks.json, then run:`);
  console.log(`  node harness/run-mission.mjs --dir ${target} --check`);
}
function loadMission(dir) {
  const missionDir = resolve(dir);
  if (!existsSync(join(missionDir, 'mission.md'))) die(`mission.md missing in ${missionDir}`);
  const contractDir = join(missionDir, 'contract');
  const contractIds = existsSync(contractDir)
    ? readdirSync(contractDir).filter((name) => name.endsWith('.md')).map((name) => name.slice(0, -3)).sort()
    : [];
  const contracts = contractIds.map((id) => {
    const body = readFileSync(join(contractDir, `${id}.md`), 'utf8');
    const missing = CONTRACT_FIELDS.filter((field) => !new RegExp(`^#?\\s*${field}:`, 'mi').test(body));
    return { id, missing };
  });
  const tasksPath = join(missionDir, 'tasks.json');
  const tasks = existsSync(tasksPath) ? JSON.parse(readFileSync(tasksPath, 'utf8')) : [];
  if (!Array.isArray(tasks)) die('tasks.json must be an array');
  return { missionDir, contracts, tasks };
}

function validate({ contracts, tasks }) {
  const errors = [];
  if (contracts.length === 0) errors.push('contract/ has no VAL-* files');
  for (const contract of contracts) {
    if (contract.missing.length) errors.push(`${contract.id}: missing field(s) ${contract.missing.join(', ')}`);
    const owners = tasks.filter((task) => task.type === 'work' && (task.targets ?? []).includes(contract.id));
    if (owners.length !== 1) errors.push(`${contract.id}: expected exactly 1 work owner, found ${owners.length}`);
  }
  const ids = new Set();
  for (const task of tasks) {
    if (!task.id) errors.push('a task has no id');
    if (ids.has(task.id)) errors.push(`duplicate task id ${task.id}`);
    ids.add(task.id);
    if (!['work', 'validate', 'gate'].includes(task.type)) errors.push(`${task.id}: invalid type ${task.type}`);
  }
  const byId = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) {
    for (const dep of task.depends_on ?? []) {
      if (!byId.has(dep)) errors.push(`${task.id}: unknown dependency ${dep}`);
    }
  }
  // Cycle detection with a three-colour depth-first walk.
  const colour = new Map();
  const visit = (id, trail) => {
    const state = colour.get(id);
    if (state === 'done') return;
    if (state === 'open') {
      errors.push(`dependency cycle: ${[...trail, id].join(' -> ')}`);
      return;
    }
    colour.set(id, 'open');
    for (const dep of byId.get(id)?.depends_on ?? []) visit(dep, [...trail, id]);
    colour.set(id, 'done');
  };
  for (const task of tasks) visit(task.id, []);
  return errors;
}

function runTasks({ missionDir, tasks }) {
  const log = (task) => join(missionDir, 'evidence', `${task.id}.log`);
  let changed = false;
  for (const task of tasks) {
    if (task.type === 'gate' || task.status === 'pass') continue;
    const deps = (task.depends_on ?? []).map((id) => tasks.find((candidate) => candidate.id === id));
    if (deps.some((dep) => dep && dep.status !== 'pass')) continue;
    if (!task.verify) {
      task.status = 'blocked';
      task.note = 'no verify command';
      changed = true;
      continue;
    }
    let output = '';
    let status = 'pass';
    try {
      output = execSync(task.verify, { cwd: missionDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (error) {
      status = 'fail';
      output = `${error.stdout ?? ''}\n${error.stderr ?? ''}`;
    }
    writeFileSync(log(task), `$ ${task.verify}\n\n${output}`);
    task.status = status;
    task.evidence = `evidence/${task.id}.log`;
    changed = true;
    console.log(`${status === 'pass' ? 'PASS' : 'FAIL'}  ${task.id}  ${task.verify}`);
  }
  if (changed) writeFileSync(join(missionDir, 'tasks.json'), `${JSON.stringify(tasks, null, 2)}\n`);
}

function report({ missionDir, contracts, tasks }) {
  const rows = contracts.map((contract) => {
    const work = tasks.filter((task) => (task.targets ?? []).includes(contract.id));
    const proven = work.length > 0 && work.every((task) => task.status === 'pass' && task.evidence);
    return { id: contract.id, tasks: work.map((task) => `${task.id}:${task.status ?? 'pending'}`).join(' '), verdict: proven ? 'PASS' : 'OPEN' };
  });
  const width = Math.max(...rows.map((row) => row.id.length), 4);
  console.log(`\n  ${'ASSERTION'.padEnd(width)}  TASKS                   VERDICT`);
  for (const row of rows) console.log(`  ${row.id.padEnd(width)}  ${row.tasks.padEnd(22)}  ${row.verdict}`);
  const passed = rows.filter((row) => row.verdict === 'PASS').length;
  console.log(`\n  ${passed}/${rows.length} assertions proven\n`);
  const closeout = [
    '# Closeout',
    '',
    `Generated ${new Date().toISOString()}`,
    '',
    '| Assertion | Tasks | Verdict |',
    '|---|---|---|',
    ...rows.map((row) => `| ${row.id} | ${row.tasks} | **${row.verdict}** |`),
    '',
    passed === rows.length
      ? 'All assertions proven.'
      : 'Not complete: the OPEN assertions above still lack passing evidence.',
    '',
  ].join('\n');
  writeFileSync(join(missionDir, 'closeout.md'), closeout);
  console.log(`  wrote ${join(missionDir, 'closeout.md')}\n`);
}

const args = parseArgs(process.argv.slice(2));
if (args.newSlug) {
  scaffold(args.newSlug, args.root);
} else if (args.dir) {
  const mission = loadMission(args.dir);
  const errors = validate(mission);
  if (errors.length) {
    for (const error of errors) console.error(`  CONTRACT  ${error}`);
    process.exit(1);
  }
  console.log(`Contract OK: ${mission.contracts.length} assertions, ${mission.tasks.length} tasks.`);
  if (args.run) runTasks(mission);
  if (args.report || !args.run) report(mission);
} else {
  die('use --new <slug>, or --dir <mission-dir> with --check/--run/--report');
}
