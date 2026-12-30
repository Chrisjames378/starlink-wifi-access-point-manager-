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
  telemetryFreshness: 'recent' | 'stale' | 'unknown';
  updatedAt: string;
}

export interface SkyLinkNetworkClient {
  id: string;
  siteId: string;
  accessPointId: string | null;
  macAddress: string;
  hostname: string | null;
  ipAddress: string | null;
  vendorHint: string | null;
  observationSource: 'live' | 'cached' | 'estimated' | 'simulated';
  firstSeenAt: string;
  lastSeenAt: string | null;
  updatedAt: string;
}

export interface SkyLinkClientTrafficSummary {
  clientId: string;
  samples: number;
  latestObservedAt: string;
  receivedBytes: number;
  sentBytes: number;
  receiveBytesPerSecond: number | null;
  sendBytesPerSecond: number | null;
  intervalSeconds: number | null;
  counterResets: number;
  hourlyTrend: { hour: string; receivedBytes: number; sentBytes: number; intervals: number }[];
  source: 'live';
}

export interface SkyLinkDeviceHealthReport {
  deviceId: string;
  uptime: {
    periodStart: string; periodEnd: string; windowMs: number; observedMs: number; unknownMs: number;
    onlineMs: number; offlineMs: number; degradedMs: number; errorMs: number;
    coveragePercent: number; availabilityPercent: number | null; sampleCount: number; transitions: number;
  };
  incidents: {
    id: string; deviceId: string; startedAt: string; lastObservedAt: string; recoveredAt: string | null;
    status: 'open' | 'recovered' | 'unknown'; severity: 'degraded' | 'outage' | 'error';
    lastState: 'offline' | 'degraded' | 'error'; durationMs: number | null; observationCount: number;
  }[];
}

export interface SkyLinkNetworkOverview {
  organizationId: string;
  sites: SkyLinkNetworkSite[];
  devices: SkyLinkNetworkDevice[];
  clients: SkyLinkNetworkClient[];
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

export interface SkyLinkSignInResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  tokenType: 'bearer';
  user: { id: string; email: string | null };
}

export interface SkyLinkApiOptions {
  baseUrl?: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROLES = new Set<SkyLinkMembership['role']>(['owner', 'admin', 'operator', 'viewer', 'billing']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isText(value: unknown): value is string { return typeof value === 'string' && value.length > 0; }
function isNullableText(value: unknown): value is string | null { return value === null || typeof value === 'string'; }
function isTextArray(value: unknown): value is string[] { return Array.isArray(value) && value.every(item => typeof item === 'string'); }
function invalidResponse(): SkyLinkApiError { return new SkyLinkApiError('SkyLink returned an unexpected response. Please try again.', 502); }

function parseSession(value: unknown): SkyLinkCustomerSession {
  if (!isRecord(value) || !isRecord(value.user) || !UUID_PATTERN.test(String(value.user.id ?? '')) || !isNullableText(value.user.email) || !Array.isArray(value.memberships)) throw invalidResponse();
  const memberships: SkyLinkMembership[] = [];
  for (const item of value.memberships) {
    if (!isRecord(item) || !UUID_PATTERN.test(String(item.organizationId ?? '')) || typeof item.role !== 'string' || !ROLES.has(item.role as SkyLinkMembership['role'])) throw invalidResponse();
    memberships.push({ organizationId: (item.organizationId as string).toLowerCase(), role: item.role as SkyLinkMembership['role'] });
  }
  return { user: { id: value.user.id as string, email: value.user.email as string | null }, memberships };
}

function parseOrganizationAccess(value: unknown): SkyLinkOrganizationAccess {
  if (!isRecord(value) || !UUID_PATTERN.test(String(value.organizationId ?? '')) || typeof value.role !== 'string' || !ROLES.has(value.role as SkyLinkMembership['role']) || !isTextArray(value.capabilities)) throw invalidResponse();
  return { organizationId: (value.organizationId as string).toLowerCase(), role: value.role as SkyLinkMembership['role'], capabilities: value.capabilities };
}

function parseNetworkOverview(value: unknown): SkyLinkNetworkOverview {
  if (!isRecord(value) || !UUID_PATTERN.test(String(value.organizationId ?? '')) || value.source !== 'supabase' || !Array.isArray(value.sites) || !Array.isArray(value.devices) || !Array.isArray(value.clients)) throw invalidResponse();
  const sites: SkyLinkNetworkSite[] = value.sites.map(site => {
    if (!isRecord(site) || !UUID_PATTERN.test(String(site.id ?? '')) || !isText(site.name) || !isText(site.timezone) || !isText(site.createdAt)) throw invalidResponse();
    return { id: site.id as string, name: site.name, timezone: site.timezone, createdAt: site.createdAt };
  });
  const devices: SkyLinkNetworkDevice[] = value.devices.map(device => {
    if (!isRecord(device) || !UUID_PATTERN.test(String(device.id ?? '')) || !UUID_PATTERN.test(String(device.siteId ?? '')) || !isText(device.vendor) || !isNullableText(device.model) || !isText(device.displayName) || !isText(device.managementMode) || !isText(device.connectionState) || !isTextArray(device.capabilities) || !isNullableText(device.lastSeenAt) || !['recent', 'stale', 'unknown'].includes(String(device.telemetryFreshness)) || !isText(device.updatedAt)) throw invalidResponse();
    return { id: device.id as string, siteId: device.siteId as string, vendor: device.vendor, model: device.model as string | null, displayName: device.displayName, managementMode: device.managementMode, connectionState: device.connectionState, capabilities: device.capabilities, lastSeenAt: device.lastSeenAt as string | null, telemetryFreshness: device.telemetryFreshness as SkyLinkNetworkDevice['telemetryFreshness'], updatedAt: device.updatedAt };
  });
  const clients: SkyLinkNetworkClient[] = value.clients.map(client => {
    if (!isRecord(client) || !UUID_PATTERN.test(String(client.id ?? '')) || !UUID_PATTERN.test(String(client.siteId ?? '')) ||
      !(client.accessPointId === null || UUID_PATTERN.test(String(client.accessPointId ?? ''))) ||
      !/^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(String(client.macAddress ?? '')) ||
      !isNullableText(client.hostname) || !isNullableText(client.ipAddress) || !isNullableText(client.vendorHint) ||
      !['live', 'cached', 'estimated', 'simulated'].includes(String(client.observationSource)) ||
      !isText(client.firstSeenAt) || !isNullableText(client.lastSeenAt) || !isText(client.updatedAt)) throw invalidResponse();
    return { id: client.id as string, siteId: client.siteId as string, accessPointId: client.accessPointId as string | null,
      macAddress: client.macAddress as string, hostname: client.hostname as string | null, ipAddress: client.ipAddress as string | null,
      vendorHint: client.vendorHint as string | null, observationSource: client.observationSource as SkyLinkNetworkClient['observationSource'],
      firstSeenAt: client.firstSeenAt as string, lastSeenAt: client.lastSeenAt as string | null, updatedAt: client.updatedAt as string };
  });
  return { organizationId: (value.organizationId as string).toLowerCase(), sites, devices, clients, source: 'supabase' };
}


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
    let payload: unknown;
    try { payload = await response.json(); } catch { throw invalidResponse(); }
    return payload as T;
  }

  return {
    async signInCustomer(email: string, password: string): Promise<SkyLinkSignInResult> {
      const normalizedEmail = email.trim().toLowerCase();
      if (!normalizedEmail || normalizedEmail.length > 254 || password.length < 8 || password.length > 1024) {
        throw new SkyLinkApiError('Enter a valid email address and password.', 400);
      }
      const response = await fetcher(`${baseUrl}/api/auth/sign-in`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail, password }),
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const messages: Record<number, string> = {
          401: 'Email or password is incorrect.',
          429: 'Too many sign-in attempts. Please wait before trying again.',
          503: 'SkyLink customer services are not configured yet.',
        };
        throw new SkyLinkApiError(messages[response.status] ?? 'SkyLink sign-in is temporarily unavailable.', response.status);
      }
      let payload: unknown;
      try { payload = await response.json(); } catch { throw invalidResponse(); }
      if (!isRecord(payload) || !isText(payload.accessToken) || payload.accessToken.length > 8192 ||
          !isText(payload.refreshToken) || payload.refreshToken.length > 8192 ||
          typeof payload.expiresIn !== 'number' || !Number.isFinite(payload.expiresIn) ||
          payload.tokenType !== 'bearer' || !isRecord(payload.user) ||
          !UUID_PATTERN.test(String(payload.user.id ?? '')) || !isNullableText(payload.user.email)) throw invalidResponse();
      return {
        accessToken: payload.accessToken,
        refreshToken: payload.refreshToken,
        expiresIn: payload.expiresIn,
        tokenType: 'bearer',
        user: { id: payload.user.id as string, email: payload.user.email as string | null },
      };
    },

    async resetCustomerPassword(accessToken: string, newPassword: string): Promise<void> {
      const token = requireToken(accessToken);
      if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 1024) {
        throw new SkyLinkApiError('Choose a password with at least 8 characters.', 400);
      }
      const response = await fetcher(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ newPassword }),
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const messages: Record<number, string> = {
          400: 'Choose a password with at least 8 characters.',
          401: 'The password-reset link is invalid or has expired. Request a new one.',
          503: 'SkyLink customer authentication is not configured yet.',
        };
        throw new SkyLinkApiError(messages[response.status] ?? 'Password could not be updated. Please try again.', response.status);
      }
    },

    async requestPasswordRecovery(email: string): Promise<void> {
      const normalizedEmail = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 254) {
        throw new SkyLinkApiError('Enter a valid email address.', 400);
      }
      const response = await fetcher(`${baseUrl}/api/auth/recover`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail }),
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const messages: Record<number, string> = {
          400: 'Enter a valid email address.',
          429: 'Too many recovery requests. Please wait before trying again.',
          503: 'SkyLink customer recovery is not configured yet.',
        };
        throw new SkyLinkApiError(messages[response.status] ?? 'Password recovery is temporarily unavailable.', response.status);
      }
    },

    async refreshCustomerSession(refreshToken: string): Promise<SkyLinkSignInResult> {
      if (!isText(refreshToken) || refreshToken.length < 10 || refreshToken.length > 8192 || /\s/.test(refreshToken)) {
        throw new SkyLinkApiError('A valid refresh token is required.', 401);
      }
      const response = await fetcher(`${baseUrl}/api/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const messages: Record<number, string> = {
          401: 'Your session has expired. Please sign in again.',
          503: 'SkyLink customer services are not configured yet.',
        };
        throw new SkyLinkApiError(messages[response.status] ?? 'SkyLink could not refresh your session.', response.status);
      }
      let payload: unknown;
      try { payload = await response.json(); } catch { throw invalidResponse(); }
      if (!isRecord(payload) || !isText(payload.accessToken) || payload.accessToken.length > 8192 ||
          !isText(payload.refreshToken) || payload.refreshToken.length > 8192 ||
          typeof payload.expiresIn !== 'number' || !Number.isFinite(payload.expiresIn) ||
          payload.tokenType !== 'bearer' || !isRecord(payload.user) ||
          !UUID_PATTERN.test(String(payload.user.id ?? '')) || !isNullableText(payload.user.email)) throw invalidResponse();
      return {
        accessToken: payload.accessToken,
        refreshToken: payload.refreshToken,
        expiresIn: payload.expiresIn,
        tokenType: 'bearer',
        user: { id: payload.user.id as string, email: payload.user.email as string | null },
      };
    },

    async signOutCustomer(accessToken: string): Promise<void> {
      const token = requireToken(accessToken);
      const response = await fetcher(`${baseUrl}/api/auth/sign-out`, {
        method: 'POST',
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok && response.status !== 401) {
        throw new SkyLinkApiError(response.status === 503 ? 'SkyLink customer services are not configured yet.' : 'SkyLink could not revoke this session.', response.status);
      }
    },

    async getCustomerSession(accessToken: string): Promise<SkyLinkCustomerSession> {
      return parseSession(await request<unknown>('/api/auth/session', accessToken));
    },
    async getOrganizationAccess(organizationId: string, accessToken: string): Promise<SkyLinkOrganizationAccess> {
      return parseOrganizationAccess(await request<unknown>(`/api/org/${requireOrganizationId(organizationId)}/access`, accessToken));
    },
    async getClientTraffic(organizationId: string, accessToken: string): Promise<SkyLinkClientTrafficSummary[]> {
      const payload = await request<unknown>(`/api/org/${requireOrganizationId(organizationId)}/network/traffic`, accessToken);
      if (!isRecord(payload) || payload.source !== 'supabase' || !Array.isArray(payload.traffic)) throw invalidResponse();
      return payload.traffic.map(item => {
        if (!isRecord(item) || !UUID_PATTERN.test(String(item.clientId ?? '')) ||
          !Number.isSafeInteger(item.samples) || (item.samples as number) < 1 ||
          !isText(item.latestObservedAt) || !Number.isFinite(Date.parse(item.latestObservedAt)) ||
          !Number.isSafeInteger(item.receivedBytes) || (item.receivedBytes as number) < 0 ||
          !Number.isSafeInteger(item.sentBytes) || (item.sentBytes as number) < 0 ||
          !(item.receiveBytesPerSecond === null || (typeof item.receiveBytesPerSecond === 'number' && Number.isFinite(item.receiveBytesPerSecond) && item.receiveBytesPerSecond >= 0)) ||
          !(item.sendBytesPerSecond === null || (typeof item.sendBytesPerSecond === 'number' && Number.isFinite(item.sendBytesPerSecond) && item.sendBytesPerSecond >= 0)) ||
          !(item.intervalSeconds === null || (typeof item.intervalSeconds === 'number' && Number.isFinite(item.intervalSeconds) && item.intervalSeconds > 0)) ||
          !Number.isSafeInteger(item.counterResets) || (item.counterResets as number) < 0 || !Array.isArray(item.hourlyTrend) || item.hourlyTrend.length > 24 || item.source !== 'live') throw invalidResponse();
        for (const bucket of item.hourlyTrend) {
          if (!isRecord(bucket) || !isText(bucket.hour) || !Number.isFinite(Date.parse(bucket.hour)) ||
            !Number.isSafeInteger(bucket.receivedBytes) || (bucket.receivedBytes as number) < 0 ||
            !Number.isSafeInteger(bucket.sentBytes) || (bucket.sentBytes as number) < 0 ||
            !Number.isSafeInteger(bucket.intervals) || (bucket.intervals as number) < 1) throw invalidResponse();
        }
        return item as unknown as SkyLinkClientTrafficSummary;
      });
    },

    async getDeviceHealthHistory(organizationId: string, accessToken: string): Promise<SkyLinkDeviceHealthReport[]> {
      const payload = await request<unknown>(`/api/org/${requireOrganizationId(organizationId)}/network/health-history`, accessToken);
      if (!isRecord(payload) || payload.source !== 'supabase' || !Array.isArray(payload.reports) ||
          !isText(payload.since) || !isText(payload.until) || !Number.isFinite(Date.parse(payload.since)) || !Number.isFinite(Date.parse(payload.until))) throw invalidResponse();
      return payload.reports.map(report => {
        if (!isRecord(report) || !UUID_PATTERN.test(String(report.deviceId ?? '')) || !isRecord(report.uptime) || !Array.isArray(report.incidents)) throw invalidResponse();
        const u = report.uptime;
        const numeric = ['windowMs','observedMs','unknownMs','onlineMs','offlineMs','degradedMs','errorMs','coveragePercent','sampleCount','transitions'];
        if (!isText(u.periodStart) || !isText(u.periodEnd) || !Number.isFinite(Date.parse(u.periodStart)) || !Number.isFinite(Date.parse(u.periodEnd)) ||
            numeric.some(key => typeof u[key] !== 'number' || !Number.isFinite(u[key])) ||
            !(u.availabilityPercent === null || (typeof u.availabilityPercent === 'number' && Number.isFinite(u.availabilityPercent)))) throw invalidResponse();
        const incidents = report.incidents.map(item => {
          if (!isRecord(item) || !isText(item.id) || !UUID_PATTERN.test(String(item.deviceId ?? '')) ||
              !isText(item.startedAt) || !Number.isFinite(Date.parse(item.startedAt)) ||
              !isText(item.lastObservedAt) || !Number.isFinite(Date.parse(item.lastObservedAt)) ||
              !(item.recoveredAt === null || (isText(item.recoveredAt) && Number.isFinite(Date.parse(item.recoveredAt)))) ||
              !['open','recovered','unknown'].includes(String(item.status)) ||
              !['degraded','outage','error'].includes(String(item.severity)) ||
              !['offline','degraded','error'].includes(String(item.lastState)) ||
              !(item.durationMs === null || (typeof item.durationMs === 'number' && Number.isFinite(item.durationMs) && item.durationMs >= 0)) ||
              !Number.isSafeInteger(item.observationCount) || (item.observationCount as number) < 1) throw invalidResponse();
          return item as unknown as SkyLinkDeviceHealthReport['incidents'][number];
        });
        return { deviceId: report.deviceId as string, uptime: u as unknown as SkyLinkDeviceHealthReport['uptime'], incidents };
      });
    },

    async registerNetworkDevice(organizationId: string, accessToken: string, input: { siteId: string; vendor: string; displayName: string; model?: string }): Promise<{ deviceId: string; created: boolean }> {
      const orgId = requireOrganizationId(organizationId);
      const token = requireToken(accessToken);
      if (!UUID_PATTERN.test(input.siteId) || !['starlink', 'openwrt', 'mikrotik', 'unifi', 'omada', 'cisco', 'aruba', 'ruckus', 'cambium', 'grandstream', 'glinet', 'pfsense', 'opnsense', 'other'].includes(input.vendor) ||
          typeof input.displayName !== 'string' || !input.displayName.trim() || input.displayName.trim().length > 120 || /[\u0000-\u001f\u007f]/.test(input.displayName) ||
          (input.model !== undefined && (typeof input.model !== 'string' || input.model.trim().length > 120 || /[\u0000-\u001f\u007f]/.test(input.model)))) {
        throw new SkyLinkApiError('Enter a valid site, supported vendor and device name.', 400);
      }
      const idempotencyKey = crypto.randomUUID();
      const response = await fetcher(`${baseUrl}/api/org/${orgId}/network/devices`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({ siteId: input.siteId.toLowerCase(), vendor: input.vendor, displayName: input.displayName.trim(), model: input.model?.trim() || null }),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const messages: Record<number, string> = {
          400: 'Check the device details and try again.',
          401: 'Your session has expired. Please sign in again.',
          403: 'Your organization role cannot register network devices.',
          409: 'This registration request conflicts with an earlier attempt. Refresh the network and try again.',
          503: 'Device registration is not configured yet.',
        };
        throw new SkyLinkApiError(messages[response.status] ?? 'SkyLink could not register this device.', response.status);
      }
      let payload: unknown;
      try { payload = await response.json(); } catch { throw invalidResponse(); }
      if (!isRecord(payload) || !UUID_PATTERN.test(String(payload.deviceId ?? '')) || typeof payload.created !== 'boolean' ||
          payload.managementMode !== 'read_only' || payload.connectionState !== 'unconfigured') throw invalidResponse();
      return { deviceId: (payload.deviceId as string).toLowerCase(), created: payload.created };
    },
    async saveOpenWrtCredentials(organizationId: string, deviceId: string, accessToken: string, input: { baseUrl: string; username: string; password: string }): Promise<{ credentialRef: string; rotated: boolean }> {
      const orgId = requireOrganizationId(organizationId);
      const token = requireToken(accessToken);
      if (!UUID_PATTERN.test(deviceId) || typeof input.baseUrl !== 'string' || typeof input.username !== 'string' ||
          typeof input.password !== 'string' || !input.username.trim() || input.username.trim().length > 128 ||
          !input.password || input.password.length > 256 || /[\u0000-\u001f\u007f]/.test(input.username) ||
          /[\u0000-\u001f\u007f]/.test(input.password)) {
        throw new SkyLinkApiError('Enter a valid HTTPS router address, username and password.', 400);
      }
      let routerUrl: URL;
      try { routerUrl = new URL(input.baseUrl); } catch { throw new SkyLinkApiError('Enter a valid HTTPS router address.', 400); }
      if (routerUrl.protocol !== 'https:' || routerUrl.username || routerUrl.password || routerUrl.pathname !== '/' || routerUrl.search || routerUrl.hash) {
        throw new SkyLinkApiError('Use an HTTPS router origin without a path or embedded credentials.', 400);
      }
      const response = await fetcher(`${baseUrl}/api/org/${orgId}/network/devices/${deviceId.toLowerCase()}/credentials`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ baseUrl: routerUrl.origin, username: input.username.trim(), password: input.password }),
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        const messages: Record<number, string> = {
          400: 'Check the HTTPS router address and credentials.',
          401: 'Your session has expired. Please sign in again.',
          403: 'Your organization role cannot manage router credentials.',
          404: 'The OpenWrt device was not found in this organization.',
          429: 'Too many credential setup attempts. Wait before trying again.',
          503: 'The encrypted device credential vault is not configured yet.',
        };
        throw new SkyLinkApiError(messages[response.status] ?? 'Router credentials could not be saved.', response.status);
      }
      let payload: unknown;
      try { payload = await response.json(); } catch { throw invalidResponse(); }
      if (!isRecord(payload) || !UUID_PATTERN.test(String(payload.credentialRef ?? '')) ||
          typeof payload.rotated !== 'boolean' || payload.connectionState !== 'unconfigured') throw invalidResponse();
      return { credentialRef: (payload.credentialRef as string).toLowerCase(), rotated: payload.rotated };
    },

    async testNetworkDeviceConnection(organizationId: string, deviceId: string, accessToken: string): Promise<{
      state: 'online' | 'offline' | 'degraded' | 'error'; checkedAt: string; latencyMs: number | null;
      deviceName: string | null; model: string | null; connectedClientCount: number | null; clientsRead: boolean; source: 'live';
    }> {
      const orgId = requireOrganizationId(organizationId);
      const token = requireToken(accessToken);
      if (!UUID_PATTERN.test(deviceId)) throw new SkyLinkApiError('A valid device ID is required.', 400);
      const response = await fetcher(`${baseUrl}/api/org/${orgId}/network/devices/${deviceId.toLowerCase()}/connection-test`, {
        method: 'POST',
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
        cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(Math.max(timeoutMs, 25000)),
      });
      if (!response.ok) {
        const messages: Record<number, string> = {
          401: 'Your session has expired. Please sign in again.',
          403: 'Your organization role cannot test router connections.',
          404: 'The device was not found in this organization.',
          409: 'Save OpenWrt credentials before testing this device.',
          429: 'Too many router connection tests. Wait before trying again.',
          503: 'Read-only router connection testing is not enabled yet.',
        };
        throw new SkyLinkApiError(messages[response.status] ?? 'The router connection test failed.', response.status);
      }
      let payload: unknown;
      try { payload = await response.json(); } catch { throw invalidResponse(); }
      if (!isRecord(payload) || payload.ok !== true || !['online', 'offline', 'degraded', 'error'].includes(String(payload.state)) ||
          !isText(payload.checkedAt) || !Number.isFinite(Date.parse(payload.checkedAt)) ||
          !(payload.latencyMs === null || (typeof payload.latencyMs === 'number' && Number.isFinite(payload.latencyMs) && payload.latencyMs >= 0)) ||
          !isNullableText(payload.deviceName) || !isNullableText(payload.model) ||
          !(payload.connectedClientCount === null || (Number.isSafeInteger(payload.connectedClientCount) && (payload.connectedClientCount as number) >= 0)) ||
          typeof payload.clientsRead !== 'boolean' || payload.source !== 'live') throw invalidResponse();
      return {
        state: payload.state as 'online' | 'offline' | 'degraded' | 'error', checkedAt: payload.checkedAt,
        latencyMs: payload.latencyMs as number | null, deviceName: payload.deviceName as string | null,
        model: payload.model as string | null, connectedClientCount: payload.connectedClientCount as number | null,
        clientsRead: payload.clientsRead, source: 'live',
      };
    },

    async getNetworkOverview(organizationId: string, accessToken: string): Promise<SkyLinkNetworkOverview> {
      return parseNetworkOverview(await request<unknown>(`/api/org/${requireOrganizationId(organizationId)}/network/overview`, accessToken));
    },
  };
}
