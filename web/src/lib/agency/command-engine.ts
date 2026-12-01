import { randomBytes } from 'node:crypto';
import { withUser, jsonb } from '@/lib/db/client';
import { listTenants, type TenantSummary } from '@/lib/db/queries';
import {
  createContact,
  createKnowledgeItem,
  createTenantWithAgent,
  DuplicateError,
  updateTenantFacts,
} from '@/lib/db/mutations';
import type { CatalogItem } from '@/lib/estimation';

export interface CommandLink {
  label: string;
  href: string;
  external?: boolean;
}

export interface AgencyCommandCard {
  kind:
    | 'provisioned'
    | 'config_updated'
    | 'knowledge_updated'
    | 'pulse'
    | 'links'
    | 'confirm'
    | 'help'
    | 'error';
  title: string;
  subtitle?: string;
  metrics?: Array<{ label: string; value: string; tone?: 'default' | 'accent' | 'warn' | 'live' }>;
  details?: Array<{ label: string; value: string; copyable?: boolean }>;
  links?: CommandLink[];
  confirmCommand?: string;
  affectedCount?: number;
}

export interface AgencyCommandResponse {
  ok: boolean;
  action: string;
  summary: string;
  card: AgencyCommandCard;
}

const DEFAULT_DANISH_TRADES_CATALOG: CatalogItem[] = [
  { id: 'hourly-std', service: 'Autoriseret Timetakst (Håndværker)', price_dkk: 695, unit: 'hour', vat_included: false },
  { id: 'emergency-callout', service: 'Akut Døgnvagt Udrykning', price_dkk: 1250, unit: 'call-out', vat_included: false },
  { id: 'proj-bath-refresh', service: 'Badeværelse Renovering (Vejledende)', price_dkk: 9500, unit: 'm2', vat_included: false },
  { id: 'service-check', service: 'Serviceeftersyn & Fejlfinding', price_dkk: 1495, unit: 'fixed', vat_included: false },
];

const DEFAULT_HOURS: Record<string, { open: string; close: string; closed: boolean }> = {
  mon: { open: '07:30', close: '16:00', closed: false },
  tue: { open: '07:30', close: '16:00', closed: false },
  wed: { open: '07:30', close: '16:00', closed: false },
  thu: { open: '07:30', close: '16:00', closed: false },
  fri: { open: '07:30', close: '15:30', closed: false },
  sat: { open: '09:00', close: '13:00', closed: true },
  sun: { open: '09:00', close: '13:00', closed: true },
};

const FEATURE_ALIASES: Record<string, string> = {
  voice: 'ai_caller',
  ai_caller: 'ai_caller',
  caller: 'ai_caller',
  chat: 'chatbot',
  chatbot: 'chatbot',
  leads: 'leads_crm',
  crm: 'leads_crm',
  leads_crm: 'leads_crm',
  copilot: 'antigravity',
  antigravity: 'antigravity',
  settings: 'settings',
  meta: 'meta_ads',
  meta_ads: 'meta_ads',
  seo: 'ai_seo',
  ai_seo: 'ai_seo',
  calendar: 'calendar',
};

export function slugifyCompany(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/æ/g, 'ae')
    .replace(/ø/g, 'oe')
    .replace(/å/g, 'aa')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 38);
  return base || `client-${randomBytes(3).toString('hex')}`;
}

function generateInitialPassword(): string {
  return `No!${randomBytes(10).toString('base64url')}9`;
}

function matchTenant(tenants: TenantSummary[], query: string): TenantSummary | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return null;
  const exact = tenants.find(
    (t) => t.slug.toLowerCase() === needle || t.name.toLowerCase() === needle || t.id.toLowerCase() === needle,
  );
  if (exact) return exact;
  return (
    tenants.find(
      (t) => t.slug.toLowerCase().includes(needle) || t.name.toLowerCase().includes(needle),
    ) ?? null
  );
}

function extractKeyedField(text: string, keys: string[]): string | null {
  for (const key of keys) {
    const rx = new RegExp(`(?:^|\\s)${key}\\s*[:=]?\\s*(?:"([^"]+)"|'([^']+)'|([^\\s,;]+))`, 'i');
    const m = text.match(rx);
    if (m) return (m[1] || m[2] || m[3] || '').trim();
  }
  return null;
}

const dkk = (value: number) => `${Math.round(value).toLocaleString('da-DK')} DKK`;

/**
 * Agency Owner Personal AI Command Engine.
 * Every database read/write runs strictly through `withUser(userId, ...)` under Postgres RLS.
 */
export async function runAgencyCommand(
  userId: string,
  rawCommand: string,
  confirmed = false,
): Promise<AgencyCommandResponse> {
  const input = rawCommand.trim();
  if (!input) {
    return buildHelpResponse();
  }

  const lower = input.toLowerCase();
  const tenants = await listTenants(userId);

  // 1. HELP
  if (lower === '/help' || lower === 'help' || lower === 'hjælp' || lower.startsWith('what can you')) {
    return buildHelpResponse();
  }

  // 2. OPEN EMERGENCIES INSPECTOR
  if (
    lower.startsWith('/emergencies') ||
    lower.startsWith('/escalations') ||
    /^(?:show|check|list|vis|har der været)\s+(?:open\s+)?(?:emergenc|escalat|akut|nødsituation)/i.test(lower)
  ) {
    return handleListEmergencies(userId, tenants);
  }

  // 3. PORTFOLIO PULSE / STATS
  if (
    lower.startsWith('/stats') ||
    lower.startsWith('/pulse') ||
    /^(stats|pulse|status|overview|overblik|pipeline|kpi|how are|hvordan går)/i.test(lower)
  ) {
    return buildPulseResponse(tenants);
  }

  // 4. SPIN UP NEW CLIENT WORKSPACE (/new or natural language)
  if (
    lower.startsWith('/new') ||
    /^(?:spin up|create|launch|provision|opret|ny)\s+(?:a\s+)?(?:new\s+)?(?:client|workspace|kunde|arbejdsrum)/i.test(lower)
  ) {
    return handleProvisionClient(userId, input);
  }

  // 5. PAUSE / RESUME CLIENT (/pause, /resume or natural language)
  if (
    lower.startsWith('/pause') ||
    lower.startsWith('/resume') ||
    /^(?:pause|suspend|sæt\s+på\s+pause|resume|activate|unpause|genoptag|aktiver\s+kunde)\s+/i.test(lower)
  ) {
    return handleWorkspaceStatus(userId, tenants, input);
  }

  // 6. UPDATE GREETING SCRIPT (/greeting)
  if (
    lower.startsWith('/greeting') ||
    /^(?:set|change|update|ændr|skift)\s+(?:greeting|velkomst|velkomsthilsen)/i.test(lower)
  ) {
    return handleUpdateGreeting(userId, tenants, input);
  }

  // 7. APPEND BUSINESS RULE TO SYSTEM PROMPT (/prompt)
  if (
    lower.startsWith('/prompt') ||
    /^(?:add|append|tilføj)\s+(?:rule|regel|prompt|instruction)\s+/i.test(lower)
  ) {
    return handleAppendPromptRule(userId, tenants, input);
  }

  // 8. CREATE DEMO / TEST LEAD FOR EXISTING CLIENT (/lead)
  if (
    lower.startsWith('/lead') ||
    /^(?:create|add|opret)\s+(?:a\s+)?(?:demo\s+|test\s+)?lead\s+/i.test(lower)
  ) {
    return handleCreateDemoLead(userId, tenants, input);
  }

  // 9. SWITCH RECEPTION MODE & TRANSFER PHONE (/mode or natural language)
  if (
    lower.startsWith('/mode') ||
    /^(?:set|switch|change|skift)\s+(?:mode|reception|telefoni)/i.test(lower) ||
    /\b(voice_ai|human_forward|hybrid)\b/i.test(lower)
  ) {
    return handleReceptionMode(userId, tenants, input);
  }

  // 10. TOGGLE WORKSPACE FEATURE (/feature or enable/disable)
  if (
    lower.startsWith('/feature') ||
    /^(?:enable|disable|toggle|aktiver|deaktiver|slå)\s+/i.test(lower)
  ) {
    return handleFeatureToggle(userId, tenants, input);
  }

  // 11. BROADCAST NOTICE (/notice or broadcast)
  if (
    lower.startsWith('/notice') ||
    lower.startsWith('/broadcast') ||
    /^(?:set|clear|remove|sæt|fjern)\s+(?:notice|broadcast|opslag|besked)/i.test(lower)
  ) {
    return handleBroadcastNotice(userId, tenants, input, confirmed);
  }

  // 12. ADD KNOWLEDGE ITEM (/kb or add knowledge)
  if (
    lower.startsWith('/kb') ||
    /^(?:add|tilføj)\s+(?:kb|knowledge|viden|fact)/i.test(lower)
  ) {
    return handleAddKnowledge(userId, tenants, input);
  }

  // 13. JUMP TO CLIENT OR GENERATE DEMO LINKS (/go, /demo, open, jump)
  if (
    lower.startsWith('/go') ||
    lower.startsWith('/demo') ||
    /^(?:go to|open|jump|demo|showcase|åbn|gå til)\s+/i.test(lower)
  ) {
    return handleJumpOrDemo(tenants, input);
  }

  // Fuzzy fallback: if the command matches a client name directly, show their quick jump card
  const matched = matchTenant(tenants, input);
  if (matched) {
    return buildTenantLinksResponse(matched);
  }

  return {
    ok: false,
    action: 'unknown',
    summary: `Didn't recognize "${input}". Try /new, /stats, /emergencies, /pause, /resume, /mode, /feature, /greeting, /prompt, /lead, /notice, /kb, or /demo.`,
    card: buildHelpResponse().card,
  };
}

function buildHelpResponse(): AgencyCommandResponse {
  return {
    ok: true,
    action: 'help',
    summary: 'Agency Personal AI Command Center ready. Speak or type any command below.',
    card: {
      kind: 'help',
      title: 'Agency Command Grammar',
      subtitle: 'Zero-click control across all client workspaces, AI receptionists, and demos.',
      details: [
        { label: 'Spin up client', value: '/new Nordisk VVS ApS owner "Søren Holm" phone +4522334455 email soren@nordiskvvs.dk' },
        { label: 'Pause / Resume', value: '/pause dansk-byg  ·  /resume dansk-byg' },
        { label: 'Switch mode', value: '/mode dansk-byg hybrid phone +4520112233' },
        { label: 'Toggle feature', value: '/feature dansk-byg chatbot on (ai_caller, chatbot, leads_crm, antigravity, calendar)' },
        { label: 'Greeting / Prompt', value: '/greeting dansk-byg Hej, du har ringet til...  ·  /prompt dansk-byg Vi laver ikke hvidevarer' },
        { label: 'Demo lead / Emergencies', value: '/lead dansk-byg Henrik Demo utæt tagrende  ·  /emergencies  ·  /stats' },
      ],
    },
  };
}

function buildPulseResponse(tenants: TenantSummary[]): AgencyCommandResponse {
  const activeCount = tenants.filter((t) => t.status === 'active').length;
  const totalPipeline = tenants.reduce((acc, t) => acc + t.pipeline_dkk, 0);
  const totalCalls = tenants.reduce((acc, t) => acc + t.call_count, 0);
  const totalContacts = tenants.reduce((acc, t) => acc + t.contact_count, 0);
  const totalDire = tenants.reduce((acc, t) => acc + t.open_dire, 0);

  const sortedByPipeline = [...tenants].sort((a, b) => b.pipeline_dkk - a.pipeline_dkk).slice(0, 4);

  return {
    ok: true,
    action: 'agency.inspect_pulse',
    summary: `${activeCount}/${tenants.length} active clients · ${dkk(totalPipeline)} pipeline · ${totalDire} open emergencies.`,
    card: {
      kind: 'pulse',
      title: 'Agency Live Portfolio Pulse',
      subtitle: 'Real-time cross-tenant telemetry across all workspaces.',
      metrics: [
        { label: 'Total Pipeline', value: dkk(totalPipeline), tone: 'accent' },
        { label: 'Active Clients', value: `${activeCount} / ${tenants.length}`, tone: 'live' },
        { label: 'Calls / Callers', value: `${totalCalls} / ${totalContacts}`, tone: 'default' },
        { label: 'Open Emergencies', value: String(totalDire), tone: totalDire > 0 ? 'warn' : 'live' },
      ],
      links: sortedByPipeline.map((t) => ({
        label: `${t.name} (${dkk(t.pipeline_dkk)})`,
        href: `/agency/clients/${t.id}`,
      })),
    },
  };
}

async function handleListEmergencies(
  userId: string,
  tenants: TenantSummary[],
): Promise<AgencyCommandResponse> {
  const rows = await withUser(userId, (tx) => tx<
    Array<{
      id: string;
      tenant_id: string;
      reason: string;
      urgency: number;
      briefing: string | null;
      status: string;
      created_at: string;
    }>
  >`
    select id, tenant_id, reason, urgency, briefing, status, created_at
      from public.conversation_escalations
     where status <> 'resolved'
     order by urgency desc, created_at desc
     limit 8
  `).catch(() => []);

  const tenantById = new Map(tenants.map((t) => [t.id, t]));
  const details = rows.map((row) => {
    const t = tenantById.get(row.tenant_id);
    const localTime = new Date(row.created_at).toLocaleString('en-GB', {
      timeZone: 'Europe/Copenhagen',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    return {
      label: `${t?.name ?? 'Client'} · P${row.urgency} · ${localTime} CET`,
      value: `${row.reason}: ${(row.briefing || 'Awaiting operator review').slice(0, 120)}`,
    };
  });

  const uniqueTenantIds = Array.from(new Set(rows.map((r) => r.tenant_id))).slice(0, 4);
  return {
    ok: true,
    action: 'agency.list_emergencies',
    summary:
      rows.length === 0
        ? 'All clear — zero open emergencies across all client workspaces.'
        : `${rows.length} open emergency escalation(s) requiring attention.`,
    card: {
      kind: 'pulse',
      title: rows.length === 0 ? 'Zero Open Emergencies' : `Open Emergencies (${rows.length})`,
      subtitle: 'All timestamps shown in Europe/Copenhagen local time.',
      metrics: [
        { label: 'Open Cases', value: String(rows.length), tone: rows.length > 0 ? 'warn' : 'live' },
        { label: 'Priority 5', value: String(rows.filter((r) => r.urgency >= 5).length), tone: rows.some((r) => r.urgency >= 5) ? 'warn' : 'default' },
      ],
      details: details.length > 0 ? details : undefined,
      links: uniqueTenantIds
        .map((id) => tenantById.get(id))
        .filter((t): t is TenantSummary => Boolean(t))
        .map((t) => ({ label: `Open ${t.name}`, href: `/agency/clients/${t.id}` })),
    },
  };
}

async function handleProvisionClient(userId: string, input: string): Promise<AgencyCommandResponse> {
  const stripped = input
    .replace(/^\/new\s*/i, '')
    .replace(/^(?:spin up|create|launch|provision|opret|ny)\s+(?:a\s+)?(?:new\s+)?(?:client|workspace|kunde|arbejdsrum)\s*/i, '')
    .trim();

  const ownerName = extractKeyedField(stripped, ['owner', 'ejer']) || 'Indehaver';
  const emailMatch = stripped.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = stripped.match(/(?:\+45[\s-]?)?(?:\d[\s-]?){8}/);
  const langRaw = extractKeyedField(stripped, ['lang', 'sprog'])?.toLowerCase();
  const defaultLanguage: 'da-DK' | 'en-US' = langRaw?.startsWith('en') ? 'en-US' : 'da-DK';

  const nameRaw = stripped
    .split(/\b(?:owner|ejer|phone|tlf|email|mail|lang|sprog|did)\b/i)[0]
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '')
    .replace(/(?:\+45[\s-]?)?(?:\d[\s-]?){8}/g, '')
    .replace(/^["'\s:,-]+|["'\s:,-]+$/g, '')
    .trim();

  if (nameRaw.length < 2) {
    return {
      ok: false,
      action: 'tenant.provision',
      summary: 'Include a company name to spin up a client workspace.',
      card: {
        kind: 'error',
        title: 'Missing Company Name',
        subtitle: 'Example: /new Nordisk VVS ApS owner "Søren Holm" phone +4522334455 email soren@nordiskvvs.dk',
      },
    };
  }

  let slug = slugifyCompany(nameRaw);
  const ownerPhone = phoneMatch ? phoneMatch[0].replace(/\s+/g, '') : '+4520000000';
  const ownerEmail = emailMatch ? emailMatch[0].toLowerCase() : `owner@${slug}.dk`;
  const initialPassword = generateInitialPassword();

  let created: { id: string; slug: string };
  try {
    created = await createTenantWithAgent(userId, {
      name: nameRaw,
      slug,
      ownerName,
      ownerPhone,
      ownerEmail,
      defaultLanguage,
      initialPassword,
    });
  } catch (err) {
    if (err instanceof DuplicateError && err.field === 'slug') {
      slug = `${slug}-${randomBytes(2).toString('hex')}`;
      created = await createTenantWithAgent(userId, {
        name: nameRaw,
        slug,
        ownerName,
        ownerPhone,
        ownerEmail,
        defaultLanguage,
        initialPassword,
      });
    } else {
      throw err;
    }
  }

  await updateTenantFacts(userId, created.id, {
    businessHours: DEFAULT_HOURS,
    pricingCatalog: DEFAULT_DANISH_TRADES_CATALOG,
  });

  const demoContact = await createContact(userId, created.id, {
    fullName: 'Mads Demo (Testkunde)',
    phoneNumber: '+45 20 11 22 33',
    email: `demo@${created.slug}.dk`,
    preferredLanguage: defaultLanguage === 'da-DK' ? 'da' : 'en',
    preferredChannel: 'voice_instant_webrtc',
    pipelineStage: 'qualified',
    leadScore: 84,
    estimatedValueDkk: 48500,
    sharedMemorySummary: 'Demo lead auto-seeded via Agency Personal AI Command Center.',
  }).catch(() => null);

  const links: CommandLink[] = [
    { label: 'Open Client Studio', href: `/agency/clients/${created.id}` },
    { label: 'Launch Live Showcase', href: `/showcase/${created.slug}`, external: true },
  ];
  if (demoContact) {
    links.push(
      { label: 'Instant Voice Call', href: `/call/${demoContact.id}`, external: true },
      { label: 'Instant Customer Chat', href: `/chat/${demoContact.id}`, external: true },
    );
  }

  return {
    ok: true,
    action: 'tenant.provision',
    summary: `Workspace "${nameRaw}" spun up with Danish trades catalog, opening hours, owner login, and live demo links.`,
    card: {
      kind: 'provisioned',
      title: `${nameRaw} is live`,
      subtitle: `Slug /${created.slug} · ${defaultLanguage} · 4 default services & demo lead seeded.`,
      details: [
        { label: 'Owner Email', value: ownerEmail, copyable: true },
        { label: 'Temporary Password (shown once)', value: initialPassword, copyable: true },
        { label: 'Showcase URL', value: `/showcase/${created.slug}`, copyable: true },
      ],
      links,
    },
  };
}

async function handleWorkspaceStatus(
  userId: string,
  tenants: TenantSummary[],
  input: string,
): Promise<AgencyCommandResponse> {
  const isPause = /^(\/pause|pause|suspend|sæt\s+på\s+pause)/i.test(input);
  const nextStatus: 'active' | 'paused' = isPause ? 'paused' : 'active';
  const query = input
    .replace(/^\/(?:pause|resume)\s*/i, '')
    .replace(/^(?:pause|suspend|sæt\s+på\s+pause|resume|activate|unpause|genoptag|aktiver\s+kunde)\s*/i, '')
    .trim();

  const tenant = matchTenant(tenants, query);
  if (!tenant) {
    return {
      ok: false,
      action: 'tenant.set_status',
      summary: `Could not find a client matching "${query}".`,
      card: { kind: 'error', title: 'Client Not Found', subtitle: 'Example: /pause dansk-byg or /resume dansk-byg' },
    };
  }

  await withUser(userId, async (tx) => {
    await tx`
      update public.tenants
         set status = ${nextStatus},
             updated_at = now()
       where id = ${tenant.id}
    `;
  });

  return {
    ok: true,
    action: isPause ? 'tenant.pause' : 'tenant.resume',
    summary: `${tenant.name} is now ${nextStatus.toUpperCase()}.`,
    card: {
      kind: 'config_updated',
      title: `${tenant.name} · ${isPause ? 'Paused' : 'Active'}`,
      subtitle: isPause
        ? 'Inbound AI calls & client portal access are paused immediately.'
        : 'AI receptionist and client portal are live again.',
      metrics: [{ label: 'Workspace Status', value: nextStatus, tone: isPause ? 'warn' : 'live' }],
      links: [{ label: 'Open Client Studio', href: `/agency/clients/${tenant.id}` }],
    },
  };
}

async function handleUpdateGreeting(
  userId: string,
  tenants: TenantSummary[],
  input: string,
): Promise<AgencyCommandResponse> {
  const body = input
    .replace(/^\/greeting\s*/i, '')
    .replace(/^(?:set|change|update|ændr|skift)\s+(?:greeting|velkomst|velkomsthilsen)\s*(?:for|til)?\s*/i, '')
    .trim();

  const firstSpace = body.indexOf(' ');
  const targetToken = firstSpace > 0 ? body.slice(0, firstSpace).trim() : '';
  const greetingText = firstSpace > 0 ? body.slice(firstSpace + 1).replace(/^[:\s"'-]+|["']+$/g, '').trim() : '';
  const tenant = matchTenant(tenants, targetToken);

  if (!tenant || greetingText.length < 4) {
    return {
      ok: false,
      action: 'tenant.update_greeting',
      summary: 'Specify a client slug followed by the new greeting script.',
      card: {
        kind: 'error',
        title: 'Incomplete Greeting Command',
        subtitle: 'Example: /greeting dansk-byg Hej, du har ringet til Dansk Byg. Hvordan kan vi hjælpe?',
      },
    };
  }

  await withUser(userId, async (tx) => {
    await tx`
      update public.tenant_agent_config
         set greeting_script = ${greetingText.slice(0, 500)},
             updated_by = ${userId},
             updated_at = now()
       where tenant_id = ${tenant.id}
    `;
  });

  return {
    ok: true,
    action: 'tenant.update_greeting',
    summary: `Updated greeting script for ${tenant.name}.`,
    card: {
      kind: 'knowledge_updated',
      title: `${tenant.name} · Greeting Updated`,
      subtitle: `"${greetingText.slice(0, 200)}"`,
      links: [
        { label: 'Open Client Studio', href: `/agency/clients/${tenant.id}` },
        { label: 'Test in Showcase', href: `/showcase/${tenant.slug}`, external: true },
      ],
    },
  };
}

async function handleAppendPromptRule(
  userId: string,
  tenants: TenantSummary[],
  input: string,
): Promise<AgencyCommandResponse> {
  const body = input
    .replace(/^\/prompt\s*/i, '')
    .replace(/^(?:add|append|tilføj)\s+(?:rule|regel|prompt|instruction)\s*(?:to|for|til)?\s*/i, '')
    .trim();

  const firstSpace = body.indexOf(' ');
  const targetToken = firstSpace > 0 ? body.slice(0, firstSpace).trim() : '';
  const ruleText = firstSpace > 0 ? body.slice(firstSpace + 1).replace(/^[:\s-]+/, '').trim() : '';
  const tenant = matchTenant(tenants, targetToken);

  if (!tenant || ruleText.length < 4) {
    return {
      ok: false,
      action: 'tenant.append_prompt',
      summary: 'Specify a client slug followed by the rule to append.',
      card: {
        kind: 'error',
        title: 'Incomplete Prompt Command',
        subtitle: 'Example: /prompt dansk-byg Vi reparerer ikke hvidevarer.',
      },
    };
  }

  await withUser(userId, async (tx) => {
    await tx`
      update public.tenant_agent_config
         set customer_system_prompt = left(
               concat_ws(E'\n', nullif(customer_system_prompt, ''), ${`- ${ruleText.slice(0, 500)}`}),
               8000
             ),
             updated_by = ${userId},
             updated_at = now()
       where tenant_id = ${tenant.id}
    `;
  });

  return {
    ok: true,
    action: 'tenant.append_prompt',
    summary: `Appended rule to ${tenant.name}'s AI receptionist instructions (existing safety guardrails preserved).`,
    card: {
      kind: 'knowledge_updated',
      title: `${tenant.name} · Prompt Rule Appended`,
      subtitle: `Added: "${ruleText.slice(0, 200)}"`,
      links: [{ label: 'Inspect Prompt Studio', href: `/agency/clients/${tenant.id}` }],
    },
  };
}

async function handleCreateDemoLead(
  userId: string,
  tenants: TenantSummary[],
  input: string,
): Promise<AgencyCommandResponse> {
  const body = input
    .replace(/^\/lead\s*/i, '')
    .replace(/^(?:create|add|opret)\s+(?:a\s+)?(?:demo\s+|test\s+)?lead\s*(?:for|til)?\s*/i, '')
    .trim();

  const firstSpace = body.indexOf(' ');
  const targetToken = firstSpace > 0 ? body.slice(0, firstSpace).trim() : body;
  const rest = firstSpace > 0 ? body.slice(firstSpace + 1).trim() : '';
  const tenant = matchTenant(tenants, targetToken);

  if (!tenant) {
    return {
      ok: false,
      action: 'tenant.create_demo_lead',
      summary: `Could not find a client matching "${targetToken}".`,
      card: {
        kind: 'error',
        title: 'Client Not Found',
        subtitle: 'Example: /lead dansk-byg Henrik Demo +4520112233 utæt tagrende',
      },
    };
  }

  const phoneMatch = rest.match(/(?:\+45[\s-]?)?(?:\d[\s-]?){8}/);
  const phone = phoneMatch ? phoneMatch[0].replace(/\s+/g, '') : '+4520112233';
  const cleanedRest = rest.replace(/(?:\+45[\s-]?)?(?:\d[\s-]?){8}/g, '').trim();
  const parts = cleanedRest.split(/\s+/);
  const fullName = parts.slice(0, 2).join(' ') || 'Demo Kunde';
  const note = parts.slice(2).join(' ') || 'Demo lead created from Agency Command Center.';

  const created = await createContact(userId, tenant.id, {
    fullName,
    phoneNumber: phone,
    email: null,
    preferredLanguage: tenant.default_language?.startsWith('en') ? 'en' : 'da',
    preferredChannel: 'voice_instant_webrtc',
    pipelineStage: 'new_lead',
    leadScore: 75,
    estimatedValueDkk: 0,
    sharedMemorySummary: `[DEMO] ${note}`,
  });

  return {
    ok: true,
    action: 'tenant.create_demo_lead',
    summary: `Demo lead "${fullName}" created for ${tenant.name} with instant call & chat links.`,
    card: {
      kind: 'links',
      title: `Demo Lead Ready · ${tenant.name}`,
      subtitle: `${fullName} (${phone}) — ${note}`,
      links: [
        { label: 'Instant Voice Call', href: `/call/${created.id}`, external: true },
        { label: 'Instant Customer Chat', href: `/chat/${created.id}`, external: true },
        { label: 'Open Client Studio', href: `/agency/clients/${tenant.id}` },
      ],
    },
  };
}

async function handleReceptionMode(
  userId: string,
  tenants: TenantSummary[],
  input: string,
): Promise<AgencyCommandResponse> {
  const modeMatch = input.match(/\b(voice_ai|hybrid|human_forward)\b/i);
  const mode = modeMatch ? (modeMatch[1].toLowerCase() as 'voice_ai' | 'hybrid' | 'human_forward') : null;
  const phoneMatch = input.match(/(?:\+45[\s-]?)?(?:\d[\s-]?){8}/);
  const transferPhone = phoneMatch ? phoneMatch[0].replace(/\s+/g, '') : null;

  const cleaned = input
    .replace(/^\/mode\s*/i, '')
    .replace(/^(?:set|switch|change|skift)\s+(?:mode|reception|telefoni)\s*/i, '')
    .replace(/\b(voice_ai|hybrid|human_forward|phone|tlf|to|for|til)\b/gi, ' ')
    .replace(/(?:\+45[\s-]?)?(?:\d[\s-]?){8}/g, '')
    .trim();

  const tenant = matchTenant(tenants, cleaned);
  if (!tenant || !mode) {
    return {
      ok: false,
      action: 'tenant.configure_reception',
      summary: 'Specify both a client and a mode (voice_ai, hybrid, or human_forward).',
      card: {
        kind: 'error',
        title: 'Incomplete Mode Command',
        subtitle: 'Example: /mode dansk-byg hybrid phone +4520112233',
      },
    };
  }

  // Fail-closed prerequisite check: hybrid/human_forward requires a transfer or owner phone number
  if (mode !== 'voice_ai' && !transferPhone) {
    const existingPhones = await withUser(userId, (tx) => tx<
      Array<{ transfer_target_phone: string | null; owner_phone: string | null }>
    >`
      select transfer_target_phone, owner_phone from public.tenants where id = ${tenant.id} limit 1
    `);
    const hasPhone = Boolean(
      existingPhones[0]?.transfer_target_phone?.trim() || existingPhones[0]?.owner_phone?.trim(),
    );
    if (!hasPhone) {
      return {
        ok: false,
        action: 'tenant.configure_reception',
        summary: `Cannot enable ${mode} for ${tenant.name} without a transfer phone number.`,
        card: {
          kind: 'error',
          title: 'Transfer Phone Required',
          subtitle: `Include a phone number: /mode ${tenant.slug} ${mode} phone +4520112233`,
        },
      };
    }
  }

  const enableTransfer = mode !== 'voice_ai';
  await withUser(userId, async (tx) => {
    await tx`
      update public.tenants
         set reception_mode = ${mode},
             transfer_enabled = ${enableTransfer},
             transfer_target_phone = coalesce(${transferPhone}, transfer_target_phone),
             updated_at = now()
       where id = ${tenant.id}
    `;
  });

  return {
    ok: true,
    action: 'tenant.configure_reception',
    summary: `Updated ${tenant.name} reception mode to ${mode}${transferPhone ? ` (transfer: ${transferPhone})` : ''}.`,
    card: {
      kind: 'config_updated',
      title: `${tenant.name} · Reception Updated`,
      subtitle: `Live routing switched to ${mode.replace('_', ' ')} immediately.`,
      metrics: [
        { label: 'Reception Mode', value: mode, tone: 'accent' },
        { label: 'Transfer Phone', value: transferPhone ?? 'Existing on file', tone: 'default' },
      ],
      links: [
        { label: 'Open Client Studio', href: `/agency/clients/${tenant.id}` },
        { label: 'Telephony Hub', href: '/agency/telephony' },
      ],
    },
  };
}

async function handleFeatureToggle(
  userId: string,
  tenants: TenantSummary[],
  input: string,
): Promise<AgencyCommandResponse> {
  const enable = !/\b(off|false|disable|deaktiver|fra)\b/i.test(input);
  const rawMatch = input.match(/\b(ai_caller|voice|caller|chatbot|chat|leads_crm|leads|crm|antigravity|copilot|settings|meta_ads|meta|ai_seo|seo|calendar)\b/i);
  const featureKey = rawMatch ? FEATURE_ALIASES[rawMatch[1].toLowerCase()] : null;

  const cleaned = input
    .replace(/^\/feature\s*/i, '')
    .replace(/\b(enable|disable|toggle|aktiver|deaktiver|slå|til|fra|on|off|true|false|for|ai_caller|voice|caller|chatbot|chat|leads_crm|leads|crm|antigravity|copilot|settings|meta_ads|meta|ai_seo|seo|calendar)\b/gi, ' ')
    .trim();

  const tenant = matchTenant(tenants, cleaned);
  if (!tenant || !featureKey) {
    return {
      ok: false,
      action: 'tenant.toggle_feature',
      summary: 'Specify a client, feature (ai_caller, chatbot, leads_crm, antigravity, settings, meta_ads, ai_seo, calendar), and on/off.',
      card: {
        kind: 'error',
        title: 'Incomplete Feature Command',
        subtitle: 'Example: /feature dansk-byg chatbot on',
      },
    };
  }

  const nextFeatures = await withUser(userId, async (tx) => {
    const rows = await tx<Array<{ enabled_features: unknown }>>`
      select enabled_features from public.tenants where id = ${tenant.id} limit 1
    `;
    const current = Array.isArray(rows[0]?.enabled_features)
      ? (rows[0].enabled_features as unknown[]).map(String)
      : [];
    const set = new Set(current);
    if (enable) set.add(featureKey);
    else set.delete(featureKey);
    const updated = Array.from(set);
    await tx`
      update public.tenants
         set enabled_features = ${jsonb(updated)}::jsonb,
             updated_at = now()
       where id = ${tenant.id}
    `;
    return updated;
  });

  return {
    ok: true,
    action: 'tenant.toggle_feature',
    summary: `${enable ? 'Enabled' : 'Disabled'} "${featureKey}" for ${tenant.name}.`,
    card: {
      kind: 'config_updated',
      title: `${tenant.name} · Feature ${enable ? 'Enabled' : 'Disabled'}`,
      subtitle: `Active features (${nextFeatures.length}): ${nextFeatures.join(', ') || 'none'}`,
      links: [{ label: 'Open Client Studio', href: `/agency/clients/${tenant.id}` }],
    },
  };
}

async function handleBroadcastNotice(
  userId: string,
  tenants: TenantSummary[],
  input: string,
  confirmed: boolean,
): Promise<AgencyCommandResponse> {
  const isClear = /\b(clear|remove|fjern|slet|ryd)\b/i.test(input);
  const body = input
    .replace(/^\/(?:notice|broadcast)\s*/i, '')
    .replace(/^(?:set|clear|remove|sæt|fjern)\s+(?:notice|broadcast|opslag|besked)\s*/i, '')
    .trim();

  const firstSpace = body.indexOf(' ');
  const targetToken = firstSpace > 0 ? body.slice(0, firstSpace).trim() : body.trim();
  const message = isClear ? null : (firstSpace > 0 ? body.slice(firstSpace + 1).replace(/^[:\s-]+/, '').trim() : '');

  if (targetToken.toLowerCase() === 'all' || targetToken.toLowerCase() === 'alle') {
    if (!isClear && !message) {
      return {
        ok: false,
        action: 'tenant.broadcast_all',
        summary: 'Provide a broadcast message after "all".',
        card: { kind: 'error', title: 'Missing Notice Text', subtitle: 'Example: /notice all Vi holder lukket i påsken' },
      };
    }
    if (!confirmed) {
      return {
        ok: true,
        action: 'tenant.broadcast_all_confirm',
        summary: `Confirmation required: this will update the live AI notice across all ${tenants.length} client workspaces.`,
        card: {
          kind: 'confirm',
          title: `Broadcast to all ${tenants.length} clients?`,
          subtitle: isClear
            ? 'This will clear the active broadcast notice on every client receptionist.'
            : `Message: "${message}"`,
          confirmCommand: input,
          affectedCount: tenants.length,
        },
      };
    }
    await Promise.all(
      tenants.map((t) => updateTenantFacts(userId, t.id, { activeBroadcastMessage: message })),
    );
    return {
      ok: true,
      action: 'tenant.broadcast_all',
      summary: isClear
        ? `Cleared broadcast notice across all ${tenants.length} clients.`
        : `Broadcast notice pushed to all ${tenants.length} clients.`,
      card: {
        kind: 'knowledge_updated',
        title: `Agency-Wide Notice ${isClear ? 'Cleared' : 'Published'}`,
        subtitle: isClear ? 'All receptionists returned to standard greeting.' : `"${message}"`,
        metrics: [{ label: 'Workspaces Updated', value: String(tenants.length), tone: 'live' }],
      },
    };
  }

  const tenant = matchTenant(tenants, targetToken);
  if (!tenant) {
    return {
      ok: false,
      action: 'tenant.update_notice',
      summary: `Could not find a client matching "${targetToken}".`,
      card: { kind: 'error', title: 'Client Not Found', subtitle: 'Use a client slug or "all" for every workspace.' },
    };
  }

  if (!isClear && !message) {
    return {
      ok: false,
      action: 'tenant.update_notice',
      summary: 'Provide a message after the client name.',
      card: { kind: 'error', title: 'Missing Notice Text', subtitle: `Example: /notice ${tenant.slug} Lukket fredag kl. 13` },
    };
  }

  await updateTenantFacts(userId, tenant.id, { activeBroadcastMessage: message });
  return {
    ok: true,
    action: 'tenant.update_notice',
    summary: isClear
      ? `Cleared live broadcast notice for ${tenant.name}.`
      : `Updated live broadcast notice for ${tenant.name}.`,
    card: {
      kind: 'knowledge_updated',
      title: `${tenant.name} · Notice ${isClear ? 'Cleared' : 'Live'}`,
      subtitle: isClear ? 'Standard receptionist script restored.' : `"${message}"`,
      links: [{ label: 'Open Client Studio', href: `/agency/clients/${tenant.id}` }],
    },
  };
}

async function handleAddKnowledge(
  userId: string,
  tenants: TenantSummary[],
  input: string,
): Promise<AgencyCommandResponse> {
  const body = input
    .replace(/^\/kb\s*/i, '')
    .replace(/^(?:add|tilføj)\s+(?:kb|knowledge|viden|fact)\s*(?:to|for|til)?\s*/i, '')
    .trim();

  const firstSpace = body.indexOf(' ');
  const targetToken = firstSpace > 0 ? body.slice(0, firstSpace).trim() : '';
  const rest = firstSpace > 0 ? body.slice(firstSpace + 1).trim() : '';
  const tenant = matchTenant(tenants, targetToken);

  if (!tenant || rest.length < 3) {
    return {
      ok: false,
      action: 'tenant.update_knowledge',
      summary: 'Provide a client slug followed by "Title: Content".',
      card: {
        kind: 'error',
        title: 'Incomplete Knowledge Command',
        subtitle: 'Example: /kb dansk-byg Garanti: 5 års garanti på alt tømrerarbejde',
      },
    };
  }

  const colonIdx = rest.indexOf(':');
  const title = colonIdx > 0 && colonIdx < 64 ? rest.slice(0, colonIdx).trim() : 'Agency Update';
  const content = colonIdx > 0 && colonIdx < 64 ? rest.slice(colonIdx + 1).trim() : rest;

  await createKnowledgeItem(userId, tenant.id, {
    title,
    content,
    category: 'agency_command',
    priority: 10,
  });

  return {
    ok: true,
    action: 'tenant.update_knowledge',
    summary: `Added knowledge item "${title}" to ${tenant.name}. The AI receptionist quotes it immediately.`,
    card: {
      kind: 'knowledge_updated',
      title: `${tenant.name} · Knowledge Added`,
      subtitle: `${title}: ${content}`,
      links: [
        { label: 'Open Client Studio', href: `/agency/clients/${tenant.id}` },
        { label: 'Test in Showcase', href: `/showcase/${tenant.slug}`, external: true },
      ],
    },
  };
}

function handleJumpOrDemo(tenants: TenantSummary[], input: string): AgencyCommandResponse {
  const query = input
    .replace(/^\/(?:go|demo)\s*/i, '')
    .replace(/^(?:go to|open|jump|demo|showcase|åbn|gå til)\s*(?:to|for|til)?\s*/i, '')
    .trim();

  const tenant = matchTenant(tenants, query);
  if (!tenant) {
    return {
      ok: false,
      action: 'tenant.navigate_or_demo',
      summary: `No client matched "${query}". Available: ${tenants.map((t) => t.slug).join(', ') || 'none'}.`,
      card: {
        kind: 'error',
        title: 'Client Not Found',
        subtitle: 'Try one of your active workspaces below.',
        links: tenants.slice(0, 4).map((t) => ({ label: t.name, href: `/agency/clients/${t.id}` })),
      },
    };
  }

  return buildTenantLinksResponse(tenant);
}

function buildTenantLinksResponse(tenant: TenantSummary): AgencyCommandResponse {
  return {
    ok: true,
    action: 'tenant.navigate_or_demo',
    summary: `Quick links ready for ${tenant.name} (/${tenant.slug}).`,
    card: {
      kind: 'links',
      title: tenant.name,
      subtitle: `/${tenant.slug} · ${tenant.reception_mode ?? 'voice_ai'} · ${dkk(tenant.pipeline_dkk)} pipeline`,
      metrics: [
        { label: 'Callers', value: String(tenant.contact_count) },
        { label: 'Calls', value: String(tenant.call_count) },
        { label: 'Emergencies', value: String(tenant.open_dire), tone: tenant.open_dire > 0 ? 'warn' : 'live' },
      ],
      links: [
        { label: 'Open Studio', href: `/agency/clients/${tenant.id}` },
        { label: 'Live Partner Showcase', href: `/showcase/${tenant.slug}`, external: true },
        { label: 'Telephony & DIDs', href: '/agency/telephony' },
      ],
    },
  };
}
