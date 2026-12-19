import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (relative: string) => fs.readFileSync(path.join(root, relative), 'utf8');

const databaseUrl = process.env.DATABASE_URL?.trim();
const localDatabase = (() => {
  if (!databaseUrl) return false;
  try {
    const host = new URL(databaseUrl).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '::1';
  } catch {
    return false;
  }
})();
const skipDb = localDatabase
  ? false
  : 'Set a LOCAL DATABASE_URL (localhost) to run the demo-seed integration test';

test('demo seed route is agency-gated and reuses the trusted offer/review helpers', () => {
  const route = read('src/app/api/agency/demo-seed/route.ts');
  assert.match(route, /apiRequireAgency\(\)/);
  assert.match(route, /seedDemoWorkspace\(session\.userId/);
  // The route never talks to the database directly.
  assert.doesNotMatch(route, /adminSql|withUser\(/);

  assert.match(route, /cvr:/);
  assert.match(route, /address:/);
  assert.match(route, /phone:/);
  assert.match(route, /email:/);

  const mutations = read('src/lib/db/mutations.ts');
  assert.match(mutations, /workspace_type !== 'demo'/);
  assert.match(mutations, /to_regclass\('public\.review_invitations'\)/);
  for (const table of [
    'contacts',
    'messages',
    'contractor_quotes',
    'service_jobs',
    'conversation_escalations',
    'client_chat_messages',
    'agency_client_messages',
  ]) {
    assert.match(mutations, new RegExp(`delete from public\\.${table} where tenant_id`));
  }
  assert.match(mutations, /demo-seed:estimate:v1/);
  assert.match(mutations, /demo-seed:offer:v1/);
  assert.match(mutations, /createContractorQuoteRecord/);
  assert.match(mutations, /publishContractorQuoteRecord/);
  assert.match(mutations, /signFormalOfferToken/);
  assert.match(mutations, /signReviewToken/);
  assert.match(mutations, /\/api\/demo\/\$\{encodeURIComponent\(slug\)\}\?next=\/portal/);
  assert.match(mutations, /\/showcase\/\$\{encodeURIComponent\(slug\)\}/);
});

test('demo seed fills a fresh demo workspace once and refuses a real client workspace', { skip: skipDb }, async () => {
  const { adminSql } = await import('../src/lib/db/client');
  const { seedDemoWorkspace } = await import('../src/lib/db/mutations');
  const { verifyReviewToken } = await import('../src/lib/review/tokens');
  const { verifyFormalOfferToken } = await import('../src/lib/quotes/offer-tokens');

  const run = crypto.randomBytes(5).toString('hex');
  const userId = crypto.randomUUID();
  const demoTenantId = crypto.randomUUID();
  const clientTenantId = crypto.randomUUID();
  const demoslug = `demo-seed-${run}`;
  const clientSlug = `client-seed-${run}`;

  try {
    await adminSql`
      insert into public.users (id, email, password_hash, full_name, is_active)
      values (${userId}::uuid, ${`agency-${run}@example.test`}, 'not-a-login-hash', 'Agency Seeder', true)
    `;
    await adminSql`insert into public.agency_members (user_id, role) values (${userId}::uuid, 'admin')`;
    await adminSql`
      insert into public.tenants (id, name, slug, owner_name, owner_phone, owner_email, workspace_type, status, business_hours, pricing_catalog)
      values
        (${demoTenantId}::uuid, ${`Demo Mester ${run}`}, ${demoslug}, 'Morten Demo', '+4520111222', ${`demo-${run}@example.test`}, 'demo', 'active', '{}'::jsonb, '[]'::jsonb),
        (${clientTenantId}::uuid, ${`Client Mester ${run}`}, ${clientSlug}, 'Rigtig Kunde', '+4520333444', ${`client-${run}@example.test`}, 'client', 'active', '{}'::jsonb, '[]'::jsonb)
    `;

    const first = await seedDemoWorkspace(userId, { tenantId: demoTenantId });

    assert.equal(first.tenantId, demoTenantId);
    assert.equal(first.slug, demoslug);
    assert.match(first.leadId, /^[0-9a-f-]{36}$/i);
    assert.match(first.jobId, /^[0-9a-f-]{36}$/i);
    assert.match(first.offerPath, /^\/offer\/[^/]+$/);
    assert.match(first.reviewPath, /^\/review\/[^/]+$/);
    assert.match(first.demoUrl, new RegExp(`/api/demo/${demoslug}\\?next=/portal$`));
    assert.match(first.showcaseUrl, new RegExp(`/showcase/${demoslug}$`));
    assert.equal(first.idempotent, false);
    assert.deepEqual(first.seeded, {
      businessHours: true,
      pricingCatalog: true,
      contact: true,
      estimate: true,
      offer: true,
      serviceJob: true,
    });

    const reviewPayload = verifyReviewToken(first.reviewPath.slice('/review/'.length));
    assert.ok(reviewPayload, 'review path must carry a valid signed token');
    assert.equal(reviewPayload.tenantId, demoTenantId);
    assert.equal(reviewPayload.contactId, first.leadId);
    assert.equal(reviewPayload.jobId, first.jobId);

    const offerPayload = verifyFormalOfferToken(first.offerPath.slice('/offer/'.length));
    assert.ok(offerPayload, 'offer path must carry a valid signed token');
    assert.equal(offerPayload.tenantId, demoTenantId);
    assert.equal(offerPayload.contactId, first.leadId);
    assert.equal(offerPayload.quoteId, first.offerQuoteId);

    const [facts] = await adminSql`
      select business_hours, pricing_catalog from public.tenants where id = ${demoTenantId}::uuid
    `;
    assert.equal(Object.keys((facts?.business_hours ?? {}) as object).length, 7);
    assert.ok(Array.isArray(facts?.pricing_catalog) && facts.pricing_catalog.length >= 3);

    const counts = async () => {
      const [row] = await adminSql`
        select
          (select count(*)::int from public.contacts
            where tenant_id = ${demoTenantId}::uuid and email = 'mette.jensen@example.dk') as contacts,
          (select count(*)::int from public.contractor_quotes
            where tenant_id = ${demoTenantId}::uuid) as quotes,
          (select count(*)::int from public.service_jobs
            where tenant_id = ${demoTenantId}::uuid and status = 'completed') as jobs
      `;
      return { contacts: Number(row?.contacts), quotes: Number(row?.quotes), jobs: Number(row?.jobs) };
    };
    const firstCounts = await counts();
    assert.deepEqual(firstCounts, { contacts: 1, quotes: 2, jobs: 1 });

    const [offerRow] = await adminSql`
      select status, vat_rate::float8 as vat_rate, total_inc_vat_dkk::float8 as total, line_items_json
        from public.contractor_quotes where id = ${first.offerQuoteId}::uuid
    `;
    assert.equal(offerRow?.status, 'published');
    assert.equal(Number(offerRow?.vat_rate), 0.25);
    assert.equal(Number(offerRow?.total), 10000);
    const offerLines = (offerRow?.line_items_json ?? []) as Array<{ lineTotalIncVatDkk?: number }>;
    const lineSum = offerLines.reduce((sum, line) => sum + Number(line.lineTotalIncVatDkk ?? 0), 0);
    assert.equal(Math.round(lineSum * 100) / 100, 10000);

    const [estimateRow] = await adminSql`
      select vat_rate::float8 as vat_rate, total_inc_vat_dkk::float8 as total
        from public.contractor_quotes where id = ${first.estimateQuoteId}::uuid
    `;
    assert.equal(Number(estimateRow?.vat_rate), 0.25);
    assert.equal(Number(estimateRow?.total), 15000);
    assert.ok(Number(estimateRow?.total) >= Number(offerRow?.total));

    const [leadValueRow] = await adminSql`
      select estimated_value_dkk::float8 as value from public.contacts where id = ${first.leadId}::uuid
    `;
    assert.equal(Number(leadValueRow?.value), Number(offerRow?.total));

    const [anonymousIdentity] = await adminSql`
      select cvr_number, contractor_contact from public.contractor_quotes where id = ${first.offerQuoteId}::uuid
    `;
    assert.equal(anonymousIdentity?.cvr_number, '');
    assert.equal(anonymousIdentity?.contractor_contact, '');

    const second = await seedDemoWorkspace(userId, { tenantId: demoTenantId });
    assert.equal(second.leadId, first.leadId);
    assert.equal(second.jobId, first.jobId);
    assert.equal(second.offerQuoteId, first.offerQuoteId);
    assert.equal(second.estimateQuoteId, first.estimateQuoteId);
    assert.equal(second.idempotent, true);
    assert.deepEqual(second.seeded, {
      businessHours: false,
      pricingCatalog: false,
      contact: false,
      estimate: false,
      offer: false,
      serviceJob: false,
    });
    assert.deepEqual(await counts(), firstCounts);

    // Reused demo workspace: stale rows from earlier demo activity must be
    // cleared before the next seed, while a real client workspace stays untouched.
    await adminSql`
      insert into public.contacts (tenant_id, full_name, email)
      values (${demoTenantId}::uuid, 'Stale Lead', 'stale@example.test')
    `;
    await adminSql`
      insert into public.messages (tenant_id, contact_id, channel, direction, sender, content)
      values (${demoTenantId}::uuid, ${first.leadId}::uuid, 'web_chat'::channel_type, 'inbound', 'customer', 'HOSTILE TEST TEXT')
    `;
    await adminSql`
      insert into public.conversation_escalations (tenant_id, contact_id, channel, reason, urgency, briefing)
      values (${demoTenantId}::uuid, ${first.leadId}::uuid, 'web_chat', 'human_requested', 5, 'HOSTILE ESCALATION')
    `;
    await adminSql`
      insert into public.client_chat_messages (tenant_id, contact_id, sender_role, body)
      values (${demoTenantId}::uuid, ${first.leadId}::uuid, 'client', 'HOSTILE CLIENT CHAT')
    `;
    await adminSql`
      insert into public.agency_client_messages (tenant_id, contact_id, sender_role, body)
      values (${demoTenantId}::uuid, ${first.leadId}::uuid, 'client', 'HOSTILE AGENCY CHAT')
    `;
    const [reviewTable] = await adminSql`select to_regclass('public.review_invitations') as name`;
    if (reviewTable?.name) {
      await adminSql`
        insert into public.review_invitations (tenant_id, contact_id, job_id, due_at)
        values (${demoTenantId}::uuid, ${first.leadId}::uuid, ${first.jobId}::uuid, now())
      `;
    }
    await adminSql`
      insert into public.contractor_quotes (
        tenant_id, contact_id, version_number, quote_kind, title, scope_summary,
        contractor_name, base_ex_vat_dkk, total_inc_vat_dkk
      ) values (
        ${demoTenantId}::uuid, ${first.leadId}::uuid, 99, 'reviewed_estimate', 'HOSTILE QUOTE',
        'stale', 'Stale Mester', 100, 125
      )
    `;
    await adminSql`
      insert into public.service_jobs (tenant_id, contact_id, title, status)
      values (${demoTenantId}::uuid, ${first.leadId}::uuid, 'HOSTILE JOB', 'scheduled')
    `;

    const identityInput = {
      tenantId: demoTenantId,
      cvr: '12345678',
      address: 'Testvej 1, 2100 København Ø',
      phone: '+4512345678',
      email: 'trader@example.test',
    };
    const third = await seedDemoWorkspace(userId, identityInput);
    assert.equal(third.idempotent, false);
    assert.deepEqual(await counts(), firstCounts);

    const [thirdOffer] = await adminSql`
      select cvr_number, contractor_contact, total_inc_vat_dkk::float8 as total
        from public.contractor_quotes where id = ${third.offerQuoteId}::uuid
    `;
    assert.equal(thirdOffer?.cvr_number, identityInput.cvr);
    assert.equal(
      thirdOffer?.contractor_contact,
      `${identityInput.email} · ${identityInput.phone} · ${identityInput.address}`,
    );
    const [thirdLead] = await adminSql`
      select estimated_value_dkk::float8 as value from public.contacts where id = ${third.leadId}::uuid
    `;
    assert.equal(Number(thirdLead?.value), Number(thirdOffer?.total));

    const [residue] = await adminSql`
      select
        (select count(*)::int from public.contacts where tenant_id = ${demoTenantId}::uuid) as contacts,
        (select count(*)::int from public.messages where tenant_id = ${demoTenantId}::uuid) as messages,
        (select count(*)::int from public.conversation_escalations where tenant_id = ${demoTenantId}::uuid) as escalations,
        (select count(*)::int from public.client_chat_messages where tenant_id = ${demoTenantId}::uuid) as client_chat,
        (select count(*)::int from public.agency_client_messages where tenant_id = ${demoTenantId}::uuid) as agency_chat
    `;
    assert.deepEqual(
      {
        contacts: Number(residue?.contacts),
        messages: Number(residue?.messages),
        escalations: Number(residue?.escalations),
        clientChat: Number(residue?.client_chat),
        agencyChat: Number(residue?.agency_chat),
      },
      { contacts: 1, messages: 0, escalations: 0, clientChat: 0, agencyChat: 0 },
    );
    if (reviewTable?.name) {
      const [reviews] = await adminSql`
        select count(*)::int as n from public.review_invitations where tenant_id = ${demoTenantId}::uuid
      `;
      assert.equal(Number(reviews?.n), 0);
    }

    const fourth = await seedDemoWorkspace(userId, identityInput);
    assert.equal(fourth.leadId, third.leadId);
    assert.equal(fourth.jobId, third.jobId);
    assert.equal(fourth.offerQuoteId, third.offerQuoteId);
    assert.equal(fourth.estimateQuoteId, third.estimateQuoteId);
    assert.equal(fourth.idempotent, true);
    assert.deepEqual(await counts(), firstCounts);

    await assert.rejects(
      () => seedDemoWorkspace(userId, { tenantId: clientTenantId }),
      (err: unknown) => err instanceof Error && /Only demo workspaces can be seeded/.test(err.message),
    );
    const [clientRow] = await adminSql`
      select
        (select count(*)::int from public.contacts where tenant_id = ${clientTenantId}::uuid) as contacts,
        (select count(*)::int from public.contractor_quotes where tenant_id = ${clientTenantId}::uuid) as quotes,
        (select count(*)::int from public.service_jobs where tenant_id = ${clientTenantId}::uuid) as jobs
    `;
    assert.deepEqual(
      { contacts: Number(clientRow?.contacts), quotes: Number(clientRow?.quotes), jobs: Number(clientRow?.jobs) },
      { contacts: 0, quotes: 0, jobs: 0 },
    );
  } finally {
    // The chat audit trail is append-only by trigger, so a failed assertion
    // before the seed reset must not leave rows that block the tenant delete.
    await adminSql
      .begin(async (tx) => {
        const [chatTable] = await tx`select to_regclass('public.agency_client_messages') as name`;
        if (!chatTable?.name) return;
        const [chatTrigger] = await tx`
          select 1 from pg_trigger
           where tgrelid = to_regclass('public.agency_client_messages')
             and tgname = 'agency_client_messages_immutable'
             and not tgisinternal
        `;
        if (chatTrigger) {
          await tx`alter table public.agency_client_messages disable trigger agency_client_messages_immutable`;
        }
        await tx`delete from public.agency_client_messages where tenant_id in (${demoTenantId}::uuid, ${clientTenantId}::uuid)`;
        if (chatTrigger) {
          await tx`alter table public.agency_client_messages enable trigger agency_client_messages_immutable`;
        }
      })
      .catch(() => undefined);
    await adminSql`delete from public.tenants where id in (${demoTenantId}::uuid, ${clientTenantId}::uuid)`.catch(() => undefined);
    await adminSql`delete from public.agency_members where user_id = ${userId}::uuid`.catch(() => undefined);
    await adminSql`delete from public.users where id = ${userId}::uuid`.catch(() => undefined);
  }
});
