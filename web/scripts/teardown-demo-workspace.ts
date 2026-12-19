/**
 * Teardown for ONE or more demo workspaces.
 *
 * Dry run by default: it only SELECTs, prints every tenant-scoped row count and
 * the demo users it would remove. Nothing is deleted unless `--yes` is passed.
 *
 * Safety rules (refused, exit code 2, nothing deleted):
 *   - no explicit selector (`--slug` / `--tenant`) was given;
 *   - a selector does not resolve to an existing workspace;
 *   - any selected workspace has workspace_type <> 'demo';
 *   - a member user of a selected demo workspace also belongs to a non-selected
 *     workspace, is agency staff, or does not use an @example.invalid address.
 *
 * Rows are removed only through the `tenants` row: every tenant-scoped table
 * cascades on tenant delete. `telephony_numbers` is the one FK that is SET NULL,
 * so those rows are reported as retained, never silently orphaned.
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/teardown-demo-workspace.ts --slug qa-integ-2612181340
 *   npx tsx --env-file=.env.local scripts/teardown-demo-workspace.ts --slug qa-integ-2612181340 --yes
 */
import { adminSql } from '../src/lib/db/client';

interface Options {
  slugs: string[];
  tenantIds: string[];
  yes: boolean;
}

interface DemoUser {
  id: string;
  email: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const USAGE = `Usage: teardown-demo-workspace --slug <slug> [--slug ...] [--tenant <uuid> ...] [--yes]

  --slug     demo workspace slug to tear down (repeatable)
  --tenant   demo workspace id to tear down (repeatable)
  --yes      actually delete; without it the command is a read-only dry run

It refuses any workspace whose workspace_type is not 'demo'.`;

function parseArgs(argv: string[]): Options {
  const opts: Options = { slugs: [], tenantIds: [], yes: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--yes') {
      opts.yes = true;
    } else if (arg === '--slug' || arg === '--tenant') {
      const value = (argv[i + 1] ?? '').trim();
      if (!value) fail(`Missing value for ${arg}`, 2);
      i += 1;
      if (arg === '--slug') opts.slugs.push(value.toLowerCase());
      else {
        if (!UUID_RE.test(value)) fail(`Not a UUID: ${value}`, 2);
        opts.tenantIds.push(value);
      }
    } else if (arg === '--help' || arg === '-h') {
      console.log(USAGE);
      process.exit(0);
    } else {
      fail(`Unknown argument: ${arg}\n\n${USAGE}`, 2);
    }
  }
  return opts;
}

function fail(message: string, code = 1): never {
  console.error(`REFUSED: ${message}`);
  process.exit(code);
}

async function resolveTargets(opts: Options): Promise<{ id: string; slug: string; name: string; workspace_type: string; status: string }[]> {
  if (opts.slugs.length === 0 && opts.tenantIds.length === 0) {
    fail('no target given. Pass --slug or --tenant; this command never guesses.', 2);
  }

  const found: { id: string; slug: string; name: string; workspace_type: string; status: string }[] = [];
  const seen = new Set<string>();

  for (const slug of opts.slugs) {
    const rows = await adminSql`
      select id, slug, name, workspace_type, status from tenants where slug = ${slug} limit 1
    `;
    if (!rows[0]) fail(`slug "${slug}" does not exist`);
    if (!seen.has(rows[0].id as string)) {
      seen.add(rows[0].id as string);
      found.push(rows[0] as never);
    }
  }

  for (const id of opts.tenantIds) {
    const rows = await adminSql`
      select id, slug, name, workspace_type, status from tenants where id = ${id}::uuid limit 1
    `;
    if (!rows[0]) fail(`tenant ${id} does not exist`);
    if (!seen.has(rows[0].id as string)) {
      seen.add(rows[0].id as string);
      found.push(rows[0] as never);
    }
  }

  const notDemo = found.filter((t) => String(t.workspace_type ?? '') !== 'demo');
  if (notDemo.length > 0) {
    fail(
      `these workspaces are not workspace_type='demo': ${notDemo
        .map((t) => `${t.slug} (${t.workspace_type})`)
        .join(', ')}. Nothing was deleted.`,
    );
  }

  return found;
}

async function resolveDemoUsers(targetIds: string[]): Promise<DemoUser[]> {
  const candidates = await adminSql`
    select distinct u.id, u.email
    from users u
    join tenant_members tm on tm.user_id = u.id
    where tm.tenant_id = any(${targetIds}::uuid[])
    order by u.email
  ` as unknown as DemoUser[];

  for (const user of candidates) {
    const outside = await adminSql`
      select t.slug
      from tenant_members tm join tenants t on t.id = tm.tenant_id
      where tm.user_id = ${user.id}::uuid
        and not (tm.tenant_id = any(${targetIds}::uuid[]))
      limit 1
    `;
    if (outside[0]) {
      fail(
        `user ${user.email} also belongs to non-selected workspace "${outside[0].slug}". ` +
          'Refusing to delete a shared user.',
      );
    }
    const agency = await adminSql`select 1 from agency_members where user_id = ${user.id}::uuid limit 1`;
    if (agency[0]) fail(`user ${user.email} is agency staff. Refusing.`);
    if (!user.email.endsWith('@example.invalid')) {
      fail(`user ${user.email} is not an @example.invalid demo address. Refusing.`);
    }
  }

  return candidates;
}

async function tenantScopedTables(): Promise<string[]> {
  const rows = await adminSql`
    select table_name
    from information_schema.columns
    where table_schema = 'public' and column_name = 'tenant_id'
    order by table_name
  `;
  return rows.map((r) => r.table_name as string);
}

async function countRows(tables: string[], targetIds: string[]): Promise<{ table: string; rows: number }[]> {
  const out: { table: string; rows: number }[] = [];
  for (const table of tables) {
    const rows = await adminSql`
      select count(*)::int as rows
      from ${adminSql(table)}
      where tenant_id::text = any(${targetIds}::text[])
    `;
    out.push({ table, rows: (rows[0]?.rows as number) ?? 0 });
  }
  return out;
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const mode = opts.yes ? 'EXECUTE' : 'DRY RUN';
  console.log(`# teardown-demo-workspace (${mode}) at ${new Date().toISOString()}`);

  const targets = await resolveTargets(opts);
  const targetIds = targets.map((t) => t.id);

  console.log('\n## Target demo workspaces');
  for (const t of targets) {
    console.log(`  ${t.id}  ${t.slug}  "${t.name}"  workspace_type=${t.workspace_type} status=${t.status}`);
  }

  const users = await resolveDemoUsers(targetIds);
  console.log('\n## Demo users to remove');
  if (users.length === 0) console.log('  (none)');
  for (const u of users) console.log(`  ${u.id}  ${u.email}`);

  const tables = await tenantScopedTables();
  const counts = await countRows(tables, targetIds);
  const total = counts.reduce((sum, c) => sum + c.rows, 0);

  console.log(`\n## Tenant-scoped rows across ${tables.length} tables (total ${total})`);
  for (const { table, rows } of counts) {
    if (rows > 0) console.log(`  ${table.padEnd(30)} ${rows}`);
  }

  const telephony = await adminSql`
    select id, e164
    from telephony_numbers
    where tenant_id::text = any(${targetIds}::text[])
  `;
  if (telephony.length > 0) {
    console.log('\n## Retained rows (FK is SET NULL, not deleted)');
    for (const row of telephony) {
      console.log(`  telephony_numbers ${row.id} ${row.e164} -> tenant_id becomes NULL`);
    }
  }

  if (!opts.yes) {
    console.log('\nDry run only. Nothing was deleted. Re-run with --yes to execute.');
    return;
  }

  console.log('\n## Deleting');
  await adminSql.begin(async (tx) => {
    for (const id of targetIds) {
      const rows = await tx`
        select id, slug, workspace_type from tenants where id = ${id}::uuid for update
      `;
      if (!rows[0] || rows[0].workspace_type !== 'demo') {
        throw new Error(`tenant ${id} is no longer a demo workspace; rolling back`);
      }
    }

    for (const id of targetIds) {
      const deleted = await tx`
        delete from tenants where id = ${id}::uuid and workspace_type = 'demo' returning slug
      `;
      if (!deleted[0]) throw new Error(`tenant ${id} was not deleted; rolling back`);
      console.log(`  deleted tenant ${deleted[0].slug} (${id})`);
    }

    for (const user of users) {
      const deleted = await tx`
        delete from users where id = ${user.id}::uuid and email like '%@example.invalid' returning email
      `;
      if (!deleted[0]) throw new Error(`user ${user.email} was not deleted; rolling back`);
      console.log(`  deleted user ${deleted[0].email}`);
    }
  });
  console.log('\nDone.');
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Teardown failed.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await adminSql.end({ timeout: 5 });
  });
