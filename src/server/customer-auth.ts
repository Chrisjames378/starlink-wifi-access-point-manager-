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


export interface CustomerPasswordSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: 'bearer';
  user: { id: string; email: string | null };
}

export async function signInCustomerWithPassword(
  email: string,
  password: string,
  config: Pick<CustomerAuthConfig, 'supabaseUrl' | 'publishableKey'>,
  fetcher: typeof fetch = fetch,
): Promise<CustomerPasswordSession> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
      normalizedEmail.length > 254 || password.length < 8 || password.length > 1024) {
    throw new Error('customer_auth_invalid_input');
  }
  if (!config.supabaseUrl || !config.publishableKey) throw new Error('customer_auth_not_configured');

  let baseUrl: string;
  try {
    const parsed = new URL(config.supabaseUrl);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') throw new Error('invalid_supabase_url');
    baseUrl = parsed.toString().replace(/\/$/, '');
  } catch {
    throw new Error('invalid_supabase_url');
  }

  let response: Response;
  try {
    response = await fetcher(`${baseUrl}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: normalizedEmail, password }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error('customer_auth_provider_unavailable');
  }
  if (response.status === 400 || response.status === 401) throw new Error('customer_auth_invalid_credentials');
  if (!response.ok) throw new Error('customer_auth_provider_unavailable');

  let payload: unknown;
  try { payload = await response.json(); } catch { throw new Error('customer_auth_invalid_provider_response'); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('customer_auth_invalid_provider_response');
  const data = payload as Record<string, unknown>;
  const user = data.user;
  if (typeof data.access_token !== 'string' || data.access_token.length < 20 || data.access_token.length > 8192 ||
      typeof data.refresh_token !== 'string' || data.refresh_token.length < 10 || data.refresh_token.length > 8192 ||
      typeof data.expires_in !== 'number' || !Number.isFinite(data.expires_in) || data.expires_in <= 0 ||
      data.token_type !== 'bearer' || !user || typeof user !== 'object' || Array.isArray(user) ||
      typeof (user as Record<string, unknown>).id !== 'string' ||
      !UUID_PATTERN.test((user as Record<string, unknown>).id as string)) {
    throw new Error('customer_auth_invalid_provider_response');
  }
  const userData = user as Record<string, unknown>;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: Math.min(Math.floor(data.expires_in), 86400),
    tokenType: 'bearer',
    user: { id: userData.id as string, email: typeof userData.email === 'string' ? userData.email.slice(0, 254) : null },
  };
}


export async function refreshCustomerSession(
  refreshToken: string,
  config: Pick<CustomerAuthConfig, 'supabaseUrl' | 'publishableKey'>,
  fetcher: typeof fetch = fetch,
): Promise<CustomerPasswordSession> {
  if (typeof refreshToken !== 'string' || refreshToken.length < 10 || refreshToken.length > 8192 || /\s/.test(refreshToken)) {
    throw new Error('customer_auth_invalid_refresh_token');
  }
  if (!config.supabaseUrl || !config.publishableKey) throw new Error('customer_auth_not_configured');
  let baseUrl: string;
  try {
    const parsed = new URL(config.supabaseUrl);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') throw new Error('invalid_supabase_url');
    baseUrl = parsed.toString().replace(/\/$/, '');
  } catch {
    throw new Error('invalid_supabase_url');
  }
  let response: Response;
  try {
    response = await fetcher(`${baseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error('customer_auth_provider_unavailable');
  }
  if (response.status === 400 || response.status === 401) throw new Error('customer_auth_invalid_refresh_token');
  if (!response.ok) throw new Error('customer_auth_provider_unavailable');
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new Error('customer_auth_invalid_provider_response'); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('customer_auth_invalid_provider_response');
  const data = payload as Record<string, unknown>;
  const user = data.user;
  if (typeof data.access_token !== 'string' || data.access_token.length < 20 || data.access_token.length > 8192 ||
      typeof data.refresh_token !== 'string' || data.refresh_token.length < 10 || data.refresh_token.length > 8192 ||
      typeof data.expires_in !== 'number' || !Number.isFinite(data.expires_in) || data.expires_in <= 0 ||
      data.token_type !== 'bearer' || !user || typeof user !== 'object' || Array.isArray(user) ||
      typeof (user as Record<string, unknown>).id !== 'string' ||
      !UUID_PATTERN.test((user as Record<string, unknown>).id as string)) {
    throw new Error('customer_auth_invalid_provider_response');
  }
  const userData = user as Record<string, unknown>;
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresIn: Math.min(Math.floor(data.expires_in), 86400),
    tokenType: 'bearer',
    user: { id: userData.id as string, email: typeof userData.email === 'string' ? userData.email.slice(0, 254) : null },
  };
}

export async function revokeCustomerSession(
  accessToken: string,
  config: Pick<CustomerAuthConfig, 'supabaseUrl' | 'publishableKey'>,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (!accessToken || accessToken.length > 8192 || /\s/.test(accessToken)) throw new Error('customer_auth_invalid_access_token');
  if (!config.supabaseUrl || !config.publishableKey) throw new Error('customer_auth_not_configured');
  let baseUrl: string;
  try {
    const parsed = new URL(config.supabaseUrl);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') throw new Error('invalid_supabase_url');
    baseUrl = parsed.toString().replace(/\/$/, '');
  } catch {
    throw new Error('invalid_supabase_url');
  }
  let response: Response;
  try {
    response = await fetcher(`${baseUrl}/auth/v1/logout`, {
      method: 'POST',
      headers: { apikey: config.publishableKey, Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error('customer_auth_provider_unavailable');
  }
  if (response.status === 401 || response.status === 403) throw new Error('customer_auth_invalid_access_token');
  if (!response.ok) throw new Error('customer_auth_provider_unavailable');
}


export async function requestCustomerPasswordRecovery(
  email: string,
  redirectUrl: string,
  config: Pick<CustomerAuthConfig, 'supabaseUrl' | 'publishableKey'>,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
    throw new Error('customer_auth_invalid_input');
  }
  if (!config.supabaseUrl || !config.publishableKey || !redirectUrl) throw new Error('customer_auth_not_configured');
  let baseUrl: string;
  let safeRedirect: URL;
  try {
    const parsedBase = new URL(config.supabaseUrl);
    if (parsedBase.protocol !== 'https:' && parsedBase.hostname !== 'localhost') throw new Error('invalid_supabase_url');
    baseUrl = parsedBase.toString().replace(/\/$/, '');
    safeRedirect = new URL(redirectUrl);
    if ((safeRedirect.protocol !== 'https:' && safeRedirect.hostname !== 'localhost') ||
        safeRedirect.username || safeRedirect.password || safeRedirect.hash) throw new Error('invalid_recovery_redirect');
  } catch {
    throw new Error('invalid_customer_recovery_config');
  }
  let response: Response;
  try {
    response = await fetcher(`${baseUrl}/auth/v1/recover?redirect_to=${encodeURIComponent(safeRedirect.toString())}`, {
      method: 'POST',
      headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ email: normalizedEmail }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error('customer_auth_provider_unavailable');
  }
  if (!response.ok) throw new Error('customer_auth_recovery_unavailable');
}


export async function updateCustomerPassword(
  accessToken: string,
  newPassword: string,
  config: Pick<CustomerAuthConfig, 'supabaseUrl' | 'publishableKey'>,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  if (typeof accessToken !== 'string' || accessToken.length < 20 || accessToken.length > 8192 || /\s/.test(accessToken)) {
    throw new Error('customer_auth_invalid_access_token');
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 1024) {
    throw new Error('customer_auth_invalid_password');
  }
  if (!config.supabaseUrl || !config.publishableKey) throw new Error('customer_auth_not_configured');
  let baseUrl: string;
  try {
    const parsed = new URL(config.supabaseUrl);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') throw new Error('invalid_supabase_url');
    baseUrl = parsed.toString().replace(/\/$/, '');
  } catch {
    throw new Error('invalid_supabase_url');
  }
  let response: Response;
  try {
    response = await fetcher(`${baseUrl}/auth/v1/user`, {
      method: 'PUT',
      headers: {
        apikey: config.publishableKey,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ password: newPassword }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error('customer_auth_provider_unavailable');
  }
  if (response.status === 400 || response.status === 401 || response.status === 403) {
    throw new Error('customer_auth_invalid_access_token');
  }
  if (!response.ok) throw new Error('customer_auth_password_update_failed');
}
