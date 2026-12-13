import 'server-only';

import { adminSql } from '@/lib/db/client';
import type { BookingRecord } from '@/contracts/schemas';

/**
 * Read-side for the token-authenticated `webcal://` feed.
 *
 * A calendar client has no session cookie, so the ICS route authenticates the
 * signed feed token (see `signCalendarFeedToken`) and then reads exactly the
 * tenant the token names. This mirrors the other public capability paths
 * (`getPublicBookingInvite`): the owner pool is used only after the signed
 * capability has proved the tenant, and the query is hard-scoped to that tenant.
 */
export async function listFeedBookings(tenantId: string): Promise<BookingRecord[]> {
  const rows = await adminSql`
    select id, tenant_id, contact_id, call_log_id, provider, start_iso, end_iso,
           label, topic, attendee_name, attendee_email, attendee_phone,
           ics_uid, created_at
      from public.calendar_bookings
     where tenant_id = ${tenantId}::uuid
       and status = 'confirmed'
     order by start_iso asc
     limit 200
  `;
  return (rows as unknown as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    tenantId: String(row.tenant_id),
    contactId: (row.contact_id as string | null) ?? null,
    callLogId: (row.call_log_id as string | null) ?? null,
    provider: String(row.provider) as BookingRecord['provider'],
    startIso: new Date(String(row.start_iso)).toISOString(),
    endIso: new Date(String(row.end_iso)).toISOString(),
    label: String(row.label),
    topic: String(row.topic),
    attendeeName: String(row.attendee_name),
    attendeeEmail: (row.attendee_email as string | null) ?? null,
    attendeePhone: (row.attendee_phone as string | null) ?? null,
    icsUid: String(row.ics_uid),
    createdAtIso: new Date(String(row.created_at)).toISOString(),
  }));
}
