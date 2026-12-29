import type { AdapterContext } from '../network/adapters/types.js';
import type { OpenWrtAdapterConfig } from '../network/adapters/openwrt.js';

export interface StoredOpenWrtCredential {
  organizationId: string;
  deviceId: string;
  vendor: 'openwrt';
  baseUrl: string;
  username: string;
  password: string;
}

/** Back this interface with a server-side secret manager, never browser data. */
export interface DeviceSecretStore {
  get(reference: string): Promise<StoredOpenWrtCredential | null>;
}

export type OpenWrtCredentialResolution =
  | { ok: true; config: OpenWrtAdapterConfig }
  | { ok: false; reason: 'missing_reference' | 'invalid_reference' | 'not_found' | 'scope_mismatch' | 'invalid_secret' };

/** Resolves a persisted reference against trusted tenant/device context. */
export function createOpenWrtCredentialResolver(store: DeviceSecretStore) {
  return async function resolveOpenWrtCredential(
    context: Pick<AdapterContext, 'credentialRef' | 'organizationId' | 'deviceId'>,
  ): Promise<OpenWrtCredentialResolution> {
    const reference = context.credentialRef;
    if (typeof reference !== 'string' || !reference.trim()) return { ok: false, reason: 'missing_reference' };
    if (reference.length > 160 || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/.test(reference)) {
      return { ok: false, reason: 'invalid_reference' };
    }
    let stored: StoredOpenWrtCredential | null;
    try { stored = await store.get(reference); } catch { return { ok: false, reason: 'not_found' }; }
    if (!stored) return { ok: false, reason: 'not_found' };
    if (stored.vendor !== 'openwrt' || stored.organizationId !== context.organizationId || stored.deviceId !== context.deviceId) {
      return { ok: false, reason: 'scope_mismatch' };
    }
    if (typeof stored.baseUrl !== 'string' || typeof stored.username !== 'string' || typeof stored.password !== 'string'
      || !stored.username.trim() || !stored.password || stored.username.length > 128 || stored.password.length > 256
      || /[\u0000-\u001f\u007f]/.test(stored.username) || /[\u0000-\u001f\u007f]/.test(stored.password)) {
      return { ok: false, reason: 'invalid_secret' };
    }
    let baseUrl: string;
    try {
      const url = new URL(stored.baseUrl);
      if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
        return { ok: false, reason: 'invalid_secret' };
      }
      baseUrl = url.origin;
    } catch { return { ok: false, reason: 'invalid_secret' }; }
    return { ok: true, config: { baseUrl, username: stored.username, password: stored.password } };
  };
}