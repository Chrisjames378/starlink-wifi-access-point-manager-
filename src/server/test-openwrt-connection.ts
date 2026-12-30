import type { CustomerAuthConfig, CustomerSession } from './customer-auth.js';
import { hasOrganizationCapability } from './org-permissions.js';
import { createEncryptedDeviceSecretStore } from './encrypted-device-secret-store.js';
import type { DeviceSecretKeyring } from './device-secret-crypto.js';
import { createOpenWrtDeviceRuntime } from './openwrt-device-runtime.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type OpenWrtConnectionTestResult =
  | { ok: true; state: 'online' | 'offline' | 'degraded' | 'error'; checkedAt: string; latencyMs: number | null; deviceName: string | null; model: string | null; connectedClientCount: number | null; clientsRead: boolean; source: 'live' }
  | { ok: false; reason: 'permission_denied' | 'invalid_input' | 'not_configured' | 'device_not_found' | 'device_not_ready' | 'credential_unavailable' | 'host_not_allowed' | 'probe_failed' };

interface Config extends Pick<CustomerAuthConfig, 'supabaseUrl' | 'serviceRoleKey'> {}

/** Performs bounded, read-only OpenWrt health and inventory checks for an authorized tenant device. */
export async function testOrganizationOpenWrtConnection(
  session: CustomerSession,
  organizationId: string,
  deviceId: string,
  keyring: DeviceSecretKeyring,
  config: Config,
  allowedHosts: readonly string[],
  fetcher: typeof fetch = fetch,
): Promise<OpenWrtConnectionTestResult> {
  if (!UUID.test(organizationId) || !UUID.test(deviceId)) return { ok: false, reason: 'invalid_input' };
  if (!hasOrganizationCapability(session, organizationId, 'network:manage')) return { ok: false, reason: 'permission_denied' };
  if (!config.supabaseUrl || !config.serviceRoleKey) return { ok: false, reason: 'not_configured' };
  let base: URL;
  try { base = new URL(config.supabaseUrl); } catch { return { ok: false, reason: 'not_configured' }; }
  if ((base.protocol !== 'https:' && base.hostname !== 'localhost') || base.username || base.password || base.search || base.hash) {
    return { ok: false, reason: 'not_configured' };
  }

  const url = new URL('/rest/v1/skylink_network_devices', base);
  url.searchParams.set('select', 'id,site_id,vendor,management_mode,credential_ref');
  url.searchParams.set('organization_id', `eq.${organizationId.toLowerCase()}`);
  url.searchParams.set('id', `eq.${deviceId.toLowerCase()}`);
  url.searchParams.set('limit', '1');
  let response: Response;
  try {
    response = await fetcher(url.toString(), {
      headers: { apikey: config.serviceRoleKey, Authorization: `Bearer ${config.serviceRoleKey}`, Accept: 'application/json' },
      cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000),
    });
  } catch { return { ok: false, reason: 'probe_failed' }; }
  if (!response.ok) return { ok: false, reason: 'probe_failed' };
  let rows: unknown;
  try { rows = await response.json(); } catch { return { ok: false, reason: 'probe_failed' }; }
  if (!Array.isArray(rows) || rows.length !== 1) return { ok: false, reason: 'device_not_found' };
  const row = rows[0] as Record<string, unknown>;
  if (row.vendor !== 'openwrt' || row.management_mode !== 'read_only'
    || typeof row.id !== 'string' || row.id.toLowerCase() !== deviceId.toLowerCase()
    || typeof row.site_id !== 'string' || !UUID.test(row.site_id)
    || typeof row.credential_ref !== 'string' || !UUID.test(row.credential_ref)) {
    return { ok: false, reason: 'device_not_ready' };
  }

  let store;
  try { store = createEncryptedDeviceSecretStore(config, keyring, fetcher); } catch { return { ok: false, reason: 'not_configured' }; }
  const context = {
    organizationId: organizationId.toLowerCase(),
    deviceId: deviceId.toLowerCase(),
    siteId: row.site_id.toLowerCase(),
    credentialRef: row.credential_ref.toLowerCase(),
    timeoutMs: 8000,
    signal: AbortSignal.timeout(20000),
  };
  const runtime = await createOpenWrtDeviceRuntime(context, store, allowedHosts, fetcher);
  if (runtime.ok === false) {
    return { ok: false, reason: runtime.reason === 'host_not_allowed' ? 'host_not_allowed'
      : runtime.reason === 'not_found' || runtime.reason === 'scope_mismatch' || runtime.reason === 'invalid_secret'
        ? 'credential_unavailable' : 'device_not_ready' };
  }

  const health = await runtime.adapter.health(runtime.context);
  if (health.state !== 'online' || health.source !== 'live') {
    return { ok: true, state: health.state, checkedAt: health.checkedAt, latencyMs: health.latencyMs ?? null,
      deviceName: null, model: null, connectedClientCount: null, clientsRead: false, source: 'live' };
  }
  try {
    const [devices, clients] = await Promise.all([
      runtime.adapter.listDevices(runtime.context),
      runtime.adapter.listClients(runtime.context),
    ]);
    const device = devices[0];
    return {
      ok: true, state: 'online', checkedAt: health.checkedAt, latencyMs: health.latencyMs ?? null,
      deviceName: device?.name?.slice(0, 100) ?? null, model: device?.model?.slice(0, 120) ?? null,
      connectedClientCount: clients.filter((client) => client.connected && client.source === 'live').length,
      clientsRead: true, source: 'live',
    };
  } catch {
    return {
      ok: true, state: 'degraded', checkedAt: health.checkedAt, latencyMs: health.latencyMs ?? null,
      deviceName: null, model: null, connectedClientCount: null, clientsRead: false, source: 'live',
    };
  }
}
