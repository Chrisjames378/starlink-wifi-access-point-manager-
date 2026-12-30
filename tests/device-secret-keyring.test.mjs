import { describe, expect, test } from 'bun:test';
import { loadDeviceSecretKeyring } from '../src/server/device-secret-keyring.ts';

const key = Buffer.alloc(32, 4).toString('base64');
describe('server device-secret keyring configuration', () => {
  test('loads the active and previous 256-bit keys from server-only environment names', () => {
    const result = loadDeviceSecretKeyring({
      DEVICE_SECRET_ACTIVE_KEY_VERSION: 'v2',
      DEVICE_SECRET_KEY_V1: key,
      DEVICE_SECRET_KEY_V2: Buffer.alloc(32, 8).toString('base64'),
    });
    expect(result.activeVersion).toBe('v2');
    expect(result.keys.v1.byteLength).toBe(32);
    expect(result.keys.v2.byteLength).toBe(32);
  });
  test('fails closed when active key is missing or malformed', () => {
    expect(() => loadDeviceSecretKeyring({ DEVICE_SECRET_ACTIVE_KEY_VERSION: 'v1' })).toThrow();
    expect(() => loadDeviceSecretKeyring({ DEVICE_SECRET_ACTIVE_KEY_VERSION: 'v1', DEVICE_SECRET_KEY_V1: 'not-base64' })).toThrow();
    expect(() => loadDeviceSecretKeyring({ DEVICE_SECRET_ACTIVE_KEY_VERSION: 'v1', DEVICE_SECRET_KEY_V1: Buffer.alloc(16).toString('base64') })).toThrow();
  });
});
