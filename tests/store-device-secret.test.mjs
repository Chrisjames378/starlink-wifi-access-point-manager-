import { describe, expect, test } from 'bun:test';
import { storeOrganizationDeviceSecret } from '../src/server/store-device-secret.ts';
const organizationId = '11111111-1111-4111-8111-111111111111';
const deviceId = '22222222-2222-4222-8222-222222222222';
const session = {
  user: { id: '33333333-3333-4333-8333-333333333333', email: 'owner@example.com' },
  memberships: [{ organizationId, role: 'owner' }],
};
const keyring = { activeVersion: 'v1', keys: { v1: Buffer.alloc(32, 6) } };
const config = { supabaseUrl: 'https://project.supabase.co', serviceRoleKey: 'server-only-service-key' };
const payload = { baseUrl: 'https://router.example/', username: 'admin', password: 'never-return-this' };

describe('organization device credential storage service', () => {
  test('encrypts before calling the server-only storage RPC and returns only an opaque reference', async () => {
    let request;
    const result = await storeOrganizationDeviceSecret(session, organizationId, deviceId, payload, keyring, config,
      async (url, init) => {
        request = { url: String(url), init, body: JSON.parse(init.body) };
        return Response.json({ credential_ref: request.body.p_credential_ref, rotated: false });
      });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.credentialRef).toBe(request.body.p_credential_ref);
    expect(request.url).toBe('https://project.supabase.co/rest/v1/rpc/skylink_store_device_secret');
    expect(request.init.cache).toBe('no-store');
    expect(request.init.credentials).toBe('omit');
    expect(request.body.p_ciphertext).not.toContain(payload.password);
    expect(request.body.p_username).toBeUndefined();
    expect(request.body.p_password).toBeUndefined();
  });

  test('requires tenant network management capability and validates input before network access', async () => {
    let calls = 0;
    const fetcher = async () => { calls += 1; return Response.json({}); };
    const viewer = { ...session, memberships: [{ organizationId, role: 'viewer' }] };
    expect(await storeOrganizationDeviceSecret(viewer, organizationId, deviceId, payload, keyring, config, fetcher))
      .toEqual({ ok: false, reason: 'permission_denied' });
    expect(await storeOrganizationDeviceSecret(session, organizationId, deviceId, { ...payload, baseUrl: 'http://router.local' }, keyring, config, fetcher))
      .toEqual({ ok: false, reason: 'invalid_input' });
    expect(calls).toBe(0);
  });

  test('maps missing devices and database failures without exposing provider detail', async () => {
    const missing = await storeOrganizationDeviceSecret(session, organizationId, deviceId, payload, keyring, config,
      async () => new Response(JSON.stringify({ message: 'device_secret_device_not_found' }), { status: 404 }));
    expect(missing).toEqual({ ok: false, reason: 'device_not_found' });
    const failed = await storeOrganizationDeviceSecret(session, organizationId, deviceId, payload, keyring, config,
      async () => new Response('sensitive provider internals', { status: 500 }));
    expect(failed).toEqual({ ok: false, reason: 'database_unavailable' });
  });

  test('fails closed when the vault key or database configuration is unavailable', async () => {
    expect(await storeOrganizationDeviceSecret(session, organizationId, deviceId, payload,
      { activeVersion: 'v1', keys: {} }, config)).toEqual({ ok: false, reason: 'invalid_input' });
    expect(await storeOrganizationDeviceSecret(session, organizationId, deviceId, payload,
      keyring, { supabaseUrl: '', serviceRoleKey: '' })).toEqual({ ok: false, reason: 'not_configured' });
  });
});
