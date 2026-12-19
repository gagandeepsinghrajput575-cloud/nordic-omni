import { withUser, jsonb } from '@/lib/db/client';
import { withDemoWorkspaceLock } from '@/lib/db/demo-workspace-reset';
import { hashPassword } from '@/lib/auth/password';
import { appUrl } from '@/lib/app-url';
import type { CatalogItem } from '@/lib/estimation';
import { signReviewToken } from '@/lib/review/tokens';
import {
  computeFormalOfferTokenTtlSeconds,
  signFormalOfferToken,
} from '@/lib/quotes/offer-tokens';
import {
  OfferTransitionError,
  createContractorQuoteRecord,
  publishContractorQuoteRecord,
  updateContractorQuoteDraftRecord,
} from '@/lib/db/trusted-records';

/**
 * Write functions. Every one runs inside withUser(), so `app.user_id` is set and
 * Row Level Security decides whether the write is allowed. Nothing here
 * re-implements authorization in TypeScript — if RLS denies, the statement
 * affects zero rows or raises. That is the whole point.
 */

/** Thrown when a unique constraint fires. Actions turn this into a field error. */
export class DuplicateError extends Error {
  readonly field: string;
  constructor(field: string, message = 'That value already exists.') {
    super(message);
    this.name = 'DuplicateError';
    this.field = field;
  }
}

/** Maps Postgres errors to something an action can render without leaking SQL. */
export function rethrow(e: unknown): never {
  const err = e as { code?: string; constraint_name?: string };
  if (err?.code === '23505') {
    const c = err.constraint_name ?? '';
    const field = c.includes('phone')
      ? 'phone_number'
      : c.includes('email')
        ? 'email'
        : c.includes('slug')
          ? 'slug'
          : 'value';
    throw new DuplicateError(field);
  }
  if (err?.code === '42501') {
    throw new Error('Not permitted.');
  }
  throw e;
}

/* ------------------------------------------------------------- Contacts --- */

export interface NewContactInput {
  fullName: string;
  phoneNumber: string | null;
  email: string | null;
  preferredLanguage: 'da' | 'en';
  preferredChannel: string;
  pipelineStage: string;
  leadScore: number;
  estimatedValueDkk: number;
  sharedMemorySummary: string;
}

export async function createContact(
  userId: string,
  tenantId: string,
  input: NewContactInput
): Promise<{ id: string }> {
  return withUser(userId, async (tx) => {
    try {
      const rows = await tx`
        insert into contacts (
          tenant_id, full_name, phone_number, email, preferred_language,
          preferred_channel, pipeline_stage, lead_score, estimated_value_dkk,
          shared_memory_summary
        ) values (
          ${tenantId}, ${input.fullName}, ${input.phoneNumber || null}, ${input.email || null},
          ${input.preferredLanguage}, ${input.preferredChannel}::channel_type,
          ${input.pipelineStage}::pipeline_stage, ${input.leadScore},
          ${input.estimatedValueDkk}, ${input.sharedMemorySummary}
        )
        returning id
      `;
      return { id: rows[0].id as string };
    } catch (e) {
      rethrow(e);
    }
  });
}

/**
 * Partial update. `null` means "leave alone"; pass an explicit value to change.
 * `ai_auto_reply_enabled = false` also stamps `last_human_takeover_at`, which is
 * what the agent reads to decide it must stay silent.
 */
export async function updateContact(
  userId: string,
  contactId: string,
  patch: Partial<NewContactInput> & { aiAutoReplyEnabled?: boolean }
): Promise<number> {
  const stage = patch.pipelineStage ?? null;
  return withUser(userId, async (tx) => {
    try {
      const rows = await tx`
        update contacts set
          full_name              = coalesce(${patch.fullName ?? null}, full_name),
          phone_number           = coalesce(${patch.phoneNumber ?? null}, phone_number),
          email                  = coalesce(${patch.email ?? null}, email),
          preferred_language     = coalesce(${patch.preferredLanguage ?? null}, preferred_language),
          pipeline_stage         = coalesce(${stage}::pipeline_stage, pipeline_stage),
          lead_score             = coalesce(${patch.leadScore ?? null}, lead_score),
          estimated_value_dkk    = coalesce(${patch.estimatedValueDkk ?? null}, estimated_value_dkk),
          shared_memory_summary  = coalesce(${patch.sharedMemorySummary ?? null}, shared_memory_summary),
          ai_auto_reply_enabled  = coalesce(${patch.aiAutoReplyEnabled ?? null}, ai_auto_reply_enabled),
          last_human_takeover_at = case
            when ${patch.aiAutoReplyEnabled ?? null} = false then now()
            else last_human_takeover_at
          end,
          updated_at             = now()
        where id = ${contactId}
        returning id
      `;
      return rows.length;
    } catch (e) {
      rethrow(e);
    }
  });
}

export async function deleteContact(userId: string, contactId: string): Promise<number> {
  return withUser(userId, async (tx) => {
    const rows = await tx`delete from contacts where id = ${contactId} returning id`;
    return rows.length;
  });
}

/* --------------------------------------------------------------- Tenant --- */

export interface NewTenantInput {
  name: string;
  slug: string;
  ownerName: string;
  ownerPhone: string;
  ownerEmail: string;
  ownerPassword?: string;
  defaultLanguage: 'da-DK' | 'en-US';
  did?: string | null;
  initialPassword: string;
}

/**
 * Creates the workspace and its agent config **in one transaction**, so a
 * half-provisioned client can never exist. Both inserts pass RLS as agency
 * staff (`tenants_agency_insert`, `agent_config_agency_write`).
 *
 * It fabricates nothing: no invented owner, no invented opening hours, no
 * placeholder contacts. Compare with the provisioning wizard this replaces,
 * which always returned `Lars Henriksen` and inserted a fake test lead.
 */
export async function createTenantWithAgent(
  userId: string,
  input: NewTenantInput
): Promise<{ id: string; slug: string }> {
  return withUser(userId, async (tx) => {
    try {
      const danish = input.defaultLanguage === 'da-DK';

      const businessPrompt = danish
        ? `Du er den indgående AI-receptionist for ${input.name}. Du tager imod opkald, ` +
          `forstår kundens problem, giver priser fra priskataloget og booker en tid, når ` +
          `kunden bekræfter. Du er kortfattet, venlig og professionel.`
        : `You are the inbound AI receptionist for ${input.name}. You take calls, understand ` +
          `the customer's problem, quote prices from the price catalogue and book an ` +
          `appointment once the customer confirms. Be brief, warm and professional.`;

      const copilotPrompt = danish
        ? `Du er co-pilot for ejeren af ${input.name}. Svar kort på dansk, og brug værktøjerne til at slå kunder og opkald op.`
        : `You are the co-pilot for the owner of ${input.name}. Answer briefly, and use the tools to look up customers and calls.`;

      const greeting = danish
        ? `Hej, du er kommet til ${input.name}. Hvordan kan jeg hjælpe?`
        : `Hi, you have reached ${input.name}. How can I help?`;

      const escalation = {
        emergency_keywords: danish
          ? ['vandskade', 'sprunget rør', 'oversvømmelse', 'akut']
          : ['water damage', 'burst pipe', 'flooding', 'urgent'],
        always_escalate_on_human_request: true,
        escalate_outside_opening_hours: false,
      };

      // Empty hours and empty price list on purpose: the client fills them in.
      const tenants = await tx`
        insert into tenants (
          name, slug, owner_name, owner_phone, owner_email, default_language,
          business_hours, pricing_catalog, status
        ) values (
          ${input.name}, ${input.slug}, ${input.ownerName}, ${input.ownerPhone},
          ${input.ownerEmail}, ${input.defaultLanguage}, '{}'::jsonb, '[]'::jsonb, 'active'
        )
        returning id, slug
      `;

      const tenantId = tenants[0].id as string;
      if (input.did) await tx`update tenants set flynumber_did = ${input.did} where id = ${tenantId}`;
      const passwordHash = hashPassword(input.initialPassword);
      await tx`select provision_tenant_member(${tenantId}, ${input.ownerEmail}, ${passwordHash}, ${input.ownerName}, 'owner', true)`;

      await tx`
        insert into tenant_agent_config (
          tenant_id, customer_system_prompt, copilot_system_prompt,
          greeting_script, escalation_policy, stt_language, updated_by
        ) values (
          ${tenantId}, ${businessPrompt}, ${copilotPrompt}, ${greeting},
          ${jsonb(escalation)}, ${danish ? 'da' : 'en'}, ${userId}
        )
      `;

      return { id: tenantId, slug: tenants[0].slug as string };
    } catch (e) {
      rethrow(e);
    }
  });
}

/* ---------------------------------------------------------------- Facts --- */

export interface TenantFactsPatch {
  ownerName?: string;
  ownerPhone?: string;
  ownerEmail?: string;
  /** `null` clears the broadcast; `undefined` leaves it untouched. */
  activeBroadcastMessage?: string | null;
  businessHours?: Record<string, { open: string; close: string; closed: boolean }>;
  pricingCatalog?: import('@/lib/estimation').CatalogItem[];
  autoReviewEnabled?: boolean;
}

/**
 * Client-editable facts. Permitted by `tenants_client_update` for the tenant
 * owner, and by the same policy for agency staff. Behaviour columns are absent
 * from this function entirely — they live in `tenant_agent_config`.
 */
export async function updateTenantFacts(
  userId: string,
  tenantId: string,
  patch: TenantFactsPatch
): Promise<number> {
  const hasBroadcast = patch.activeBroadcastMessage !== undefined;
  const broadcast = patch.activeBroadcastMessage ?? null;
  const hours = patch.businessHours ? jsonb(patch.businessHours) : null;
  const prices = patch.pricingCatalog ? jsonb(patch.pricingCatalog) : null;
  const hasAutoReview = patch.autoReviewEnabled !== undefined;
  const autoReview = patch.autoReviewEnabled ?? false;

  return withUser(userId, async (tx) => {
    const rows = await tx`
      update tenants set
        owner_name               = coalesce(${patch.ownerName ?? null}, owner_name),
        owner_phone              = coalesce(${patch.ownerPhone ?? null}, owner_phone),
        owner_email              = coalesce(${patch.ownerEmail ?? null}, owner_email),
        active_broadcast_message = case
          when ${hasBroadcast} then ${broadcast}
          else active_broadcast_message
        end,
        business_hours           = coalesce(${hours}::jsonb, business_hours),
        pricing_catalog          = coalesce(${prices}::jsonb, pricing_catalog),
        auto_review_enabled      = case
          when ${hasAutoReview} then ${autoReview}
          else auto_review_enabled
        end,
        updated_at               = now()
      where id = ${tenantId}
      returning id
    `;
    return rows.length;
  });
}

/* ------------------------------------------------------------ Knowledge --- */

export interface KnowledgeInput {
  title: string;
  content: string;
  category: string;
  priority: number;
}

export async function createKnowledgeItem(
  userId: string,
  tenantId: string,
  item: KnowledgeInput
): Promise<{ id: string }> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      insert into knowledge_items (tenant_id, title, content, category, priority)
      values (${tenantId}, ${item.title}, ${item.content}, ${item.category}, ${item.priority})
      returning id
    `;
    return { id: rows[0].id as string };
  });
}

export async function updateKnowledgeItem(
  userId: string,
  tenantId: string,
  itemId: string,
  item: KnowledgeInput
): Promise<number> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      update knowledge_items set
        title = ${item.title},
        content = ${item.content},
        category = ${item.category},
        priority = ${item.priority},
        updated_at = now()
      where id = ${itemId} and tenant_id = ${tenantId}
      returning id
    `;
    return rows.length;
  });
}

export async function deleteKnowledgeItem(userId: string, tenantId: string, itemId: string): Promise<number> {
  return withUser(userId, async (tx) => {
    const rows = await tx`
      delete from knowledge_items where id = ${itemId} and tenant_id = ${tenantId} returning id
    `;
    return rows.length;
  });
}

/* ---------------------------------------------------------- Demo seeding --- */

/** A demo-seed failure with an HTTP status the route can return verbatim. */
export class DemoSeedError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'DemoSeedError';
    this.statusCode = statusCode;
  }
}

export interface DemoSeedResult {
  tenantId: string;
  slug: string;
  leadId: string;
  jobId: string;
  estimateQuoteId: string;
  offerQuoteId: string;
  offerPath: string;
  reviewPath: string;
  demoUrl: string;
  showcaseUrl: string;
  seeded: {
    businessHours: boolean;
    pricingCatalog: boolean;
    contact: boolean;
    estimate: boolean;
    offer: boolean;
    serviceJob: boolean;
  };
  idempotent: boolean;
}

/** Marker values make every seeded row findable again on a re-run. */
const DEMO_CONTACT_EMAIL = 'mette.jensen@example.dk';
const DEMO_CONTACT_NAME = 'Mette Jensen';
const DEMO_CONTACT_SUMMARY =
  'Ringede om vandskade i kælderen. Tilbud sendt og opgaven er udført. Kunden er tilfreds og vil gerne anmelde forløbet.';
const DEMO_ESTIMATE_TITLE = 'Vandskade i kælder – overslag';
const DEMO_ESTIMATE_SCOPE = 'Overslag på udbedring af vandskade i kælder inkl. tørring og nyt gulv.';
const DEMO_OFFER_TITLE = 'Udbedring af vandskade i kælder';
const DEMO_OFFER_SCOPE =
  'Fast tilbud på udbedring af vandskade i kælder: nedrivning, tørring, nyt gulv og sokkel. Alle priser er inkl. 25 % moms.';
const DEMO_JOB_TITLE = 'Udbedring af vandskade – afsluttet';
const DEMO_ESTIMATE_IDEM_KEY = 'demo-seed:estimate:v1';
const DEMO_OFFER_IDEM_KEY = 'demo-seed:offer:v1';

const DEMO_BUSINESS_HOURS: Record<string, { open: string; close: string; closed: boolean }> = {
  mon: { open: '07:00', close: '16:00', closed: false },
  tue: { open: '07:00', close: '16:00', closed: false },
  wed: { open: '07:00', close: '16:00', closed: false },
  thu: { open: '07:00', close: '16:00', closed: false },
  fri: { open: '07:00', close: '14:00', closed: false },
  sat: { open: '09:00', close: '13:00', closed: true },
  sun: { open: '00:00', close: '00:00', closed: true },
};

const DEMO_PRICING_CATALOG: CatalogItem[] = [
  { id: 'demo-timetakst', service: 'Timetakst', price_dkk: 795, unit: 'pr. time inkl. moms', vat_included: true },
  { id: 'demo-fremkoersel', service: 'Fremkørsel', price_dkk: 495, unit: 'pr. besøg inkl. moms', vat_included: true },
  {
    id: 'demo-badevaerelse',
    service: 'Badeværelse',
    price_dkk: 95000,
    unit: 'fra, inkl. moms',
    estimate_model: 'fixed',
    estimate_min_dkk: 95000,
    estimate_max_dkk: 165000,
    vat_included: true,
  },
  {
    id: 'demo-tag',
    service: 'Tagrenovering',
    price_dkk: 1400,
    unit: 'pr. m² inkl. moms',
    estimate_model: 'per_square_meter',
    estimate_min_dkk: 1400,
    estimate_max_dkk: 2400,
    vat_included: true,
  },
];

// Line totals are VAT-inclusive (25 % moms) and reconcile exactly to the quote totals.
const DEMO_ESTIMATE_LINE_ITEMS = [
  { title: 'Fugtmåling og nedrivning', quantity: 1, unit: 'opgave', unitPriceIncVatDkk: 3750, lineTotalIncVatDkk: 3750 },
  { title: 'Materialer og tørring', quantity: 1, unit: 'opgave', unitPriceIncVatDkk: 6250, lineTotalIncVatDkk: 6250 },
  { title: 'Håndværkertimer', quantity: 1, unit: 'opgave', unitPriceIncVatDkk: 5000, lineTotalIncVatDkk: 5000 },
];

const DEMO_OFFER_LINE_ITEMS = [
  { title: 'Udbedring af vandskade', quantity: 1, unit: 'opgave', unitPriceIncVatDkk: 6250, lineTotalIncVatDkk: 6250 },
  { title: 'Nyt gulv og sokkel', quantity: 1, unit: 'opgave', unitPriceIncVatDkk: 3750, lineTotalIncVatDkk: 3750 },
];

const sumLineTotals = (lines: { lineTotalIncVatDkk: number }[]): number =>
  Math.round(lines.reduce((sum, line) => sum + line.lineTotalIncVatDkk, 0) * 100) / 100;

const DEMO_ESTIMATE_TOTAL_DKK = sumLineTotals(DEMO_ESTIMATE_LINE_ITEMS);
const DEMO_OFFER_TOTAL_DKK = sumLineTotals(DEMO_OFFER_LINE_ITEMS);
const DEMO_ESTIMATE_BASE_EX_VAT_DKK = Math.round((DEMO_ESTIMATE_TOTAL_DKK / 1.25) * 100) / 100;
const DEMO_OFFER_BASE_EX_VAT_DKK = Math.round((DEMO_OFFER_TOTAL_DKK / 1.25) * 100) / 100;

interface DemoTraderIdentity {
  cvrNumber: string;
  contractorContact: string;
}

function resolveDemoTraderIdentity(input: {
  cvr?: string;
  address?: string;
  phone?: string;
  email?: string;
}): DemoTraderIdentity {
  const cvrNumber = input.cvr?.trim() ?? '';
  const contractorContact = [input.email?.trim(), input.phone?.trim(), input.address?.trim()]
    .filter((part): part is string => Boolean(part))
    .join(' · ');
  return { cvrNumber, contractorContact };
}

interface DemoSeedTenantRow {
  id: string;
  slug: string;
  name: string;
  workspace_type: string;
  business_hours: Record<string, unknown> | null;
  pricing_catalog: unknown[] | null;
}

type SeedQuoteRow = {
  id: string;
  tenant_id: string;
  contact_id: string;
  status: string;
  version_number: number;
  expires_at: string | null;
  updated_at: string;
  idempotentReplay?: boolean;
};

/**
 * Creates a demo quote through the trusted-record path and, on an idempotency
 * conflict (replay payload drift or a pre-0042 schema), falls back to the row
 * already stored for this tenant/contact/kind/title.
 */
async function ensureDemoQuote(
  args: Parameters<typeof createContractorQuoteRecord>[0] & { userId: string },
): Promise<SeedQuoteRow> {
  const { userId, ...createArgs } = args;
  try {
    const created = await createContractorQuoteRecord(createArgs);
    return created as unknown as SeedQuoteRow;
  } catch (err) {
    if (err instanceof OfferTransitionError && err.statusCode === 409) {
      const rows = await withUser(userId, async (tx) => {
        const found = await tx`
          select id, tenant_id, contact_id, status, version_number, expires_at, updated_at
            from public.contractor_quotes
           where tenant_id = ${createArgs.tenantId}::uuid
             and contact_id = ${createArgs.contactId}::uuid
             and quote_kind = ${createArgs.quoteKind}
             and title = ${createArgs.title}
           order by version_number desc
           limit 1
        `;
        return found;
      });
      const existing = rows[0] as unknown as SeedQuoteRow | undefined;
      if (existing) return { ...existing, idempotentReplay: true };
    }
    throw err;
  }
}

async function findPublishedDemoOffer(
  userId: string,
  tenantId: string,
  contactId: string,
): Promise<SeedQuoteRow | null> {
  const rows = await withUser(userId, async (tx) => {
    const found = await tx`
      select id, tenant_id, contact_id, status, version_number, expires_at, updated_at
        from public.contractor_quotes
       where tenant_id = ${tenantId}::uuid
         and contact_id = ${contactId}::uuid
         and quote_kind = 'formal_offer'
         and status in ('published', 'accepted')
       order by version_number desc
       limit 1
    `;
    return found;
  });
  return (rows[0] as unknown as SeedQuoteRow | undefined) ?? null;
}

/**
 * Clears prior demo activity before a re-seed, but only when the workspace is
 * still `workspace_type = 'demo'` under a row lock in this same transaction.
 *
 * Returns true when anything was reset. The canonical seeded rows are kept
 * when the workspace is already clean so a re-run stays idempotent; any stale
 * contact, message, quote, job, escalation, chat or review invitation (or a
 * trader-identity drift) triggers a full reset of the demo rows.
 */
async function resetDemoWorkspaceForReseed(
  userId: string,
  tenantId: string,
  identity: DemoTraderIdentity,
): Promise<boolean> {
  return withDemoWorkspaceLock({
    userId,
    tenantId,
    refuse: (reason) => new DemoSeedError(
      reason === 'not_found' ? 'Workspace not found'
        : reason === 'not_demo' ? 'Only demo workspaces can be seeded' : 'Agency access required',
      reason === 'not_found' ? 404 : reason === 'not_demo' ? 409 : 403,
    ),
    work: async (tx) => {

    const [canonicalContact] = await tx`
      select id, full_name, shared_memory_summary from public.contacts
       where tenant_id = ${tenantId}::uuid
         and lower(email) = lower(${DEMO_CONTACT_EMAIL})
       order by created_at asc
       limit 1
    `;
    const contactId = (canonicalContact?.id as string | undefined) ?? null;
    const contactNameOk =
      canonicalContact?.full_name === DEMO_CONTACT_NAME &&
      canonicalContact?.shared_memory_summary === DEMO_CONTACT_SUMMARY;

    const [counts] = await tx`
      select
        (select count(*)::int from public.contacts where tenant_id = ${tenantId}::uuid) as contacts,
        (select count(*)::int from public.messages where tenant_id = ${tenantId}::uuid) as messages,
        (select count(*)::int from public.conversation_escalations where tenant_id = ${tenantId}::uuid) as escalations,
        (select count(*)::int from public.client_chat_messages where tenant_id = ${tenantId}::uuid) as client_chat,
        (select count(*)::int from public.agency_client_messages where tenant_id = ${tenantId}::uuid) as agency_chat
    `;
    const contactCount = Number(counts?.contacts ?? 0);

    const [reviewTable] = await tx`select to_regclass('public.review_invitations') as name`;
    const hasReviewInvitations = Boolean(reviewTable?.name);
    const reviewCount = hasReviewInvitations
      ? Number(
          (
            await tx`select count(*)::int as n from public.review_invitations where tenant_id = ${tenantId}::uuid`
          )[0]?.n ?? 0,
        )
      : 0;

    const quotes = (await tx`
      select id, quote_kind, status, idempotency_key, title, scope_summary,
             total_inc_vat_dkk::float8 as total, cvr_number, contractor_contact
        from public.contractor_quotes
       where tenant_id = ${tenantId}::uuid
    `) as unknown as Array<{
      id: string;
      quote_kind: string;
      status: string;
      idempotency_key: string | null;
      title: string;
      scope_summary: string;
      total: number;
      cvr_number: string;
      contractor_contact: string;
    }>;
    const isCanonicalEstimate = (row: (typeof quotes)[number]) =>
      row.quote_kind === 'reviewed_estimate' &&
      row.idempotency_key === DEMO_ESTIMATE_IDEM_KEY &&
      row.title === DEMO_ESTIMATE_TITLE &&
      row.scope_summary === DEMO_ESTIMATE_SCOPE &&
      Number(row.total) === DEMO_ESTIMATE_TOTAL_DKK;
    const isCanonicalOffer = (row: (typeof quotes)[number]) =>
      row.quote_kind === 'formal_offer' &&
      row.idempotency_key === DEMO_OFFER_IDEM_KEY &&
      row.title === DEMO_OFFER_TITLE &&
      row.scope_summary === DEMO_OFFER_SCOPE &&
      Number(row.total) === DEMO_OFFER_TOTAL_DKK &&
      (row.status === 'published' || row.status === 'accepted') &&
      String(row.cvr_number ?? '') === identity.cvrNumber &&
      String(row.contractor_contact ?? '') === identity.contractorContact;
    const hasEstimate = quotes.some(isCanonicalEstimate);
    const hasOffer = quotes.some(isCanonicalOffer);
    const extraQuotes = quotes.filter((row) => !isCanonicalEstimate(row) && !isCanonicalOffer(row));

    const jobs = (await tx`
      select id, contact_id, title, status from public.service_jobs where tenant_id = ${tenantId}::uuid
    `) as unknown as Array<{ id: string; contact_id: string; title: string; status: string }>;
    const isCanonicalJob = (row: (typeof jobs)[number]) =>
      contactId !== null &&
      String(row.contact_id) === contactId &&
      row.title === DEMO_JOB_TITLE &&
      row.status === 'completed';
    const extraJobs = jobs.filter((row) => !isCanonicalJob(row));

    const dirty =
      Number(counts?.messages ?? 0) > 0 ||
      Number(counts?.escalations ?? 0) > 0 ||
      Number(counts?.client_chat ?? 0) > 0 ||
      Number(counts?.agency_chat ?? 0) > 0 ||
      reviewCount > 0 ||
      extraQuotes.length > 0 ||
      extraJobs.length > 0 ||
      (contactId === null ? contactCount > 0 : contactCount > 1 || !contactNameOk) ||
      (quotes.length > 0 && (!hasEstimate || !hasOffer)) ||
      (jobs.length > 0 && (extraJobs.length > 0 || jobs.length > 1));

    if (!dirty) return false;

    if (hasReviewInvitations) {
      await tx`delete from public.review_invitations where tenant_id = ${tenantId}::uuid`;
    }

    const [chatTable] = await tx`select to_regclass('public.agency_client_messages') as name`;
    if (chatTable?.name) {
      const [chatTrigger] = await tx`
        select 1 from pg_trigger
         where tgrelid = to_regclass('public.agency_client_messages')
           and tgname = 'agency_client_messages_immutable'
           and not tgisinternal
      `;
      // The chat audit trail is append-only by trigger. It is disabled only
      // inside this demo-only reset transaction and re-enabled before commit;
      // any failure rolls both the delete and the trigger change back.
      if (chatTrigger) await tx`alter table public.agency_client_messages disable trigger agency_client_messages_immutable`;
      await tx`delete from public.agency_client_messages where tenant_id = ${tenantId}::uuid`;
      if (chatTrigger) await tx`alter table public.agency_client_messages enable trigger agency_client_messages_immutable`;
    }

    await tx`delete from public.client_chat_messages where tenant_id = ${tenantId}::uuid`;
    await tx`delete from public.messages where tenant_id = ${tenantId}::uuid`;
    await tx`delete from public.conversation_escalations where tenant_id = ${tenantId}::uuid`;
    await tx`delete from public.service_jobs where tenant_id = ${tenantId}::uuid`;
    await tx`delete from public.contractor_quotes where tenant_id = ${tenantId}::uuid`;
    await tx`delete from public.contacts where tenant_id = ${tenantId}::uuid`;
    return true;
    },
  });
}

/**
 * Turns a freshly provisioned demo workspace into a realistic one, idempotently.
 *
 * Agency-only (enforced by the route, re-checked here through RLS and
 * `is_agency()`), and it refuses real client workspaces outright so a demo
 * fixture can never write into a paying customer's data.
 *
 * Every row is either keyed by a deterministic marker (contact e-mail, quote
 * idempotency key, seeded titles) or checked before insert, so a second call
 * returns the same ids and creates no duplicates. A reused demo workspace is
 * reset first so stale rows cannot leak into screenshots.
 */
export async function seedDemoWorkspace(
  userId: string,
  input: {
    tenantId?: string;
    slug?: string;
    cvr?: string;
    address?: string;
    phone?: string;
    email?: string;
  },
): Promise<DemoSeedResult> {
  const tenantRows = await withUser(userId, async (tx) => {
    const [access] = await tx`select public.is_agency() as is_agency`;
    if (!access?.is_agency) throw new DemoSeedError('Agency access required', 403);
    const rows = input.tenantId
      ? await tx`
          select id, slug, name, workspace_type, business_hours, pricing_catalog
            from public.tenants where id = ${input.tenantId}::uuid limit 1
        `
      : await tx`
          select id, slug, name, workspace_type, business_hours, pricing_catalog
            from public.tenants where slug = ${input.slug ?? ''} limit 1
        `;
    return rows as unknown as DemoSeedTenantRow[];
  });

  const tenant = tenantRows[0];
  if (!tenant) throw new DemoSeedError('Workspace not found', 404);
  if (tenant.workspace_type !== 'demo') {
    throw new DemoSeedError('Only demo workspaces can be seeded', 409);
  }
  const tenantId = tenant.id;
  const slug = tenant.slug;
  const identity = resolveDemoTraderIdentity(input);

  await resetDemoWorkspaceForReseed(userId, tenantId, identity);

  const needsHours = Object.keys(tenant.business_hours ?? {}).length === 0;
  const needsCatalog = !Array.isArray(tenant.pricing_catalog) || tenant.pricing_catalog.length === 0;
  if (needsHours || needsCatalog) {
    const updated = await updateTenantFacts(userId, tenantId, {
      ...(needsHours ? { businessHours: DEMO_BUSINESS_HOURS } : {}),
      ...(needsCatalog ? { pricingCatalog: DEMO_PRICING_CATALOG } : {}),
    });
    if (updated === 0) throw new DemoSeedError('Workspace could not be updated', 403);
  }

  const contactRows = await withUser(userId, async (tx) => {
    const found = await tx`
      select id, estimated_value_dkk::float8 as estimated_value_dkk from public.contacts
       where tenant_id = ${tenantId}::uuid
         and lower(email) = lower(${DEMO_CONTACT_EMAIL})
       limit 1
    `;
    return found;
  });
  const existingContact = contactRows[0] as
    | { id?: string; estimated_value_dkk?: number }
    | undefined;
  let leadId = String(existingContact?.id ?? '');
  let contactCreated = false;
  if (!leadId) {
    const contact = await createContact(userId, tenantId, {
      fullName: DEMO_CONTACT_NAME,
      phoneNumber: '+4520304050',
      email: DEMO_CONTACT_EMAIL,
      preferredLanguage: 'da',
      preferredChannel: 'voice_inbound',
      pipelineStage: 'closed_won',
      leadScore: 82,
      estimatedValueDkk: DEMO_OFFER_TOTAL_DKK,
      sharedMemorySummary: DEMO_CONTACT_SUMMARY,
    });
    leadId = contact.id;
    contactCreated = true;
  } else if (Number(existingContact?.estimated_value_dkk) !== DEMO_OFFER_TOTAL_DKK) {
    // The lead value must agree with what the customer was actually offered.
    await updateContact(userId, leadId, { estimatedValueDkk: DEMO_OFFER_TOTAL_DKK });
  }

  const estimateQuote = await ensureDemoQuote({
    userId,
    tenantId,
    contactId: leadId,
    quoteKind: 'reviewed_estimate',
    idempotencyKey: DEMO_ESTIMATE_IDEM_KEY,
    title: DEMO_ESTIMATE_TITLE,
    scopeSummary: DEMO_ESTIMATE_SCOPE,
    baseExVatDkk: DEMO_ESTIMATE_BASE_EX_VAT_DKK,
    vatRate: 0.25,
    totalIncVatDkk: DEMO_ESTIMATE_TOTAL_DKK,
    lineItems: DEMO_ESTIMATE_LINE_ITEMS,
    reviewedByUserId: userId,
  });
  const estimateCreated = !estimateQuote.idempotentReplay;

  const offerDraft = await ensureDemoQuote({
    userId,
    tenantId,
    contactId: leadId,
    quoteKind: 'formal_offer',
    idempotencyKey: DEMO_OFFER_IDEM_KEY,
    title: DEMO_OFFER_TITLE,
    scopeSummary: DEMO_OFFER_SCOPE,
    contractorName: tenant.name,
    cvrNumber: identity.cvrNumber,
    contractorContact: identity.contractorContact,
    paymentTerms: 'Netto 14 dage efter aflevering',
    baseExVatDkk: DEMO_OFFER_BASE_EX_VAT_DKK,
    vatRate: 0.25,
    totalIncVatDkk: DEMO_OFFER_TOTAL_DKK,
    lineItems: DEMO_OFFER_LINE_ITEMS,
  });
  const offerCreated = !offerDraft.idempotentReplay;

  let offer: SeedQuoteRow = offerDraft;
  if (offer.status === 'draft') {
    try {
      const reviewed = await updateContractorQuoteDraftRecord({
        reviewOnly: true,
        tenantId,
        quoteId: offer.id,
        reviewedByUserId: userId,
        expectedUpdatedAt: new Date(offer.updated_at).toISOString(),
      });
      offer = (await publishContractorQuoteRecord({
        tenantId,
        quoteId: offer.id,
        reviewedByUserId: userId,
        expectedUpdatedAt: new Date(reviewed.updated_at).toISOString(),
        contractorContact: identity.contractorContact,
      })) as unknown as SeedQuoteRow;
    } catch (err) {
      // A newer version may already be published; reuse it instead of failing.
      const latest = await findPublishedDemoOffer(userId, tenantId, leadId);
      if (!latest) throw err;
      offer = latest;
    }
  } else if (offer.status !== 'published' && offer.status !== 'accepted') {
    const latest = await findPublishedDemoOffer(userId, tenantId, leadId);
    if (!latest) throw new DemoSeedError('Formal offer could not be published', 409);
    offer = latest;
  }

  // The trusted-record helpers fall back to the tenant owner's contact details
  // when no trader identity is supplied. Overwrite with exactly what was given
  // (empty when absent) so the offer never presents invented identity data.
  // Runs through the demo-locked boundary: it re-checks demo + agency under a
  // row lock instead of touching the owner pool directly.
  await withDemoWorkspaceLock({
    userId,
    tenantId,
    refuse: () => new DemoSeedError('Only demo workspaces can be seeded', 409),
    work: (tx) => tx`
      update public.contractor_quotes
         set cvr_number = ${identity.cvrNumber},
             contractor_contact = ${identity.contractorContact},
             updated_at = now()
       where tenant_id = ${tenantId}::uuid
         and id in (${estimateQuote.id}::uuid, ${offer.id}::uuid)
         and (
           cvr_number is distinct from ${identity.cvrNumber}
           or contractor_contact is distinct from ${identity.contractorContact}
         )
    `,
  });

  const jobRows = await withUser(userId, async (tx) => {
    const found = await tx`
      select id from public.service_jobs
       where tenant_id = ${tenantId}::uuid
         and contact_id = ${leadId}::uuid
         and status = 'completed'
         and completed_at is not null
       order by completed_at desc
       limit 1
    `;
    return found;
  });
  let jobId = String((jobRows[0] as { id?: string } | undefined)?.id ?? '');
  let serviceJobCreated = false;
  if (!jobId) {
    const inserted = await withUser(userId, async (tx) => {
      const rows = await tx`
        insert into public.service_jobs (
          tenant_id, contact_id, quote_id, title, status, completed_at, completed_by
        ) values (
          ${tenantId}::uuid, ${leadId}::uuid, ${offer.id}::uuid, ${DEMO_JOB_TITLE},
          'completed', now() - interval '3 days', ${userId}::uuid
        )
        returning id
      `;
      return rows;
    });
    jobId = String((inserted[0] as { id?: string } | undefined)?.id ?? '');
    if (!jobId) throw new DemoSeedError('Service job could not be created', 500);
    serviceJobCreated = true;
  }

  const offerPath = `/offer/${signFormalOfferToken(
    {
      tenantId,
      contactId: leadId,
      quoteId: offer.id,
      versionNumber: Number(offer.version_number),
    },
    computeFormalOfferTokenTtlSeconds(offer.expires_at),
  )}`;
  const reviewPath = `/review/${signReviewToken(tenantId, leadId, 30 * 24 * 3600, { jobId })}`;

  return {
    tenantId,
    slug,
    leadId,
    jobId,
    estimateQuoteId: estimateQuote.id,
    offerQuoteId: offer.id,
    offerPath,
    reviewPath,
    demoUrl: appUrl(`/api/demo/${encodeURIComponent(slug)}?next=/portal`),
    showcaseUrl: appUrl(`/showcase/${encodeURIComponent(slug)}`),
    seeded: {
      businessHours: needsHours,
      pricingCatalog: needsCatalog,
      contact: contactCreated,
      estimate: estimateCreated,
      offer: offerCreated,
      serviceJob: serviceJobCreated,
    },
    idempotent: !(
      needsHours ||
      needsCatalog ||
      contactCreated ||
      estimateCreated ||
      offerCreated ||
      serviceJobCreated
    ),
  };
}


