import type postgres from 'postgres';
import { adminSql, jsonb } from '@/lib/db/client';

export async function listTesterLeads(sessionId: string) {
  return adminSql`
    select id, number, setup, memory, text_history, voice_summary
      from public.receptionist_tester_leads
     where session_id = ${sessionId}::uuid
     order by number desc
  `;
}

export async function startTesterLead(sessionId: string, setup?: postgres.JSONValue) {
  return adminSql.begin(async (tx) => {
    const [session] = await tx`
      select id from public.prospect_sessions
       where id = ${sessionId}::uuid and expires_at > now()
       for update
    `;
    if (!session) return null;
    const [latest] = await tx`
      select id, number, setup, setup = ${jsonb(setup ?? null)}::jsonb as same_setup
        from public.receptionist_tester_leads
       where session_id = ${sessionId}::uuid order by number desc limit 1
    `;
    if (setup !== undefined && latest) {
      if (latest.same_setup) return latest;
      if (latest.setup == null) {
        await tx`
          update public.receptionist_tester_leads set setup = ${jsonb(setup)}::jsonb
           where id = ${latest.id}::uuid
        `;
        return latest;
      }
    }
    const number = Number(latest?.number ?? 0) + 1;
    if (number > 20) return null;
    const [created] = await tx`
      insert into public.receptionist_tester_leads (session_id, number, setup)
      values (${sessionId}::uuid, ${number}, ${setup === undefined ? null : jsonb(setup)}::jsonb)
      returning id, number
    `;
    return created;
  });
}
