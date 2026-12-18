import { receptionistQuestions } from '@/lib/receptionist-onboarding';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { AccessToken } from 'livekit-server-sdk';
import { z } from 'zod';
import { RoomAgentDispatch, RoomConfiguration } from '@livekit/protocol';
import { env } from '@/lib/env';
import { getSession } from '@/lib/auth/session';
import { canUseCustomerLink } from '@/lib/auth/customer-links';
import { adminSql } from '@/lib/db/client';
import {
  LIVEKIT_AGENT_NAME,
  buildParticipantIdentity,
  buildRoomName,
  FixedWindowRateLimiter,
  isJoinableCallStatus,
  isRoomNameForTenant,
  resolveLiveKitAccess,
} from '@/lib/livekit/policy';

/** Legacy identity/room fields are accepted but ignored; the server owns them. */
const BodySchema = z.object({
  tenantId: z.string().uuid(),
  roomName: z.string().min(1).max(200).optional(),
  participantIdentity: z.string().min(1).max(200).optional(),
  participantName: z.string().min(1).max(200).optional(),
  role: z.enum(['customer', 'owner_consult', 'owner_merged']).default('customer'),
  contactId: z.string().uuid().optional(),
  simulator: z.boolean().optional(),
  receptionistSetup: z.array(z.string().trim().min(1).max(400)).length(receptionistQuestions.length).optional(),
});
const limiter = new FixedWindowRateLimiter(10, 60_000);

export async function POST(req: NextRequest) {
  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid token request', details: parsed.error.flatten() }, { status: 400 });
  }

  const { tenantId, role: requestedRole, contactId } = parsed.data;
  const session = await getSession();
  if (!canUseCustomerLink(session, tenantId)) {
    return NextResponse.json({ error: 'Workspace access required' }, { status: 403 });
  }
  const rateKey = session?.userId ?? `${tenantId}:${contactId ?? 'owner'}`;
  if (!limiter.allow(rateKey)) {
    return NextResponse.json({ error: 'Too many call attempts. Try again shortly.' }, { status: 429 });
  }

  const tenantRows = await adminSql`select slug, status, reception_mode, workspace_type from tenants where id = ${tenantId} limit 1`;
  const tenant = tenantRows[0] as { slug?: string; status?: string; reception_mode?: string; workspace_type?: string } | undefined;
  if (tenant?.reception_mode === 'human_forward' && requestedRole === 'customer') {
    return NextResponse.json({ error: 'This workspace forwards phone calls to its team. Call the assigned phone number instead.' }, { status: 409 });
  }
  const contactRows = contactId
    ? await adminSql`select tenant_id, full_name from contacts where id = ${contactId} limit 1`
    : [];
  const contact = contactRows[0] as { tenant_id?: string; full_name?: string | null } | undefined;

  let isTenantOwner = false;
  if (session && !session.isAgency && requestedRole !== 'customer') {
    const ownerRows = await adminSql`
      select 1 from tenant_members
      where user_id = ${session.userId} and tenant_id = ${tenantId} and role = 'owner' limit 1
    `;
    isTenantOwner = ownerRows.length > 0;
  }

  const access = resolveLiveKitAccess({
    tenantId,
    tenantStatus: tenant?.status ?? 'missing',
    contactId,
    contactTenantId: contact?.tenant_id,
    requestedRole,
    session,
    isTenantOwner,
  });
  if (!access.ok || !tenant?.slug) {
    return NextResponse.json(
      { error: access.ok ? 'Tenant not found' : access.error },
      { status: access.ok ? 404 : access.status },
    );
  }

  const setup = parsed.data.receptionistSetup;
  if (setup && (!session || tenant.workspace_type !== 'demo' || access.role !== 'customer')) {
    return NextResponse.json({ error: 'Setup is available for signed-in demo calls only' }, { status: 403 });
  }
  const testSetup = setup?.map((answer, index) => ({
    topic: receptionistQuestions[index][1],
    answer,
  }));

  // A second person may join an existing live call by passing its room name.
  // The room must belong to this tenant and the call must still be live; the
  // first participant keeps the agent dispatch, so joining never spawns a
  // second receptionist.
  let joinRoom: { roomName: string; callLogId: string } | null = null;
  const requestedRoomName = parsed.data.roomName?.trim();
  if (requestedRoomName && access.role === 'customer') {
    if (!isRoomNameForTenant(tenant.slug, requestedRoomName)) {
      return NextResponse.json({ error: 'Room does not belong to this workspace' }, { status: 403 });
    }
    const roomRows = await adminSql`
      select id, status from call_logs
       where room_name = ${requestedRoomName} and tenant_id = ${tenantId}
       limit 1
    `;
    const roomCall = roomRows[0] as { id?: string; status?: string } | undefined;
    if (!roomCall?.id || !isJoinableCallStatus(String(roomCall.status))) {
      return NextResponse.json({ error: 'This call is no longer active' }, { status: 409 });
    }
    joinRoom = { roomName: requestedRoomName, callLogId: roomCall.id };
  }

  const attemptId = randomUUID();
  const subjectId = access.role === 'customer' ? access.contactId! : session!.userId;
  const roomName = joinRoom?.roomName ?? buildRoomName(tenant.slug, subjectId, attemptId);
  const participantIdentity = buildParticipantIdentity(access.role, subjectId, attemptId);
  const participantName = access.role === 'customer' ? contact?.full_name || 'Customer' : session!.fullName || 'Owner';

  const DEMO_RECEPTIONIST_CAP_SECONDS = 35 * 60;
  let tokenTtlSeconds = 15 * 60;

  if (tenant.workspace_type === 'demo') {
    const usageRows = await adminSql`
      select coalesce(sum(duration_seconds), 0)::int as used_seconds
        from call_logs
       where tenant_id = ${tenantId}
    `.catch(() => [{ used_seconds: 0 }]);
    const usedSeconds = Number(usageRows[0]?.used_seconds ?? 0);
    const remainingSeconds = DEMO_RECEPTIONIST_CAP_SECONDS - usedSeconds;
    if (remainingSeconds <= 0) {
      return NextResponse.json(
        {
          error:
            'Jeres 35 minutters gratis AI-receptionist test er brugt. Skriv i chatten eller kontakt os for fuld adgang.',
        },
        { status: 429 },
      );
    }
    tokenTtlSeconds = Math.max(60, Math.min(15 * 60, remainingSeconds));
  }

  // Track the attempt even if the browser never reaches the worker. The demo
  // cap is checked first so a capped request cannot leave an orphan row.
  if (access.role === 'customer' && !joinRoom) {
    // Lazy TTL sweeper: attempts abandoned by a closed tab or crashed browser
    // have no client to report them, so they would stay 'ringing' forever.
    // Sweeping here (on the next call for the same workspace) keeps the rows
    // truthful without a background job.
    await adminSql`
      update call_logs
         set status = 'missed', updated_at = now()
       where tenant_id = ${tenantId}
         and status = 'ringing'
         and created_at < now() - interval '15 minutes'
    `.catch(() => undefined);

    await adminSql`
      insert into call_logs (id, tenant_id, contact_id, room_name, channel, status)
      values (${attemptId}, ${tenantId}, ${access.contactId!}, ${roomName}, 'voice_instant_webrtc', 'ringing')
    `;
  }

  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: participantIdentity,
    name: participantName,
    ttl: tokenTtlSeconds,
    metadata: JSON.stringify({
      tenant_id: tenantId,
      role: access.role,
      contact_id: access.contactId ?? null,
      call_id: joinRoom?.callLogId ?? (access.role === 'customer' ? attemptId : null),
    }),
  });
  at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true, canPublishData: Boolean(session && parsed.data.simulator && access.role === 'customer') });
  if (!joinRoom) {
    const simulator = Boolean(session && parsed.data.simulator && access.role === 'customer');
    at.roomConfig = new RoomConfiguration({
      agents: [new RoomAgentDispatch({ agentName: LIVEKIT_AGENT_NAME, metadata: JSON.stringify({
        receptionist_setup: testSetup,
        simulator_caller: simulator ? participantIdentity : undefined,
      }) })],
      metadata: JSON.stringify({ tenant_id: tenantId, call_id: attemptId }),
    });
  }

  try {
    const token = await at.toJwt();
    return NextResponse.json({ success: true, token, attemptId, roomName, participantIdentity, serverUrl: env.NEXT_PUBLIC_LIVEKIT_URL, role: access.role });
  } catch (error) {
    if (access.role === 'customer' && !joinRoom) {
      await adminSql`
        update call_logs set status = 'missed', updated_at = now()
        where id = ${attemptId} and status not in ('completed', 'missed')
      `;
    }
    throw error;
  }
}
