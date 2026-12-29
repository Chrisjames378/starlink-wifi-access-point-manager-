import { describe, expect, test } from 'bun:test';
import { createEncryptedDeviceSecretStore } from '../src/server/encrypted-device-secret-store.ts';
import { encryptDeviceSecret } from '../src/server/device-secret-crypto.ts';

const binding = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  deviceId: '22222222-2222-4222-8222-222222222222',
  credentialRef: '33333333-3333-4333-8333-333333333333',
  vendor: 'openwrt',
};
const keyring = { activeVersion: 'v1', keys: { v1: Buffer.alloc(32, 5) } };
const payload = { baseUrl: 'https://router.example/', username: 'admin', password: 'server-only-password' };

describe('encrypted Supabase device secret store', () => {
  test('loads by opaque reference and decrypts only on the server', async () => {
    const encrypted = encryptDeviceSecret(payload, binding, keyring);
    let request;
    const store = createEncryptedDeviceSecretStore({
      supabaseUrl: 'https://project.supabase.co', serviceRoleKey: 'server-service-role',
    }, keyring, async (url, init) => {
      request = { url: String(url), init };
      return Response.json([{
        id: binding.credentialRef, organization_id: binding.organizationId, device_id: binding.deviceId,
        vendor: 'openwrt', key_version: encrypted.keyVersion, ciphertext: encrypted.ciphertext, nonce: encrypted.nonce, auth_tag: encrypted.authTag,
      }]);
    });
    const result = await store.get(binding.credentialRef);
    expect(result).toEqual({
      organizationId: binding.organizationId, deviceId: binding.deviceId, vendor: 'openwrt',
      baseUrl: 'https://router.example', username: 'admin', password: 'server-only-password',
    });
    expect(request.url).toContain('id=eq.');
    expect(request.init.cache).toBe('no-store');
    expect(request.init.credentials).toBe('omit');
    expect(new Headers(request.init.headers).get('Authorization')).toBe('Bearer server-service-role');
  });

  test('returns null for unknown references and rejects invalid reference before network access', async () => {
    let calls = 0;
    const store = createEncryptedDeviceSecretStore({ supabaseUrl: 'https://project.supabase.co', serviceRoleKey: 'secret' },
      keyring, async () => { calls += 1; return Response.json([]); });
    expect(await store.get('not-a-uuid')).toBeNull();
    expect(await store.get(binding.credentialRef)).toBeNull();
    expect(calls).toBe(1);
  });

  test('rejects a database row whose tenant/device metadata no longer authenticates', async () => {
    const encrypted = encryptDeviceSecret(payload, binding, keyring);
    const store = createEncryptedDeviceSecretStore({ supabaseUrl: 'https://project.supabase.co', serviceRoleKey: 'secret' },
      keyring, async () => Response.json([{
        id: binding.credentialRef, organization_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        device_id: binding.deviceId, vendor: 'openwrt', key_version: encrypted.keyVersion, ciphertext: encrypted.ciphertext, nonce: encrypted.nonce, auth_tag: encrypted.authTag,
      }]));
    await expect(store.get(binding.credentialRef)).rejects.toThrow();
  });

  test('rejects unsafe Supabase origins and hides provider error details', async () => {
    expect(() => createEncryptedDeviceSecretStore({ supabaseUrl: 'http://project.supabase.co', serviceRoleKey: 'secret' }, keyring)).toThrow();
    const store = createEncryptedDeviceSecretStore({ supabaseUrl: 'https://project.supabase.co', serviceRoleKey: 'secret' },
      keyring, async () => new Response('provider internals', { status: 500 }));
    await expect(store.get(binding.credentialRef)).rejects.toThrow('Device-secret vault lookup failed.');
  });
});
