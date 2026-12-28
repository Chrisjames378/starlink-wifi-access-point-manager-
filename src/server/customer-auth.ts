export type SkyLinkOrgRole = 'owner' | 'admin' | 'operator' | 'viewer' | 'billing';

export interface CustomerMembership {
  organizationId: string;
  role: SkyLinkOrgRole;
}

export interface CustomerSession {
  user: { id: string; email: string | null };
  memberships: CustomerMembership[];
}

export interface CustomerAuthConfig {
  supabaseUrl: string;
  publishableKey: string;
  serviceRoleKey: string;
}

const VALID_ROLES = new Set<SkyLinkOrgRole>(['owner', 'admin', 'operator', 'viewer', 'billing']);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function resolveCustomerSession(
  accessToken: string,
  config: CustomerAuthConfig,
  fetcher: typeof fetch = fetch,
): Promise<CustomerSession | null> {
  if (!accessToken || accessToken.length > 8192 || /\s/.test(accessToken)) return null;
  if (!config.supabaseUrl || !config.publishableKey || !config.serviceRoleKey) {
    throw new Error('customer_auth_not_configured');
  }

  let baseUrl: string;
  try {
    const parsed = new URL(config.supabaseUrl);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') throw new Error('invalid_supabase_url');
    baseUrl = parsed.toString().replace(/\/$/, '');
  } catch {
    throw new Error('invalid_supabase_url');
  }

  const userResponse = await fetcher(`${baseUrl}/auth/v1/user`, {
    headers: {
      apikey: config.publishableKey,
      Authorization: `Bearer ${accessToken}`,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (userResponse.status === 401 || userResponse.status === 403) return null;
  if (!userResponse.ok) throw new Error('customer_auth_provider_unavailable');

  const user = await userResponse.json() as { id?: unknown; email?: unknown };
  if (typeof user.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(user.id)) return null;

  const membershipUrl = new URL(`${baseUrl}/rest/v1/skylink_org_members`);
  membershipUrl.searchParams.set('select', 'organization_id,role');
  membershipUrl.searchParams.set('user_id', `eq.${user.id}`);
  const membershipResponse = await fetcher(membershipUrl.toString(), {
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${config.serviceRoleKey}`,
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!membershipResponse.ok) throw new Error('customer_membership_lookup_failed');

  const rows = await membershipResponse.json() as Array<{ organization_id?: unknown; role?: unknown }>;
  if (!Array.isArray(rows)) throw new Error('invalid_customer_membership_response');
  const seenOrganizations = new Set<string>();
  const memberships = rows.flatMap((row) => {
    if (typeof row.organization_id !== 'string' || !UUID_PATTERN.test(row.organization_id)) return [];
    if (typeof row.role !== 'string' || !VALID_ROLES.has(row.role as SkyLinkOrgRole)) return [];
    const normalizedId = row.organization_id.toLowerCase();
    if (seenOrganizations.has(normalizedId)) return [];
    seenOrganizations.add(normalizedId);
    return [{ organizationId: normalizedId, role: row.role as SkyLinkOrgRole }];
  });

  return {
    user: {
      id: user.id,
      email: typeof user.email === 'string' ? user.email.slice(0, 254) : null,
    },
    memberships,
  };
}

export function readBearerToken(header: string | undefined): string | null {
  const parts = (header ?? '').trim().split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1] || parts[1].trim() !== parts[1]) return null;
  return parts[1];
}
