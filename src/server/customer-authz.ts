import type { CustomerSession, SkyLinkOrgRole } from './customer-auth.js';

export type SkyLinkPermission = 'read' | 'operate' | 'manage' | 'billing' | 'owner';

const PERMISSION_ROLES: Record<SkyLinkPermission, ReadonlySet<SkyLinkOrgRole>> = {
  read: new Set(['owner', 'admin', 'operator', 'viewer', 'billing']),
  operate: new Set(['owner', 'admin', 'operator']),
  manage: new Set(['owner', 'admin']),
  billing: new Set(['owner', 'admin', 'billing']),
  owner: new Set(['owner']),
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Authorize against memberships resolved by the server from a verified Supabase
 * session. Never construct CustomerSession from request-body or browser claims.
 */
export function hasOrganizationPermission(
  session: CustomerSession | null | undefined,
  organizationId: string,
  permission: SkyLinkPermission,
): boolean {
  if (!session || !UUID.test(organizationId)) return false;
  const allowedRoles = PERMISSION_ROLES[permission];
  if (!allowedRoles) return false;
  return session.memberships.some(
    (membership) => membership.organizationId === organizationId && allowedRoles.has(membership.role),
  );
}
