import { adminSql } from '@/lib/db/client';
import type { ContactRow, OpenEscalation } from '@/lib/db/queries';

/**
 * Read-only portfolio for a demo workspace on the public showcase.
 *
 * Reached through a trusted slug, so the rows are read with the same pre-auth
 * connection as getShowcaseBySlug() and explicitly scoped to the workspace id.
 * It lives here (not in the page) so the owner pool has one reviewed boundary.
 */
export async function loadShowcasePortfolio(workspaceId: string): Promise<{
  contacts: ContactRow[];
  escalations: OpenEscalation[];
  calls: number;
  messages: number;
}> {
  // This reader runs on the owner connection: refuse anything that is not a
  // demo workspace here, not only in the caller.
  const [tenant] = await adminSql`
    select workspace_type from public.tenants where id = ${workspaceId}::uuid limit 1
  `;
  if (tenant?.workspace_type !== 'demo') {
    return { contacts: [], escalations: [], calls: 0, messages: 0 };
  }
  const [contactRows, escalationRows, countRows] = await Promise.all([
    adminSql`
      select id, full_name, phone_number, email, pipeline_stage::text as pipeline_stage,
             lead_score, estimated_value_dkk::float as estimated_value_dkk,
             ai_auto_reply_enabled, shared_memory_summary,
             preferred_language, sentiment_score::float as sentiment_score,
             created_at, updated_at
      from contacts
      where tenant_id = ${workspaceId}::uuid
      order by updated_at desc
      limit 50
    `,
    adminSql`
      select e.id, e.contact_id, c.full_name as contact_name,
             e.channel, e.reason, e.urgency, e.briefing, e.n8n_status, e.created_at
      from conversation_escalations e
      left join contacts c on c.id = e.contact_id
      where e.tenant_id = ${workspaceId}::uuid and e.status <> 'resolved'
      order by e.urgency desc, e.created_at desc
      limit 5
    `,
    adminSql`
      select
        (select count(*)::int from call_logs where tenant_id = ${workspaceId}::uuid) as calls,
        (select count(*)::int from messages where tenant_id = ${workspaceId}::uuid) as messages
    `,
  ]);
  return {
    contacts: contactRows as unknown as ContactRow[],
    escalations: escalationRows as unknown as OpenEscalation[],
    calls: Number(countRows[0]?.calls ?? 0),
    messages: Number(countRows[0]?.messages ?? 0),
  };
}
