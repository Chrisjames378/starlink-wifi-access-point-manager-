import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const VERSION = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_CIPHERTEXT_BYTES = 4096;

export interface DeviceSecretBinding {
  organizationId: string;
  deviceId: string;
  credentialRef: string;
  vendor: 'openwrt';
}
export interface OpenWrtSecretPayload { baseUrl: string; username: string; password: string; }
export interface DeviceSecretKeyring { activeVersion: string; keys: Readonly<Record<string, Uint8Array>>; }
export interface EncryptedDeviceSecret { keyVersion: string; ciphertext: string; nonce: string; authTag: string; }

function validateBinding(binding: DeviceSecretBinding): void {
  if (!UUID.test(binding.organizationId) || !UUID.test(binding.deviceId)
    || !UUID.test(binding.credentialRef) || binding.vendor !== 'openwrt') {
    throw new Error('Invalid device-secret binding.');
  }
}
function validatePayload(value: OpenWrtSecretPayload): OpenWrtSecretPayload {
  if (!value || typeof value !== 'object' || typeof value.baseUrl !== 'string'
    || typeof value.username !== 'string' || typeof value.password !== 'string') throw new Error('Invalid device-secret payload.');
  const username = value.username.trim();
  if (!username || username.length > 128 || !value.password || value.password.length > 256
    || /[\u0000-\u001f\u007f]/.test(username) || /[\u0000-\u001f\u007f]/.test(value.password)) {
    throw new Error('Invalid device-secret payload.');
  }
  let baseUrl: string;
  try {
    const url = new URL(value.baseUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('invalid');
    baseUrl = url.origin;
  } catch { throw new Error('Invalid device-secret payload.'); }
  return { baseUrl, username, password: value.password };
}
function keyFor(keyring: DeviceSecretKeyring, version: string): Buffer {
  if (!keyring || !VERSION.test(version)) throw new Error('Device-secret key is unavailable.');
  const raw = keyring.keys?.[version];
  if (!raw || raw.byteLength !== 32) throw new Error('Device-secret key is unavailable.');
  return Buffer.from(raw);
}
function aad(binding: DeviceSecretBinding): Buffer {
  validateBinding(binding);
  return Buffer.from(['skylink-device-secret-v1', binding.organizationId.toLowerCase(),
    binding.deviceId.toLowerCase(), binding.vendor, binding.credentialRef.toLowerCase()].join('|'), 'utf8');
}
function decodeBase64(value: string, expectedLength?: number): Buffer {
  if (typeof value !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('Invalid encrypted device-secret record.');
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.toString('base64') !== value || (expectedLength !== undefined && decoded.length !== expectedLength)) {
    throw new Error('Invalid encrypted device-secret record.');
  }
  return decoded;
}

/** Encrypts OpenWrt credentials with AES-256-GCM and tenant/device-bound AAD. */
export function encryptDeviceSecret(payload: OpenWrtSecretPayload, binding: DeviceSecretBinding, keyring: DeviceSecretKeyring): EncryptedDeviceSecret {
  const clean = validatePayload(payload);
  const version = keyring?.activeVersion;
  if (typeof version !== 'string' || !VERSION.test(version)) throw new Error('Device-secret key is unavailable.');
  const key = keyFor(keyring, version);
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad(binding));
  const ciphertext = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(clean), 'utf8')), cipher.final()]);
  if (ciphertext.length > MAX_CIPHERTEXT_BYTES) throw new Error('Device-secret payload is too large.');
  return { keyVersion: version, ciphertext: ciphertext.toString('base64'), nonce: nonce.toString('base64'), authTag: cipher.getAuthTag().toString('base64') };
}

/** Decrypts only when the exact tenant, device, vendor and credential reference match. */
export function decryptDeviceSecret(record: EncryptedDeviceSecret, binding: DeviceSecretBinding, keyring: DeviceSecretKeyring): OpenWrtSecretPayload {
  try {
    validateBinding(binding);
    if (!record || !VERSION.test(record.keyVersion)) throw new Error('invalid');
    const key = keyFor(keyring, record.keyVersion);
    const nonce = decodeBase64(record.nonce, 12);
    const authTag = decodeBase64(record.authTag, 16);
    const ciphertext = decodeBase64(record.ciphertext);
    if (!ciphertext.length || ciphertext.length > MAX_CIPHERTEXT_BYTES) throw new Error('invalid');
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAAD(aad(binding));
    decipher.setAuthTag(authTag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return validatePayload(JSON.parse(plaintext.toString('utf8')) as OpenWrtSecretPayload);
  } catch { throw new Error('Unable to decrypt device credentials.'); }
}
