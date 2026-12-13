import 'server-only';

import { adminSql } from '@/lib/db/client';

/**
 * Redact message bodies past the 90-day retention window.
 *
 * `purge_expired_privacy_records` anonymizes `call_logs` but leaves the verbatim
 * conversation text in `messages`, so a "purged" call could still be read in
 * full from the chat history. This runs in the same retention request and,
 * like the SQL purge, skips contacts under legal hold.
 */
export async function purgeExpiredMessageContent(asOfIso?: string): Promise<number> {
  const rows = asOfIso
    ? await adminSql`
        update public.messages m
           set content = '[PURGED]',
               media_url = null,
               metadata = '{}'::jsonb
         where m.created_at + interval '90 days' <= ${asOfIso}::timestamptz
           and (m.content <> '[PURGED]' or m.media_url is not null)
           and not exists (
             select 1 from public.contact_media cm
              where cm.contact_id = m.contact_id and cm.legal_hold = true
           )
        returning m.id
      `
    : await adminSql`
        update public.messages m
           set content = '[PURGED]',
               media_url = null,
               metadata = '{}'::jsonb
         where m.created_at + interval '90 days' <= now()
           and (m.content <> '[PURGED]' or m.media_url is not null)
           and not exists (
             select 1 from public.contact_media cm
              where cm.contact_id = m.contact_id and cm.legal_hold = true
           )
        returning m.id
      `;
  return rows.length;
}
