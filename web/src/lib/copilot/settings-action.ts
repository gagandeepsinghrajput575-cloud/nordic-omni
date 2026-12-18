import { withUser, jsonb } from '../db/client';
import { receptionistKnowledgeTitles } from '../receptionist-onboarding';
import { settingCommand, settingsPreview, settingRevision } from './settings-change';
import type { TenantActionOutcome } from './tenant-actions';

export async function settingsAction(input: {
  userId: string; tenantId: string; message: string; isDanish: boolean;
  threadId?: string | null; contactId: string | null; messageId?: string;
}): Promise<TenantActionOutcome | null> {
  const { userId, tenantId, messageId, contactId } = input;
  const thread = input.threadId === 'legacy' ? null : input.threadId ?? null;
  const text = input.message.trim();
  const command = settingCommand(text);
  const confirming = /^(?:confirm|bekræft)[.!]?$/i.test(text);
  if (!command && !/^(?:confirm|bekræft|yes|ja|ok|okay|cancel|annuller|nej|no|go ahead|do it|gør det)[.!]?$/i.test(text)) return null;
  const t = (da: string, en: string) => input.isDanish ? da : en;
  const say = (replyBody: string, intent: TenantActionOutcome['intent'] = 'routine_confirm_request'): TenantActionOutcome =>
    ({ handled: true, replyBody, intent, attachments: [] });
  const stale = say(t('Ændringen er ikke bekræftet. Send anmodningen igen.', 'Change unconfirmed. Please send the request again.'));
  if (!messageId) return command ? stale : null;
  return withUser(userId, async tx => {
    const rows = await tx`
      select id, sender_role, sender_ref, body, metadata, created_at > now() - interval '10 minutes' as fresh
      from public.agency_client_messages where tenant_id = ${tenantId}::uuid
        and contact_id is not distinct from ${contactId}::uuid
        and metadata->>'threadId' is not distinct from ${thread}::text
      order by created_at desc, id desc limit 3`;
    const [now, prior, original] = rows;
    if (!command && !(prior?.sender_role === 'ai_copilot' && prior.metadata?.intent === 'settings_preview')) return null;
    if (now?.id !== messageId || now.sender_ref !== userId || now.sender_role !== 'client') return stale;
    if (!command && (!confirming || !prior.fresh || !original?.fresh || original.sender_role !== 'client' || original.sender_ref !== userId)) return stale;
    const request = command ?? settingCommand(original.body);
    if (!request) return stale;
    const [row] = await tx`select business_hours, pricing_catalog from public.tenants where id = ${tenantId}::uuid for update`;
    if (!row) return stale;
    const rules = await tx`select id, title, content from public.knowledge_items where tenant_id = ${tenantId}::uuid
      and is_active and title in (${receptionistKnowledgeTitles[0]},${receptionistKnowledgeTitles[1]}) order by id for update`;
    const snapshot = { business_hours: row.business_hours ?? {}, pricing_catalog: row.pricing_catalog ?? [],
      rules: rules.map(r => JSON.stringify([r.id,r.title,r.content])) };
    const rev = settingRevision(userId, command ? messageId : original.id, snapshot);
    const change = settingsPreview(request, snapshot, input.isDanish);
    if ('error' in change) return say(change.error);
    const beforeRule = change.kind === 'rule' ? rules.find(r => r.title === receptionistKnowledgeTitles[change.index])?.content : null;
    if (command) return { ...say(t('Foreslået ændring: ', 'Proposed change: ') + (beforeRule ? beforeRule + ' → ' : '') + change.label +
      t('\nSvar “Bekræft” inden 10 minutter for at gemme nu.', '\nReply “Confirm” within 10 minutes to save now.'), 'settings_preview'), revision: rev };
    if (prior.metadata.revision !== rev) return stale;
    if (change.kind === 'rule') {
      const title = receptionistKnowledgeTitles[change.index];
      await tx`update public.knowledge_items set is_active=false, updated_at=now()
        where tenant_id=${tenantId}::uuid and title=${title} and is_active`;
      const [saved] = await tx`insert into public.knowledge_items (tenant_id,title,content,category,priority)
        values (${tenantId}::uuid,${title},${change.value},'onboarding_profile',10) returning content, is_active`;
      if (!saved?.is_active || saved.content !== change.value) throw Error('Unverified receptionist rule');
    } else {
      const changed = change.kind === 'hours'
        ? await tx`update public.tenants set business_hours=${jsonb(change.hours)}::jsonb, updated_at=now()
            where id=${tenantId}::uuid returning business_hours = ${jsonb(change.hours)}::jsonb as verified`
        : await tx`update public.tenants set pricing_catalog=${jsonb(change.catalog)}::jsonb, updated_at=now()
            where id=${tenantId}::uuid returning pricing_catalog = ${jsonb(change.catalog)}::jsonb as verified`;
      if (!changed[0]?.verified) throw Error('Unverified settings change');
    }
    return say(t('Gemt: ', 'Saved: ') + change.label, 'routine_confirmed');
  }).catch(() => stale);
}
