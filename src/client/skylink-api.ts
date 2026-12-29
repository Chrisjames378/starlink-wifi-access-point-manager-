export interface SkyLinkMembership {
  organizationId: string;
  role: 'owner' | 'admin' | 'operator' | 'viewer' | 'billing';
}

export interface SkyLinkCustomerSession {
  user: { id: string; email: string | null };
  memberships: SkyLinkMembership[];
}

export interface SkyLinkOrganizationAccess {
  organizationId: string;
  role: SkyLinkMembership['role'];
  capabilities: string[];
}

export interface SkyLinkNetworkSite {
  id: string;
  name: string;
  timezone: string;
  createdAt: string;
}

export interface SkyLinkNetworkDevice {
  id: string;
  siteId: string;
  vendor: string;
  model: string | null;
  displayName: string;
  managementMode: string;
  connectionState: string;
  capabilities: string[];
  lastSeenAt: string | null;
  updatedAt: string;
}

export interface SkyLinkNetworkOverview {
  organizationId: string;
  sites: SkyLinkNetworkSite[];
  devices: SkyLinkNetworkDevice[];
  source: 'supabase';
}

export class SkyLinkApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'SkyLinkApiError';
  }
}

export interface SkyLinkApiOptions {
  baseUrl?: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireToken(token: string): string {
  const normalized = token.trim();
  if (!normalized || normalized.length > 8192 || /\s/.test(normalized)) {
    throw new SkyLinkApiError('A valid customer access token is required.', 401);
  }
  return normalized;
}

function requireOrganizationId(organizationId: string): string {
  if (!UUID_PATTERN.test(organizationId)) {
    throw new SkyLinkApiError('A valid organization ID is required.', 400);
  }
  return organizationId.toLowerCase();
}

export function createSkyLinkApi(options: SkyLinkApiOptions = {}) {
  const baseUrl = (options.baseUrl ?? '').replace(/\/$/, '');
  const fetcher = options.fetcher ?? fetch;
  const timeoutMs = options.timeoutMs ?? 10000;

  async function request<T>(path: string, accessToken: string): Promise<T> {
    const token = requireToken(accessToken);
    const response = await fetcher(`${baseUrl}${path}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
      },
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      const messages: Record<number, string> = {
        401: 'Your session has expired. Please sign in again.',
        403: 'Your account does not have permission to view this network.',
        404: 'The requested organization was not found.',
        503: 'SkyLink customer services are not configured yet.',
      };
      throw new SkyLinkApiError(messages[response.status] ?? 'SkyLink could not complete the request.', response.status);
    }
    return await response.json() as T;
  }

  return {
    async getCustomerSession(accessToken: string): Promise<SkyLinkCustomerSession> {
      return request('/api/auth/session', accessToken);
    },
    async getOrganizationAccess(organizationId: string, accessToken: string): Promise<SkyLinkOrganizationAccess> {
      return request(`/api/org/${requireOrganizationId(organizationId)}/access`, accessToken);
    },
    async getNetworkOverview(organizationId: string, accessToken: string): Promise<SkyLinkNetworkOverview> {
      return request(`/api/org/${requireOrganizationId(organizationId)}/network/overview`, accessToken);
    },
  };
}
