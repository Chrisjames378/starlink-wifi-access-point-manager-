import { decryptDeviceSecret, type DeviceSecretKeyring, type EncryptedDeviceSecret } from './device-secret-crypto.js';
import type { DeviceSecretStore, StoredOpenWrtCredential } from './device-credentials.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIMEOUT_MS = 8000;

export interface EncryptedDeviceSecretStoreConfig {
  supabaseUrl?: string;
  serviceRoleKey?: string;
}

/** Server-only Supabase reader. It returns decrypted values only to trusted server code. */
export function createEncryptedDeviceSecretStore(
  config: EncryptedDeviceSecretStoreConfig,
  keyring: DeviceSecretKeyring,
  fetcher: typeof fetch = fetch,
): DeviceSecretStore {
  if (!config.supabaseUrl || !config.serviceRoleKey) throw new Error('Device-secret vault is not configured.');
  let baseUrl: URL;
  try { baseUrl = new URL(config.supabaseUrl); } catch { throw new Error('Device-secret vault is not configured.'); }
  if ((baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost')
    || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
    throw new Error('Device-secret vault is not configured.');
  }

  return {
    async get(reference: string): Promise<StoredOpenWrtCredential | null> {
      if (typeof reference !== 'string' || !UUID.test(reference)) return null;
      const url = new URL('/rest/v1/skylink_device_secrets', baseUrl);
      url.searchParams.set('id', `eq.${reference.toLowerCase()}`);
      url.searchParams.set('select', 'id,organization_id,device_id,vendor,key_version,ciphertext,nonce,auth_tag');
      url.searchParams.set('limit', '1');
      let response: Response;
      try {
        response = await fetcher(url.toString(), {
          method: 'GET',
          headers: {
            apikey: config.serviceRoleKey,
            Authorization: `Bearer ${config.serviceRoleKey}`,
            Accept: 'application/json',
          },
          cache: 'no-store',
          credentials: 'omit',
          redirect: 'error',
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch { throw new Error('Device-secret vault lookup failed.'); }
      if (!response.ok) throw new Error('Device-secret vault lookup failed.');
      let rows: unknown;
      try { rows = await response.json(); } catch { throw new Error('Device-secret vault response is invalid.'); }
      if (!Array.isArray(rows) || rows.length > 1) throw new Error('Device-secret vault response is invalid.');
      if (rows.length === 0) return null;
      const row = rows[0] as Record<string, unknown>;
      if (!row || typeof row !== 'object' || typeof row.id !== 'string' || row.id.toLowerCase() !== reference.toLowerCase()
        || typeof row.organization_id !== 'string' || !UUID.test(row.organization_id)
        || typeof row.device_id !== 'string' || !UUID.test(row.device_id)
        || row.vendor !== 'openwrt' || typeof row.key_version !== 'string'
        || typeof row.ciphertext !== 'string' || typeof row.nonce !== 'string' || typeof row.auth_tag !== 'string') {
        throw new Error('Device-secret vault response is invalid.');
      }
      const binding = {
        organizationId: row.organization_id,
        deviceId: row.device_id,
        credentialRef: row.id as string,
        vendor: 'openwrt' as const,
      };
      const secret = decryptDeviceSecret({
        keyVersion: row.key_version,
        ciphertext: row.ciphertext,
        nonce: row.nonce,
        authTag: row.auth_tag,
      } satisfies EncryptedDeviceSecret, binding, keyring);
      return {
        organizationId: binding.organizationId,
        deviceId: binding.deviceId,
        vendor: 'openwrt',
        ...secret,
      };
    },
  };
}
