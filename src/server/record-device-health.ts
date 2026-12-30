import type { OpenWrtConnectionTestResult } from './test-openwrt-connection.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const STATES = new Set(['online', 'offline', 'degraded', 'error']);

interface Config { supabaseUrl?: string; serviceRoleKey?: string }

/** Persists only successful, live adapter observations. Site ownership is read from the server-side device row. */
export async function recordOpenWrtHealthObservation(
  organizationId: string,
  deviceId: string,
  observation: Extract<OpenWrtConnectionTestResult, { ok: true }>,
  config: Config,
  fetcher: typeof fetch = fetch,
): Promise<boolean> {
  if (!UUID.test(organizationId) || !UUID.test(deviceId) || observation.source !== 'live'
    || !STATES.has(observation.state) || !Number.isFinite(Date.parse(observation.checkedAt))) return false;
  if (!config.supabaseUrl || !config.serviceRoleKey) return false;
  let base: URL;
  try { base = new URL(config.supabaseUrl); } catch { return false; }
  if ((base.protocol !== 'https:' && base.hostname !== 'localhost')
    || base.username || base.password || base.search || base.hash) return false;

  const headers = {
    apikey: config.serviceRoleKey,
    Authorization: `Bearer ${config.serviceRoleKey}`,
    Accept: 'application/json',
  };
  const deviceUrl = new URL('/rest/v1/skylink_network_devices', base);
  deviceUrl.searchParams.set('select', 'id,site_id');
  deviceUrl.searchParams.set('organization_id', `eq.${organizationId.toLowerCase()}`);
  deviceUrl.searchParams.set('id', `eq.${deviceId.toLowerCase()}`);
  deviceUrl.searchParams.set('limit', '1');
  let rows: unknown;
  try {
    const response = await fetcher(deviceUrl.toString(), {
      headers, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return false;
    rows = await response.json();
  } catch { return false; }
  if (!Array.isArray(rows) || rows.length !== 1) return false;
  const row = rows[0] as Record<string, unknown>;
  if (row.id !== deviceId.toLowerCase() || typeof row.site_id !== 'string' || !UUID.test(row.site_id)) return false;

  const insertUrl = new URL('/rest/v1/skylink_device_health_samples', base);
  try {
    const response = await fetcher(insertUrl.toString(), {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({
        organization_id: organizationId.toLowerCase(),
        site_id: row.site_id.toLowerCase(),
        device_id: deviceId.toLowerCase(),
        connection_state: observation.state,
        observation_source: 'live',
        observed_at: observation.checkedAt,
        details: {
          latency_ms: observation.latencyMs,
          connected_client_count: observation.connectedClientCount,
          clients_read: observation.clientsRead,
        },
      }),
      cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    return response.ok;
  } catch { return false; }
}
