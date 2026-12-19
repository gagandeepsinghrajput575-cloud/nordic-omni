import postgres from 'postgres';

const DEMO_TENANT_ID = '11111111-1111-4111-8111-111111111111';
const DEMO_WORKSPACE_SLUG = 'dansk-byg';
const HOURLY_RATE_DKK = 795;
const CALLOUT_FEE_DKK = 495;
const MINIMUM_HOURS = 2;
const AFTER_HOURS_MULTIPLIER = 1.5;
const MATERIAL_MARKUP_PCT = 15;

interface CatalogItem {
  id: string;
  service: string;
  price_dkk: number;
  unit: string;
  vat_included?: boolean;
  estimate_model?: 'fixed' | 'per_square_meter' | 'per_hour' | 'callout';
  estimate_min_dkk?: number;
  estimate_max_dkk?: number;
  [key: string]: unknown;
}

interface Conflict {
  kind: string;
  rateCardValue: string;
  knowledgeValue: string;
  line: string;
}

interface RateCardModule {
  parseRateCard: (pricingCatalog: unknown, hourlyRateDkk: number | null) => unknown;
  formatRateCardForAi: (card: unknown, language: 'da' | 'en') => string;
  findRateCardConflicts: (card: unknown, knowledgeText: string) => Conflict[];
}

const CANONICAL_CATALOG: CatalogItem[] = [
  {
    id: 'trade-01',
    service: 'Timepris håndværker',
    price_dkk: HOURLY_RATE_DKK,
    unit: 'time inkl. moms',
    vat_included: true,
    estimate_model: 'per_hour',
    estimate_min_dkk: HOURLY_RATE_DKK,
    estimate_max_dkk: HOURLY_RATE_DKK,
  },
  {
    id: 'trade-02',
    service: 'Murer & flisearbejde',
    price_dkk: HOURLY_RATE_DKK,
    unit: 'time inkl. moms',
    vat_included: true,
    estimate_model: 'per_hour',
    estimate_min_dkk: HOURLY_RATE_DKK,
    estimate_max_dkk: HOURLY_RATE_DKK,
  },
  {
    id: 'rate-callout',
    service: 'Fremkørsel',
    price_dkk: CALLOUT_FEE_DKK,
    unit: 'per besøg inkl. moms',
    vat_included: true,
  },
  {
    id: 'rate-minimum',
    service: 'Minimum fakturering',
    price_dkk: HOURLY_RATE_DKK * MINIMUM_HOURS,
    unit: `minimum ${MINIMUM_HOURS} timer inkl. moms (${MINIMUM_HOURS} × ${HOURLY_RATE_DKK} kr.)`,
    vat_included: true,
  },
  {
    id: 'rate-after-hours',
    service: 'Aften- og weekendtillæg',
    price_dkk: HOURLY_RATE_DKK * AFTER_HOURS_MULTIPLIER,
    unit: `time inkl. moms (${String(AFTER_HOURS_MULTIPLIER).replace('.', ',')} × timepris, aften/weekend)`,
    vat_included: true,
  },
  {
    id: 'rate-material-markup',
    service: 'Materialepåslag',
    price_dkk: MATERIAL_MARKUP_PCT,
    unit: `% påslag på materialer (${MATERIAL_MARKUP_PCT} %)`,
    vat_included: true,
  },
  {
    id: 'proj-bath',
    service: 'Komplet nyt badeværelse (inkl. vådrumssikring)',
    price_dkk: 130000,
    unit: 'vejledende overslag inkl. moms (95.000-165.000 kr.)',
    vat_included: true,
    estimate_model: 'fixed',
    estimate_min_dkk: 95000,
    estimate_max_dkk: 165000,
  },
  {
    id: 'proj-roof',
    service: 'Tagudskiftning (tegl/betontagsten inkl. undertag)',
    price_dkk: 2200,
    unit: 'kr. pr. m² inkl. moms inkl. stillads (1.800-2.800 kr./m²)',
    vat_included: true,
    estimate_model: 'per_square_meter',
    estimate_min_dkk: 1800,
    estimate_max_dkk: 2800,
  },
  {
    id: 'proj-extension',
    service: 'Tilbygning / udestue',
    price_dkk: 26000,
    unit: 'kr. pr. m² inkl. moms (22.000-32.000 kr./m²)',
    vat_included: true,
    estimate_model: 'per_square_meter',
    estimate_min_dkk: 22000,
    estimate_max_dkk: 32000,
  },
  {
    id: 'callout-urgent',
    service: 'Akut udrykning (vandskade / tagskade / storm)',
    price_dkk: 6500,
    unit: 'akut udrykning inkl. moms og 2 timers sikring (typisk 4.500-9.500 kr.)',
    vat_included: true,
    estimate_model: 'callout',
    estimate_min_dkk: 4500,
    estimate_max_dkk: 9500,
  },
  {
    id: 'proj-kitchen',
    service: 'Køkkenmontering & tilpasning',
    price_dkk: 45000,
    unit: 'vejledende montering inkl. moms (28.000-75.000 kr. ekskl. elementer)',
    vat_included: true,
    estimate_model: 'fixed',
    estimate_min_dkk: 28000,
    estimate_max_dkk: 75000,
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function asCatalog(value: unknown): CatalogItem[] {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = [];
    }
  }
  return Array.isArray(parsed) ? (parsed.filter(isRecord) as CatalogItem[]) : [];
}

function mergeCatalog(existing: unknown): CatalogItem[] {
  const current = asCatalog(existing);
  const canonical = new Map(CANONICAL_CATALOG.map((item) => [item.id, item]));
  const written = new Set<string>();
  const merged: CatalogItem[] = [];

  for (const item of current) {
    const id = typeof item.id === 'string' ? item.id : null;
    const replacement = id ? canonical.get(id) : undefined;
    if (id && replacement) {
      merged.push(replacement);
      written.add(id);
    } else {
      merged.push(item as CatalogItem);
    }
  }

  for (const item of CANONICAL_CATALOG) {
    if (!written.has(item.id)) merged.push(item);
  }

  return merged;
}

function parseTenantArg(argv: string[]): string {
  let tenantId = DEMO_TENANT_ID;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--tenant') {
      const value = (argv[i + 1] ?? '').trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
        fail(`--tenant needs a UUID, got "${value}"`, 2);
      }
      tenantId = value;
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: seed-demo-rate-card [--tenant <uuid>]');
      process.exit(0);
    } else {
      fail(`Unknown argument: ${arg}`, 2);
    }
  }
  return tenantId;
}

function fail(message: string, code = 1): never {
  console.error(`REFUSED: ${message}`);
  process.exit(code);
}

async function loadRateCard(): Promise<RateCardModule | null> {
  const specifier = '../src/lib/pricing/rate-card';
  try {
    return (await import(specifier)) as RateCardModule;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/cannot find (module|package)/i.test(message) || (error as { code?: string }).code === 'ERR_MODULE_NOT_FOUND') {
      console.warn(`DEPENDENCY MISSING: ${specifier} could not be imported (${message})`);
      return null;
    }
    throw error;
  }
}

async function main(): Promise<void> {
  const tenantId = parseTenantArg(process.argv.slice(2));
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) fail('DATABASE_ADMIN_URL is not set (run with --env-file=web/.env.local)', 2);

  const sql = postgres(url, { max: 1, idle_timeout: 5, onnotice: () => {} });

  try {
    const columns = await sql`
      select column_name
      from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'hourly_rate_dkk'
    `;
    const hasHourlyColumn = columns.length > 0;

    const result = await sql.begin(async (tx) => {
      const rows = await tx`
        select id, slug, name, workspace_type, pricing_catalog,
               to_jsonb(tenants) ->> 'hourly_rate_dkk' as hourly_rate_dkk
        from tenants
        where id = ${tenantId}::uuid
        for update
      `;
      const row = rows[0] as Record<string, unknown> | undefined;
      if (!row) fail(`tenant ${tenantId} does not exist`, 2);
      if (String(row.workspace_type ?? '') !== 'demo') {
        fail(
          `tenant ${tenantId} (${row.slug}) has workspace_type="${row.workspace_type}", not "demo". Nothing was written.`,
          2,
        );
      }

      const before = asCatalog(row.pricing_catalog);
      const after = mergeCatalog(before);
      const changed = !Array.isArray(row.pricing_catalog) || stable(before) !== stable(after);

      console.log(`# seed-demo-rate-card at ${new Date().toISOString()}`);
      console.log(`tenant: ${row.id}  ${row.slug}  "${row.name}"  workspace_type=${row.workspace_type}`);
      console.log(`hourly_rate_dkk column: ${hasHourlyColumn ? 'present' : 'absent (skipped)'}`);
      console.log('\n## Before');
      console.log(pretty(before));
      console.log('\n## After');
      console.log(pretty(after));
      console.log(`\nchanged: ${changed}`);

      if (changed) {
        await tx`
          update tenants
          set pricing_catalog = ${tx.json(after as unknown as postgres.JSONValue)},
              updated_at = now()
          where id = ${tenantId}::uuid
        `;
      }

      if (hasHourlyColumn) {
        const hourly = row.hourly_rate_dkk;
        console.log(`hourly_rate_dkk: ${String(hourly)} -> ${HOURLY_RATE_DKK}`);
        if (Number(hourly) !== HOURLY_RATE_DKK) {
          await tx`
            update tenants set hourly_rate_dkk = ${HOURLY_RATE_DKK}, updated_at = now()
            where id = ${tenantId}::uuid
          `;
        }
      }

      return { after, hasHourlyColumn };
    });

    const knowledge = await sql`
      select title, content
      from knowledge_items
      where tenant_id = ${tenantId}::uuid and is_active
      order by priority desc, created_at
    `;
    const knowledgeText = knowledge
      .map((item) => `${String(item.title ?? '')}: ${String(item.content ?? '')}`)
      .join('\n');

    const rateCard = await loadRateCard();
    console.log('\n## Knowledge conflict check');
    if (!rateCard) {
      console.log('Skipped: web/src/lib/pricing/rate-card.ts is not available yet.');
    } else {
      const card = rateCard.parseRateCard(result.after, result.hasHourlyColumn ? HOURLY_RATE_DKK : null);
      console.log(rateCard.formatRateCardForAi(card, 'da'));
      const conflicts = rateCard.findRateCardConflicts(card, knowledgeText);
      console.log(`conflicts: ${conflicts.length}`);
      console.log(pretty(conflicts));
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
