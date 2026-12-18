// Offline smoke check. Always run in a freshly migrated disposable database.
// No external requests, production credentials or real leads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

test('client widget routes to the right knowledge, CRM and project even with a shared visitor ID', async () => {
  const urls = [process.env.DATABASE_URL, process.env.DATABASE_ADMIN_URL].map(raw => new URL(raw!));
  assert.ok(urls.every(url => ['localhost','127.0.0.1'].includes(url.hostname) &&
    /^\/scalix_qa_[a-f0-9]{16}$/.test(url.pathname) && url.pathname === urls[0].pathname));
  process.env.OPENROUTER_PINNED = '1';
  process.env.OPENROUTER_API_KEY = 'offline-only';
  delete process.env.N8N_ESCALATION_WEBHOOK_URL;
  const { POST } = await import('../src/app/api/widget/[slug]/route');
  const { adminSql, sql } = await import('../src/lib/db/client');
  const original = globalThis.fetch;
  const prompts: string[] = [];
  let outage = false;
  globalThis.fetch = async (url, init) => {
    if (!String(url).endsWith('/chat/completions')) throw new Error('Offline test');
    prompts.push(String(init?.body));
    if (outage) return new Response(null, { status: 503 });
    const content = JSON.stringify({reply:'Vi kan hjælpe med badeværelset. Hvilket postnummer er det?',
      intent:'qualification', stage:null, lead_score:null, memory_update:null,
      estimate:null, inspection_request:null, escalation:null});
    return Response.json({choices:[{message:{content}}]});
  };
  try {
    for (const slug of ['widget-qa-a','widget-qa-b']) {
      const [tenant] = await adminSql`insert into tenants(name,slug,owner_name,owner_phone,owner_email,workspace_type)
        values ('Test',${slug},'Office','','office@example.invalid','client') returning id`;
      await adminSql`insert into knowledge_items(tenant_id,category,title,content) values
        (${tenant.id},'service','Badeværelse',${'visible-'+slug}),
        (${tenant.id},'owner_memory','Badeværelse','never-include-this'),
        (${tenant.id},'pending_ai_confirmation','Badeværelse','unconfirmed-change')`;
    }
    for (const slug of ['widget-qa-a','widget-qa-b']) {
      const request = new NextRequest('http://localhost/api/widget/'+slug,{method:'POST',
        body:JSON.stringify({visitorId:'same-visitor',message:'Nyt badeværelse på 9 m²',language:'da'})});
      const response = await POST(request,{params: Promise.resolve({slug})});
      assert.equal(response.status,200);
      const body = await response.json();
      assert.equal(body.fallbackUsed,false);
      assert.ok(body.projectId);
      const prompt = prompts.at(-1)!;
      assert.ok(prompt.includes('visible-'+slug));
      assert.ok(!prompt.includes('visible-'+(slug.endsWith('a')?'widget-qa-b':'widget-qa-a')));
      assert.doesNotMatch(prompt,/never-include-this|unconfirmed-change/);
      const [counts] = await adminSql`select count(distinct c.id)::int contacts, count(distinct m.id)::int messages,
        max(p.current_scope_json->>'squareMeters') area from tenants t join contacts c on c.tenant_id=t.id
        join messages m on m.contact_id=c.id join customer_projects p on p.contact_id=c.id
        where t.slug=${slug} and p.id=${body.projectId}`;
      assert.equal(counts.contacts,1);
      assert.equal(counts.messages,2);
      assert.equal(counts.area,'9');
    }
    const followUp = async () => {
      const request = new NextRequest('http://localhost/api/widget/widget-qa-a', {method:'POST',
        body:JSON.stringify({visitorId:'same-visitor',message:'Har I tid i næste uge?',language:'da'})});
      const result = await POST(request,{params: Promise.resolve({slug:'widget-qa-a'})});
      return result.json();
    };
    await adminSql`update tenants set ai_auto_reply_default=false where slug='widget-qa-a'`;
    const paused = await followUp();
    assert.ok(paused.handedOver);
    assert.equal(prompts.length,2);
    await adminSql`update tenants set ai_auto_reply_default=true where slug='widget-qa-a'`;
    outage = true;
    const failed = await followUp();
    assert.equal(failed.fallbackUsed,true);
    assert.equal(failed.escalation?.delivered,false);
    const [alerts] = await adminSql`select count(*)::int n from conversation_escalations e
      join tenants t on e.tenant_id=t.id where t.slug='widget-qa-a' and e.reason='ai_unanswered_question'`;
    assert.equal(alerts.n,1);
  } finally {
    globalThis.fetch = original;
    await Promise.all([sql.end(),adminSql.end()]);
  }
});
