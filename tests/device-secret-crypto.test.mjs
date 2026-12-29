import { describe, expect, test } from 'bun:test';
import { decryptDeviceSecret, encryptDeviceSecret } from '../src/server/device-secret-crypto.ts';
const binding = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  deviceId: '22222222-2222-4222-8222-222222222222',
  credentialRef: '33333333-3333-4333-8333-333333333333',
  vendor: 'openwrt',
};
const payload = { baseUrl: 'https://router.example/', username: 'router-admin', password: 'not-for-the-browser' };
const keyring = { activeVersion: 'v1', keys: { v1: Buffer.alloc(32, 7), v2: Buffer.alloc(32, 9) } };

describe('AES-256-GCM device credential vault primitives', () => {
  test('round-trips credentials without storing plaintext in the encrypted record', () => {
    const encrypted = encryptDeviceSecret(payload, binding, keyring);
    expect(encrypted.keyVersion).toBe('v1');
    expect(encrypted.ciphertext).not.toContain(payload.password);
    expect(decryptDeviceSecret(encrypted, binding, keyring)).toEqual({ ...payload, baseUrl: 'https://router.example', username: 'router-admin' });
  });
  test('uses a fresh nonce for every encryption', () => {
    expect(encryptDeviceSecret(payload, binding, keyring).nonce).not.toBe(encryptDeviceSecret(payload, binding, keyring).nonce);
  });
  test('rejects cross-tenant, cross-device, vendor and reference substitution', () => {
    const encrypted = encryptDeviceSecret(payload, binding, keyring);
    for (const changed of [
      { ...binding, organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
      { ...binding, deviceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
      { ...binding, credentialRef: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
      { ...binding, vendor: 'other' },
    ]) expect(() => decryptDeviceSecret(encrypted, changed, keyring)).toThrow('Unable to decrypt device credentials.');
  });
  test('rejects a wrong key and a modified authentication tag', () => {
    const encrypted = encryptDeviceSecret(payload, binding, keyring);
    expect(() => decryptDeviceSecret(encrypted, binding, { activeVersion: 'v1', keys: { v1: Buffer.alloc(32, 99) } })).toThrow();
    expect(() => decryptDeviceSecret({ ...encrypted, authTag: Buffer.alloc(16).toString('base64') }, binding, keyring)).toThrow();
  });
  test('supports key rotation while retaining old decryption keys', () => {
    const oldRecord = encryptDeviceSecret(payload, binding, { activeVersion: 'v1', keys: keyring.keys });
    const rotated = { activeVersion: 'v2', keys: keyring.keys };
    expect(decryptDeviceSecret(oldRecord, binding, rotated).password).toBe(payload.password);
    expect(encryptDeviceSecret(payload, binding, rotated).keyVersion).toBe('v2');
  });
  test('rejects invalid keys, weak endpoints and malformed credentials', () => {
    expect(() => encryptDeviceSecret(payload, binding, { activeVersion: 'v1', keys: { v1: Buffer.alloc(16) } })).toThrow();
    expect(() => encryptDeviceSecret({ ...payload, baseUrl: 'http://router.example' }, binding, keyring)).toThrow();
    expect(() => encryptDeviceSecret({ ...payload, baseUrl: 'https://user:pass@router.example' }, binding, keyring)).toThrow();
    expect(() => encryptDeviceSecret({ ...payload, password: 'bad\nsecret' }, binding, keyring)).toThrow();
    expect(() => encryptDeviceSecret(payload, { ...binding, deviceId: 'not-a-uuid' }, keyring)).toThrow();
  });
});
