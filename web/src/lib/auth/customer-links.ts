import type { SessionUser } from './session';

type Viewer = Pick<SessionUser, 'tenantIds' | 'isAgency' | 'mustChangePassword'>;

/** A customer link confers contact access; a signed-in operator also needs workspace access. */
export function canUseCustomerLink(viewer: Viewer | null, tenantId: string): boolean {
  return !viewer || (!viewer.mustChangePassword && (viewer.isAgency || viewer.tenantIds.includes(tenantId)));
}
