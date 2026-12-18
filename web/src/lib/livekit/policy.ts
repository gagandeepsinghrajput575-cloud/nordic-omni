export type LiveKitRole = 'customer' | 'owner_consult' | 'owner_merged';

export const LIVEKIT_AGENT_NAME =
  process.env.LIVEKIT_AGENT_NAME?.trim() || 'nordic-omni';

export interface LiveKitActor {
  isAgency: boolean;
  tenantIds: string[];
}

export type LiveKitAccess =
  | { ok: true; role: LiveKitRole; contactId?: string }
  | { ok: false; status: 403; error: string };

/**
 * Authorization is deliberately independent of browser-supplied identity and
 * room name. The route supplies database-backed facts to this pure policy.
 */
export function resolveLiveKitAccess(args: {
  tenantId: string;
  tenantStatus: string;
  contactId?: string;
  contactTenantId?: string;
  requestedRole: LiveKitRole;
  session: LiveKitActor | null;
  isTenantOwner: boolean;
}): LiveKitAccess {
  const {
    tenantId,
    tenantStatus,
    contactId,
    contactTenantId,
    requestedRole,
    session,
    isTenantOwner,
  } = args;

  if (tenantStatus !== 'active') {
    return { ok: false, status: 403, error: 'This workspace is not accepting calls' };
  }

  if (requestedRole !== 'customer') {
    const member = Boolean(
      session && (session.isAgency || session.tenantIds.includes(tenantId)),
    );
    if (!session || !member || (!session.isAgency && !isTenantOwner)) {
      return { ok: false, status: 403, error: 'Owner authorization is required' };
    }
    return { ok: true, role: requestedRole };
  }

  if (session && !session.isAgency && !session.tenantIds.includes(tenantId)) {
    return { ok: false, status: 403, error: 'Not authorized for this tenant' };
  }
  if (!contactId || contactTenantId !== tenantId) {
    return { ok: false, status: 403, error: 'Contact does not belong to this tenant' };
  }
  return { ok: true, role: 'customer', contactId };
}

export function buildRoomName(slug: string, subjectId: string, attemptId: string): string {
  return `${slug}_call_${subjectId}_${attemptId}`;
}

/**
 * Only a call that the receptionist has already answered accepts extra
 * participants. Ringing calls would let a joiner create the room first (and
 * skip agent dispatch), and owner consult states are private.
 */
const JOINABLE_CALL_STATUSES = new Set(['in_progress']);

export function isJoinableCallStatus(status: string): boolean {
  return JOINABLE_CALL_STATUSES.has(status);
}

/**
 * Room names are namespaced by tenant slug, so a participant can never join a
 * room that belongs to another tenant by passing its name.
 */
export function isRoomNameForTenant(slug: string, roomName: string): boolean {
  return roomName.length <= 200 && roomName.startsWith(`${slug}_call_`);
}

export function buildParticipantIdentity(
  role: LiveKitRole,
  subjectId: string,
  attemptId: string,
): string {
  return `${role === 'customer' ? 'customer' : 'owner'}_${subjectId}_${attemptId}`;
}

/** Bounded per-process abuse guard. Production deployments should also rate-limit at the edge. */
export class FixedWindowRateLimiter {
  private readonly hits = new Map<string, { startedAt: number; count: number }>();

  constructor(
    private readonly limit = 10,
    private readonly windowMs = 60_000,
    private readonly maxEntries = 10_000,
  ) {}

  allow(key: string, now = Date.now()): boolean {
    const current = this.hits.get(key);
    if (!current || now - current.startedAt >= this.windowMs) {
      if (current) this.hits.delete(key);
      this.hits.set(key, { startedAt: now, count: 1 });
    } else {
      if (current.count >= this.limit) return false;
      current.count += 1;
    }

    if (this.hits.size > this.maxEntries) {
      for (const [storedKey, value] of this.hits) {
        if (now - value.startedAt >= this.windowMs) this.hits.delete(storedKey);
      }
      if (this.hits.size > this.maxEntries) {
        let excess = this.hits.size - this.maxEntries;
        for (const storedKey of this.hits.keys()) {
          this.hits.delete(storedKey);
          excess -= 1;
          if (excess <= 0) break;
        }
      }
    }
    return true;
  }
}
