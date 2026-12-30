import type { DeviceSecretKeyring } from './device-secret-crypto.js';

const VERSION = /^[A-Za-z0-9_-]{1,32}$/;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Loads versioned AES-256 keys from server environment variables only. */
export function loadDeviceSecretKeyring(env: Record<string, string | undefined> = process.env): DeviceSecretKeyring {
  const activeVersionInput = env.DEVICE_SECRET_ACTIVE_KEY_VERSION;
  if (!activeVersionInput || !VERSION.test(activeVersionInput)) throw new Error('Device-secret vault is not configured.');
  const activeVersion = activeVersionInput.toLowerCase();
  const keys: Record<string, Uint8Array> = {};
  for (const [name, encoded] of Object.entries(env)) {
    const match = /^DEVICE_SECRET_KEY_([A-Za-z0-9_-]{1,32})$/.exec(name);
    if (!match || encoded === undefined || encoded === '') continue;
    if (!BASE64.test(encoded)) throw new Error('Device-secret vault key configuration is invalid.');
    const decoded = Buffer.from(encoded, 'base64');
    if (decoded.toString('base64') !== encoded || decoded.length !== 32) {
      throw new Error('Device-secret vault key configuration is invalid.');
    }
    keys[match[1].toLowerCase()] = decoded;
  }
  if (!keys[activeVersion]) throw new Error('Device-secret vault active key is unavailable.');
  return { activeVersion, keys };
}
