import type { CustomerAuthConfig, CustomerSession } from './customer-auth.js';
import { getOrganizationAccess } from './org-permissions.js';

export interface OrganizationDevice {
  id: string;
  siteId: string;
  vendor: string;
  model: string | null;
  displayName: string;
  managementMode: 'read_only' | 'approved_control' | 'disabled';
  connectionState: 'unconfigured' | 'online' | 'offline' | 'degraded' | 'error';
  capabilities: string[];
  lastSeenAt: string | null;
  telemetryFreshness: 'recent' | 'stale' | 'unknown';
  updatedAt: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MANAGEMENT_MODES = new Set(['read_only', 'approved_control', 'disabled']);
const CONNECTION_STATES = new Set(['unconfigured', 'online', 'offline', 'degraded', 'error']);
const RECENT_TELEMETRY_WINDOW_MS = 15 * 60 * 1000;

export function classifyTelemetryFreshness(lastSeenAt: string | null, nowMs = Date.now()): 'recent' | 'stale' | 'unknown' {
  if (!lastSeenAt) return 'unknown';
  const timestamp = Date.parse(lastSeenAt);
  if (!Number.isFinite(timestamp) || timestamp > nowMs + 60_000) return 'unknown';
  return nowMs - timestamp <= RECENT_TELEMETRY_WINDOW_MS ? 'recent' : 'stale';
}

export async function listOrganizationDevices(
  session: CustomerSession,
  organizationId: string,
  config: CustomerAuthConfig,
  fetcher: typeof fetch = fetch,
): Promise<OrganizationDevice[]> {
  const access = getOrganizationAccess(session, organizationId);
  if (!access || !access.capabilities.includes('network:read')) {
    throw new Error('organization_network_read_denied');
  }

  if (!config.supabaseUrl || !config.serviceRoleKey) throw new Error('organization_data_not_configured');
  let baseUrl: URL;
  try { baseUrl = new URL(config.supabaseUrl); } catch { throw new Error('invalid_supabase_url'); }
  if (baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost') {
    throw new Error('invalid_supabase_url');
  }
  const url = new URL('/rest/v1/skylink_network_devices', baseUrl);
  url.searchParams.set('select', 'id,site_id,vendor,model,display_name,management_mode,connection_state,capabilities,last_seen_at,updated_at');
  url.searchParams.set('organization_id', `eq.${organizationId}`);
  url.searchParams.set('order', 'updated_at.desc');
  url.searchParams.set('limit', '100');

  const response = await fetcher(url.toString(), {
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${config.serviceRoleKey}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new Error('organization_device_lookup_failed'); });
  if (!response.ok) throw new Error('organization_device_lookup_failed');
  const rows = await response.json() as Array<Record<string, unknown>>;
  if (!Array.isArray(rows)) throw new Error('invalid_organization_device_response');

  return rows.flatMap((row) => {
    if (typeof row.id !== 'string' || !UUID_PATTERN.test(row.id)
      || typeof row.site_id !== 'string' || !UUID_PATTERN.test(row.site_id)
      || typeof row.vendor !== 'string'
      || typeof row.display_name !== 'string'
      || typeof row.updated_at !== 'string'
      || typeof row.management_mode !== 'string' || !MANAGEMENT_MODES.has(row.management_mode)
      || typeof row.connection_state !== 'string' || !CONNECTION_STATES.has(row.connection_state)) return [];
    const capabilities = Array.isArray(row.capabilities)
      ? row.capabilities.filter((item): item is string => typeof item === 'string' && item.length <= 80).slice(0, 30)
      : [];
    return [{
      id: row.id,
      siteId: row.site_id,
      vendor: row.vendor.slice(0, 40),
      model: typeof row.model === 'string' ? row.model.slice(0, 120) : null,
      displayName: row.display_name.slice(0, 120),
      managementMode: row.management_mode as OrganizationDevice['managementMode'],
      connectionState: row.connection_state as OrganizationDevice['connectionState'],
      capabilities,
      lastSeenAt: typeof row.last_seen_at === 'string' && Number.isFinite(Date.parse(row.last_seen_at)) ? row.last_seen_at : null,
      telemetryFreshness: classifyTelemetryFreshness(
        typeof row.last_seen_at === 'string' && Number.isFinite(Date.parse(row.last_seen_at)) ? row.last_seen_at : null,
      ),
      updatedAt: row.updated_at,
    }];
  });
}
