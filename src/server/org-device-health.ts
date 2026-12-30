import type { CustomerAuthConfig, CustomerSession } from './customer-auth.js';
import { getOrganizationAccess } from './org-permissions.js';
import { summarizeDeviceUptime } from '../network/uptime.js';
import { deriveDeviceOutageEvents } from '../network/outage-events.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ROWS = 5000;
const MAX_GAP_MS = 15 * 60 * 1000;
const STATES = new Set(['online', 'offline', 'degraded', 'error']);
const SOURCES = new Set(['live', 'cached', 'estimated', 'simulated']);

interface HealthRow { device_id: string; connection_state: string; observation_source: string; observed_at: string; }

export interface OrganizationDeviceHealthReport {
  deviceId: string;
  uptime: ReturnType<typeof summarizeDeviceUptime>;
  incidents: ReturnType<typeof deriveDeviceOutageEvents>;
}

/** Reads tenant-filtered health samples and derives uptime/incidents without promoting non-live evidence. */
export async function getOrganizationDeviceHealth(
  session: CustomerSession,
  organizationId: string,
  config: CustomerAuthConfig,
  options: { since?: string; nowMs?: number; fetcher?: typeof fetch } = {},
): Promise<{ since: string; until: string; reports: OrganizationDeviceHealthReport[] }> {
  const access = getOrganizationAccess(session, organizationId);
  if (!access || !access.capabilities.includes('network:read')) throw new Error('organization_network_read_denied');
  if (!UUID.test(organizationId)) throw new Error('invalid_organization_id');
  if (!config.supabaseUrl || !config.serviceRoleKey) throw new Error('organization_data_not_configured');
  const nowMs = options.nowMs ?? Date.now();
  const since = options.since ?? new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
  const sinceMs = Date.parse(since);
  if (!Number.isFinite(nowMs) || !Number.isFinite(sinceMs) || sinceMs > nowMs
    || sinceMs < nowMs - 7 * 24 * 60 * 60 * 1000) throw new Error('invalid_health_window');

  let baseUrl: URL;
  try {
    baseUrl = new URL(config.supabaseUrl);
    if ((baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost')
      || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) throw new Error();
  } catch { throw new Error('invalid_supabase_url'); }

  const url = new URL('/rest/v1/skylink_device_health_samples', baseUrl);
  url.searchParams.set('select', 'device_id,connection_state,observation_source,observed_at');
  url.searchParams.set('organization_id', `eq.${organizationId.toLowerCase()}`);
  url.searchParams.set('observed_at', `gte.${new Date(sinceMs).toISOString()}`);
  url.searchParams.set('order', 'device_id.asc,observed_at.asc');
  url.searchParams.set('limit', String(MAX_ROWS));
  const fetcher = options.fetcher ?? fetch;
  const response = await fetcher(url.toString(), {
    headers: { apikey: config.serviceRoleKey, Authorization: `Bearer ${config.serviceRoleKey}`, Accept: 'application/json' },
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new Error('organization_health_lookup_failed'); });
  if (!response.ok) throw new Error('organization_health_lookup_failed');
  const rows = await response.json().catch(() => null) as unknown;
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) throw new Error('invalid_organization_health_response');

  const grouped = new Map<string, { observedAt: string; state: 'online' | 'offline' | 'degraded' | 'error'; source: string }[]>();
  for (const raw of rows as HealthRow[]) {
    if (!raw || typeof raw !== 'object' || !UUID.test(raw.device_id)
      || !STATES.has(raw.connection_state) || !SOURCES.has(raw.observation_source)
      || typeof raw.observed_at !== 'string' || !Number.isFinite(Date.parse(raw.observed_at))
      || Date.parse(raw.observed_at) < sinceMs || Date.parse(raw.observed_at) > nowMs) continue;
    const list = grouped.get(raw.device_id) ?? [];
    list.push({ observedAt: raw.observed_at, state: raw.connection_state as 'online' | 'offline' | 'degraded' | 'error', source: raw.observation_source });
    grouped.set(raw.device_id, list);
  }

  const reports = [...grouped.entries()].map(([deviceId, observations]) => ({
    deviceId,
    uptime: summarizeDeviceUptime(observations, sinceMs, nowMs, MAX_GAP_MS),
    incidents: deriveDeviceOutageEvents(deviceId, observations, nowMs, MAX_GAP_MS),
  })).sort((a, b) => a.deviceId.localeCompare(b.deviceId));
  return { since: new Date(sinceMs).toISOString(), until: new Date(nowMs).toISOString(), reports };
}
