import { randomUUID } from 'node:crypto';
import { encryptDeviceSecret, type DeviceSecretKeyring } from './device-secret-crypto.js';
import type { CustomerAuthConfig, CustomerSession } from './customer-auth.js';
import { hasOrganizationCapability } from './org-permissions.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export type StoreDeviceSecretOutcome =
  | { ok: true; credentialRef: string; rotated: boolean }
  | { ok: false; reason: 'permission_denied' | 'invalid_input' | 'not_configured' | 'device_not_found' | 'database_unavailable' | 'invalid_database_response' };

/** Encrypts and stores router credentials without returning plaintext to the caller. */
export async function storeOrganizationDeviceSecret(
  session: CustomerSession,
  organizationId: string,
  deviceId: string,
  input: unknown,
  keyring: DeviceSecretKeyring,
  config: Pick<CustomerAuthConfig, 'supabaseUrl' | 'serviceRoleKey'>,
  fetcher: typeof fetch = fetch,
): Promise<StoreDeviceSecretOutcome> {
  if (!UUID.test(organizationId) || !UUID.test(deviceId)
    || !input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, reason: 'invalid_input' };
  if (!hasOrganizationCapability(session, organizationId, 'network:manage')) return { ok: false, reason: 'permission_denied' };
  const body = input as Record<string, unknown>;
  if (typeof body.baseUrl !== 'string' || typeof body.username !== 'string' || typeof body.password !== 'string') {
    return { ok: false, reason: 'invalid_input' };
  }
  if (!config.supabaseUrl || !config.serviceRoleKey) return { ok: false, reason: 'not_configured' };
  let baseUrl: URL;
  try { baseUrl = new URL(config.supabaseUrl); } catch { return { ok: false, reason: 'not_configured' }; }
  if ((baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost')
    || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) return { ok: false, reason: 'not_configured' };

  const credentialRef = randomUUID();
  let encrypted: ReturnType<typeof encryptDeviceSecret>;
  try {
    encrypted = encryptDeviceSecret({
      baseUrl: body.baseUrl, username: body.username, password: body.password,
    }, { organizationId, deviceId, credentialRef, vendor: 'openwrt' }, keyring);
  } catch { return { ok: false, reason: 'invalid_input' }; }

  let response: Response;
  try {
    response = await fetcher(new URL('/rest/v1/rpc/skylink_store_device_secret', baseUrl).toString(), {
      method: 'POST',
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        p_organization_id: organizationId,
        p_device_id: deviceId,
        p_credential_ref: credentialRef,
        p_vendor: 'openwrt',
        p_key_version: encrypted.keyVersion,
        p_ciphertext: encrypted.ciphertext,
        p_nonce: encrypted.nonce,
        p_auth_tag: encrypted.authTag,
        p_actor_user_id: session.user.id,
      }),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
  } catch { return { ok: false, reason: 'database_unavailable' }; }
  if (!response.ok) {
    let message = '';
    try {
      const body: unknown = await response.json();
      if (body && typeof body === 'object' && !Array.isArray(body)
        && typeof (body as Record<string, unknown>).message === 'string') message = (body as Record<string, unknown>).message as string;
    } catch { /* Keep database details opaque. */ }
    if (message.includes('device_secret_permission_denied')) return { ok: false, reason: 'permission_denied' };
    if (message.includes('device_secret_device_not_found')) return { ok: false, reason: 'device_not_found' };
    return { ok: false, reason: 'database_unavailable' };
  }
  let result: unknown;
  try { result = await response.json(); } catch { return { ok: false, reason: 'invalid_database_response' }; }
  if (!result || typeof result !== 'object' || Array.isArray(result)) return { ok: false, reason: 'invalid_database_response' };
  const row = result as Record<string, unknown>;
  if (row.credential_ref !== credentialRef || typeof row.rotated !== 'boolean') {
    return { ok: false, reason: 'invalid_database_response' };
  }
  return { ok: true, credentialRef, rotated: row.rotated };
}
