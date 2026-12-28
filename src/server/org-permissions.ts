import type { CustomerSession, SkyLinkOrgRole } from './customer-auth.js';

export type SkyLinkCapability =
  | 'dashboard:read'
  | 'network:read'
  | 'network:manage'
  | 'members:manage'
  | 'billing:read'
  | 'billing:manage';

const ROLE_CAPABILITIES: Record<SkyLinkOrgRole, ReadonlySet<SkyLinkCapability>> = {
  owner: new Set(['dashboard:read', 'network:read', 'network:manage', 'members:manage', 'billing:read', 'billing:manage']),
  admin: new Set(['dashboard:read', 'network:read', 'network:manage', 'members:manage', 'billing:read', 'billing:manage']),
  operator: new Set(['dashboard:read', 'network:read', 'network:manage']),
  viewer: new Set(['dashboard:read', 'network:read']),
  billing: new Set(['dashboard:read', 'billing:read', 'billing:manage']),
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Checks a capability against server-verified memberships.
 * Never pass memberships or roles supplied by a browser request.
 */
export function hasOrganizationCapability(
  session: CustomerSession | null,
  organizationId: string,
  capability: SkyLinkCapability,
): boolean {
  if (!session || !UUID_PATTERN.test(organizationId)) return false;
  const membership = session.memberships.find((item) => item.organizationId.toLowerCase() === organizationId.toLowerCase());
  if (!membership) return false;
  return ROLE_CAPABILITIES[membership.role]?.has(capability) ?? false;
}

/** Returns the verified membership role and effective capabilities for one tenant. */
export function getOrganizationAccess(
  session: CustomerSession | null,
  organizationId: string,
): { role: SkyLinkOrgRole; capabilities: SkyLinkCapability[] } | null {
  if (!session || !UUID_PATTERN.test(organizationId)) return null;
  const membership = session.memberships.find((item) => item.organizationId.toLowerCase() === organizationId.toLowerCase());
  if (!membership) return null;
  const capabilities = (Object.keys(ROLE_CAPABILITIES[membership.role]) as SkyLinkCapability[])
    .filter((capability) => ROLE_CAPABILITIES[membership.role].has(capability));
  return { role: membership.role, capabilities };
}
