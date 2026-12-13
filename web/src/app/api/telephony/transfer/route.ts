import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiMutationSession, apiSession, authorizeAuthenticatedMutation } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import {
  getTenantTelephonyConfig,
  listCallTransfers,
  normalizeE164,
  recordCallTransferDb,
} from '@/lib/db/telephony';
import { transferLiveSipCall } from '@/lib/livekit/sip';
import { withUser } from '@/lib/db/client';

export const dynamic = 'force-dynamic';

const TransferBodySchema = z.object({
  tenantId: z.string().uuid(),
  roomName: z.string().trim().min(1).max(255),
  callLogId: z.string().uuid().optional().nullable(),
  contactId: z.string().uuid().optional().nullable(),
  participantIdentity: z.string().trim().max(255).optional().nullable(),
  targetPhone: z.string().trim().max(50).optional(),
  reason: z.string().trim().max(80).default('operator_transfer'),
});

/**
 * GET /api/telephony/transfer?tenantId=<uuid>&limit=20
 * Lists recent call transfer attempts under RLS.
 */
export async function GET(request: Request): Promise<Response> {
  const session = await apiSession();
  if (!session) return jsonError('Unauthorized', 401);

  const url = new URL(request.url);
  const requestedTenant = url.searchParams.get('tenantId') ?? undefined;
  if (requestedTenant && !z.string().uuid().safeParse(requestedTenant).success) {
    return jsonError('Invalid tenantId', 400);
  }
  const tenantId = session.isAgency
    ? requestedTenant
    : requestedTenant
      ? (session.tenantIds.includes(requestedTenant) ? requestedTenant : null)
      : session.tenantIds[0];
  if (!session.isAgency && !tenantId) {
    return jsonError('Forbidden', 403);
  }
  const limitParam = Number(url.searchParams.get('limit') ?? '20');
  const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(100, Math.round(limitParam))) : 20;

  try {
    const transfers = await listCallTransfers(session.userId, tenantId ?? undefined, limit);
    return NextResponse.json({ ok: true, transfers });
  } catch {
    return NextResponse.json({ ok: true, transfers: [] });
  }
}

/**
 * POST /api/telephony/transfer
 * Executes a real LiveKit SIP transfer to the business owner (or configured target phone),
 * logs the outcome in `call_transfers`, and updates `call_logs.status`.
 */
export async function POST(request: Request): Promise<Response> {
  const rawSession = await apiMutationSession();
  if (!rawSession) {
    return jsonError('Unauthorized: authenticated owner or agency session required', 401);
  }

  const parsed = TransferBodySchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid transfer request', 400);
  }

  const { tenantId, roomName, callLogId, contactId, participantIdentity, reason } = parsed.data;
  const auth = authorizeAuthenticatedMutation(rawSession, tenantId);
  if (!auth.ok) {
    return jsonError(auth.error, auth.status);
  }
  const session = auth.session;

  const config = await getTenantTelephonyConfig(session.userId, tenantId).catch(() => null);
  if (!config) return jsonError('Workspace not found', 404);

  const scopeCheck = await withUser(session.userId, async (tx) => {
    const roomRows = await tx`
      select id from public.call_logs
       where room_name = ${roomName}
         and tenant_id = ${tenantId}::uuid
       limit 1
    `;
    if (roomRows.length === 0) return 'Call room not found in this workspace.';

    if (callLogId) {
      const callRows = await tx`
        select 1 from public.call_logs
         where id = ${callLogId}::uuid
           and room_name = ${roomName}
           and tenant_id = ${tenantId}::uuid
         limit 1
      `;
      if (callRows.length === 0) return 'Call log not found in this workspace.';
    }
    if (contactId) {
      const contactRows = await tx`
        select 1 from public.contacts where id = ${contactId}::uuid and tenant_id = ${tenantId}::uuid limit 1
      `;
      if (contactRows.length === 0) return 'Contact not found in this workspace.';
    }
    return null;
  }).catch(() => 'Could not verify call or contact ownership.');
  if (scopeCheck) return jsonError(scopeCheck, 404);

  const rawTarget = parsed.data.targetPhone || config.transferTargetPhone || config.ownerPhone;
  const targetPhone = normalizeE164(rawTarget);
  if (!targetPhone) {
    return jsonError('No valid owner transfer phone number is configured for this workspace.', 422);
  }

  const result = await transferLiveSipCall({
    roomName,
    targetPhone,
    participantIdentity,
  });

  const initiatedBy = session.isAgency ? 'agency_operator' : 'client_owner';
  const record = await recordCallTransferDb(session.userId, {
    tenantId,
    callLogId: callLogId ?? null,
    contactId: contactId ?? null,
    roomName,
    participantIdentity: result.participantIdentity,
    targetPhone,
    initiatedBy,
    reason,
    status: result.status,
    detail: result.detail,
  }).catch(() => null);

  if (result.ok) {
    await withUser(session.userId, async (tx) => {
      await tx`
        update public.call_logs
           set status = 'merged_live_with_owner'::call_status,
               updated_at = now()
         where room_name = ${roomName} and tenant_id = ${tenantId}::uuid
           and status not in ('completed', 'missed')
      `;
    }).catch(() => undefined);
  }

  return NextResponse.json(
    {
      ok: result.ok,
      status: result.status,
      targetPhone,
      participantIdentity: result.participantIdentity,
      detail: result.detail,
      transfer: record,
    },
    { status: result.ok ? 200 : result.status === 'fallback_callback' ? 202 : 502 },
  );
}
