import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiRequireAgencyMutation } from '@/lib/auth/guard';
import { jsonError, readJson } from '@/lib/api-utils';
import { getTenantFacts } from '@/lib/db/queries';
import { updateTelephonyNumberDb } from '@/lib/db/telephony';
import { provisionLiveKitSipForNumber } from '@/lib/livekit/sip';

export const dynamic = 'force-dynamic';

const ProvisionSchema = z.object({
  numberId: z.string().uuid().optional(),
  tenantId: z.string().uuid(),
  e164: z.string().trim().min(7).max(32),
});

/**
 * POST /api/telephony/provision
 * Syncs a DID number's LiveKit SIP inbound trunk & dispatch rule and persists
 * the returned trunk/rule IDs into `telephony_numbers`.
 */
export async function POST(request: Request): Promise<Response> {
  const session = await apiRequireAgencyMutation();
  if (!session) return jsonError('Unauthorized: Authenticated agency staff required', 401);

  const parsed = ProvisionSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? 'Invalid SIP provisioning request', 400);
  }

  const tenant = await getTenantFacts(session.userId, parsed.data.tenantId);
  if (!tenant) return jsonError('Workspace not found', 404);

  const result = await provisionLiveKitSipForNumber({
    e164: parsed.data.e164,
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
  });

  if (result.ok && parsed.data.numberId) {
    await updateTelephonyNumberDb(session.userId, parsed.data.numberId, {
      sipTrunkId: result.sipTrunkId,
      sipDispatchRuleId: result.sipDispatchRuleId,
    }).catch(() => undefined);
  }

  return NextResponse.json(result, {
    status: result.ok ? 200 : result.configured ? 502 : 202,
  });
}
