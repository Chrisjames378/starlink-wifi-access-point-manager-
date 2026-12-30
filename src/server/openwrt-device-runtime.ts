import { createOpenWrtAdapter } from '../network/adapters/openwrt.js';
import type { AdapterContext, NetworkAdapter } from '../network/adapters/types.js';
import { createOpenWrtCredentialResolver, type DeviceSecretStore, type OpenWrtCredentialResolution } from './device-credentials.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export type OpenWrtRuntimeResult =
  | { ok: true; adapter: NetworkAdapter; context: AdapterContext }
  | { ok: false; reason: 'invalid_context' | 'missing_reference' | 'invalid_reference' | 'not_found' | 'scope_mismatch' | 'invalid_secret' | 'host_not_allowed' };

/** Exact-host allowlist is an additional egress guard; network-level egress controls remain required. */
export function isOpenWrtHostAllowed(baseUrl: string, allowedHosts: readonly string[]): boolean {
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== 'https:' || (url.port && url.port !== '443') || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return false;
    const host = url.hostname.toLowerCase();
    if (!HOSTNAME.test(host) || host.endsWith('.local') || host.endsWith('.internal')) return false;
    return allowedHosts.some((entry) => entry.trim().toLowerCase() === host);
  } catch { return false; }
}

/** Resolves an opaque tenant/device credential reference and constructs a read-only adapter. */
export async function createOpenWrtDeviceRuntime(
  context: AdapterContext,
  store: DeviceSecretStore,
  allowedHosts: readonly string[],
  fetcher: typeof fetch = fetch,
): Promise<OpenWrtRuntimeResult> {
  if (!UUID.test(context.organizationId) || !UUID.test(context.deviceId) || !UUID.test(context.siteId)
    || !Number.isInteger(context.timeoutMs) || context.timeoutMs < 250 || context.timeoutMs > 15000) {
    return { ok: false, reason: 'invalid_context' };
  }
  if (!context.credentialRef) return { ok: false, reason: 'missing_reference' };
  const resolver = createOpenWrtCredentialResolver(store);
  let resolution: OpenWrtCredentialResolution;
  try { resolution = await resolver(context); } catch { return { ok: false, reason: 'not_found' }; }
  if (resolution.ok === false) return { ok: false, reason: resolution.reason };
  if (!isOpenWrtHostAllowed(resolution.config.baseUrl, allowedHosts)) return { ok: false, reason: 'host_not_allowed' };
  try {
    const adapter = createOpenWrtAdapter({ ...resolution.config, fetcher });
    return { ok: true, adapter, context: { ...context } };
  } catch { return { ok: false, reason: 'invalid_secret' }; }
}
