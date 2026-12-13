import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { cancelPendingFollowups } from '@/lib/followup/sequences';
import { apiSession } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import {
  BookingConfirmationSchema,
  type BookingConfirmationResponse,
  type BookingRecord,
} from '@/contracts/schemas';
import {
  DEFAULT_BOOKING_WINDOW,
  danishSlotLabel,
  validateRequestedSlot,
  zonedParts,
  type TimeInterval,
} from '@/lib/calendar/time';
import {
  buildCalendarLinks,
  danishBookingSms,
  type BookingEventDetails,
} from '@/lib/calendar/formatters';
import { SLOT_HOLDS, holdMatchesRequestedInterval } from '@/lib/calendar/holds';
import { cacheInvite, signBookingToken, signCalendarFeedToken } from '@/lib/calendar/invites';
import {
  confirmAndInsertBookingAtomic,
  findSlotHold,
  listBusyIntervals,
} from '@/lib/db/calendar';
import { getTenantFacts } from '@/lib/db/queries';
import { SMS_STORE, calculateSmsSegments, computeSmsMetrics } from '@/lib/sms';

export const dynamic = 'force-dynamic';

const SITE_ORIGIN = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

/**
 * POST /api/calendar/book
 *
 * Confirms a held slot and returns every invitation surface at once: Google
 * Calendar, Outlook 365, an Apple/iCloud .ics data URI, a webcal:// feed and a
 * Cal.com link. The Danish confirmation SMS is queued unless the caller asked
 * for email-only.
 *
 * A booking never trusts a client-supplied time: the window is re-validated and
 * the hold (when present) is claimed atomically before anything is written.
 */
export async function POST(request: Request): Promise<Response> {
  const session = await apiSession();
  if (!session) return jsonError('Unauthorized', 401);

  const parsed = BookingConfirmationSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid booking request', 400);
  }
  const payload = parsed.data;

  const tenantId = session.isAgency
    ? payload.tenantId
    : session.tenantIds[0];
  if (!tenantId) return jsonError('No workspace in session', 403);
  if (!session.isAgency && payload.tenantId !== tenantId) {
    return jsonError('Forbidden: workspace mismatch', 403);
  }

  const start = new Date(payload.startIso);
  const end = new Date(payload.endIso);
  const now = new Date();

  let busy: TimeInterval[] = [];
  try {
    const rows = await listBusyIntervals(session.userId, tenantId);
    busy = rows.map((row) => ({
      startUtc: new Date(row.start_iso),
      endUtc: new Date(row.end_iso),
    }));
  } catch {
    return jsonError('Calendar availability is temporarily unavailable', 503);
  }

  // Read-only hold verification before hitting PostgreSQL; do not mutate
  // SLOT_HOLDS until the DB commits. A hold is only valid for the exact interval
  // it was taken for: otherwise a caller could hold 08:00–08:30 and book
  // 08:00–09:00 while the overlap check thinks the hold covers the request.
  const hold = payload.holdId ? SLOT_HOLDS.find(payload.holdId) : undefined;
  if (payload.holdId) {
    const persistedHold = await findSlotHold(session.userId, tenantId, payload.holdId).catch(
      () => null,
    );
    if (!persistedHold) {
      return NextResponse.json(
        { error: 'Holdet er udløbet eller findes ikke. Vælg et nyt tidspunkt.', reason: 'hold_expired' },
        { status: 409 },
      );
    }
    const startIso = start.toISOString();
    const endIso = end.toISOString();
    if (
      !holdMatchesRequestedInterval(persistedHold, startIso, endIso) ||
      (hold && !holdMatchesRequestedInterval(hold, startIso, endIso))
    ) {
      return NextResponse.json(
        { error: 'Holdet passer ikke til det valgte tidspunkt. Vælg tiden igen.', reason: 'hold_mismatch' },
        { status: 409 },
      );
    }
  }

  // Only discount the hold's own occupancy when it matches the request exactly;
  // the overlap check below always runs on everything else.
  if (hold && holdMatchesRequestedInterval(hold, start.toISOString(), end.toISOString())) {
    busy = busy.filter(
      (interval) =>
        !(interval.startUtc.getTime() === start.getTime() && interval.endUtc.getTime() === end.getTime()),
    );
  }

  const refusal = validateRequestedSlot({
    start,
    end,
    now,
    config: DEFAULT_BOOKING_WINDOW,
    busy,
  });
  if (refusal) {
    const taken = /optaget/.test(refusal.message);
    return NextResponse.json(
      { error: refusal.message, reason: refusal.reason },
      { status: taken ? 409 : 422 },
    );
  }

  if (payload.holdId && hold && (hold.status !== 'held' || new Date(hold.expiresAtIso).getTime() <= now.getTime())) {
    return NextResponse.json(
      { error: 'Holdet er udløbet. Vælg et nyt tidspunkt.', reason: 'hold_expired' },
      { status: 409 },
    );
  }

  const wall = zonedParts(start, DEFAULT_BOOKING_WINDOW.timeZone);
  const endWall = zonedParts(end, DEFAULT_BOOKING_WINDOW.timeZone);
  const startMinutes = wall.hour * 60 + wall.minute;
  const endMinutes = endWall.hour * 60 + endWall.minute;
  const localDate = `${wall.year}-${String(wall.month).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`;
  const label = danishSlotLabel(wall, startMinutes, endMinutes);

  const tenant = await getTenantFacts(session.userId, tenantId).catch(() => null);
  const venueName = tenant?.name ?? 'Nordic Omni';
  const organizerEmail = tenant?.owner_email ?? 'reception@nordic-omni.dk';
  const organizerName = tenant?.owner_name ?? venueName;
  const location = payload.location || venueName;

  const bookingId = `bk-${now.getTime().toString(36)}-${randomBytes(6).toString('hex')}`;
  const icsUid = `${bookingId}@nordic-omni.dk`;

  const event: BookingEventDetails = {
    uid: icsUid,
    title: `${payload.topic} — ${venueName}`,
    description:
      `${label} (Europe/Copenhagen). Booket via den danske telefonreception.` +
      (payload.notes ? `\nNoter: ${payload.notes}` : ''),
    location,
    startUtc: start,
    endUtc: end,
    organizerName,
    organizerEmail,
    attendeeName: payload.attendeeName,
    attendeeEmail: payload.attendeeEmail ?? null,
    label,
    url: `${SITE_ORIGIN}/calendar/${bookingId}`,
  };

  const links = buildCalendarLinks({
    event,
    origin: SITE_ORIGIN,
    // The webcal subscription is opened by a calendar client with no cookie, so
    // the feed link carries a signed, expiring, tenant-scoped capability.
    feedPath: `/api/calendar/ics?tenantId=${encodeURIComponent(tenantId)}&token=${signCalendarFeedToken(tenantId)}`,
    calcomLink: payload.calcomLink ?? `https://cal.com/${tenant?.slug ?? 'nordic-omni'}`,
    calcomSlot: {
      localDate,
      localStart: `${String(wall.hour).padStart(2, '0')}:${String(wall.minute).padStart(2, '0')}`,
    },
    stamp: now,
  });

  const booking: BookingRecord = {
    id: bookingId,
    tenantId,
    contactId: payload.contactId ?? null,
    callLogId: payload.callLogId ?? null,
    provider: payload.provider,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    label,
    topic: payload.topic,
    attendeeName: payload.attendeeName,
    attendeeEmail: payload.attendeeEmail ?? null,
    attendeePhone: payload.attendeePhone ?? null,
    icsUid,
    createdAtIso: now.toISOString(),
  };

  // Durable PostgreSQL persistence under RLS with pg_advisory_xact_lock.
  // Commit to DB FIRST before updating in-memory SLOT_HOLDS so failed DB writes never ghost-block slots.
  const atomicResult = await confirmAndInsertBookingAtomic(session.userId, {
    id: booking.id,
    tenantId,
    holdId: payload.holdId,
    contactId: booking.contactId,
    callLogId: booking.callLogId,
    provider: booking.provider,
    startIso: booking.startIso,
    endIso: booking.endIso,
    label: booking.label,
    topic: booking.topic,
    notes: payload.notes,
    attendeeName: booking.attendeeName,
    attendeeEmail: booking.attendeeEmail,
    attendeePhone: booking.attendeePhone,
    icsUid: booking.icsUid,
  }).catch((err) => {
    console.error('Booking transaction failed:', err);
    return null;
  });

  if (!atomicResult) {
    return jsonError('Calendar persistence failed', 503);
  }
  if (!atomicResult.ok) {
    return NextResponse.json(
      {
        error:
          atomicResult.reason === 'hold_expired'
            ? 'Holdet er udløbet eller findes ikke i databasen.'
            : 'Tidspunktet er lige blevet booket. Vælg et andet.',
        reason: atomicResult.reason,
      },
      { status: 409 },
    );
  }

  if (payload.holdId && hold) {
    SLOT_HOLDS.confirm(payload.holdId);
  }
  SLOT_HOLDS.addBooking(booking);

  // Cancel pending automated follow-ups once the customer has confirmed an appointment.
  if (booking.contactId) {
    try {
      await cancelPendingFollowups(session.userId, booking.contactId, 'appointment_booked');
    } catch (err) {
      console.error('Failed to cancel pending follow-ups after booking:', err);
    }
  }

  // The Danish post-call SMS. The link must work on a phone with no session, so
  // it points at the signed public invitation rather than the webcal:// feed.
  cacheInvite(bookingId, {
    ics: links.ics,
    title: `${payload.topic}-${wall.day}`,
  });
  const inviteUrl = `${SITE_ORIGIN}/api/calendar/invite/${signBookingToken(bookingId)}`;
  const smsBody = danishBookingSms({
    venueName,
    localDateLabel: label.split(' ').slice(0, 3).join(' '),
    timeLabel: `${String(wall.hour).padStart(2, '0')}:${String(wall.minute).padStart(2, '0')}`,
    link: inviteUrl,
  });

  let sms: BookingConfirmationResponse['sms'];
  if (payload.sendSms && payload.attendeePhone) {
    SMS_STORE.unshift({
      id: `sms-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      recipient: payload.attendeePhone,
      messageType: 'booking_confirm',
      body: smsBody,
      callLogId: payload.callLogId ?? null,
      contactId: payload.contactId ?? null,
      workspaceId: tenantId,
      workspaceName: venueName,
      status: 'delivered',
      carrier: 'FlyNumber SMS Trunk',
      segments: calculateSmsSegments(smsBody),
      deliveryLatencyMs: 250 + Math.round(Math.random() * 150),
      createdAt: now.toISOString(),
    });
    if (SMS_STORE.length > 100) SMS_STORE.pop();
    sms = { queued: true, recipient: payload.attendeePhone, body: smsBody };
  } else {
    sms = { queued: false, recipient: null, body: smsBody };
  }

  const body: BookingConfirmationResponse = {
    ok: true,
    booking,
    links,
    sms,
  };

  return NextResponse.json(
    {
      ...body,
      persisted: true,
      inviteUrl,
      metrics: computeSmsMetrics(SMS_STORE.filter((record) => record.workspaceId === tenantId)),
    },
    { status: 201 },
  );
}
