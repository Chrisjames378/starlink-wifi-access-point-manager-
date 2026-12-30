import { describe, expect, test } from 'bun:test';
import { registerOrganizationDevice } from '../src/server/register-device.ts';

const organizationId = '11111111-1111-4111-8111-111111111111';
const siteId = '22222222-2222-4222-8222-222222222222';
const deviceId = '33333333-3333-4333-8333-333333333333';
const requestId = '44444444-4444-4444-8444-444444444444';
const config = { supabaseUrl: 'https://skylink-test.supabase.co', publishableKey: 'public-test', serviceRoleKey: 'server-only-test' };
const input = { organizationId, siteId, vendor: 'openwrt', displayName: 'Office router', model: 'GL-MT6000', management_mode: 'approved_control', capabilities: ['qos.write'] };
const session = (role) => ({ user: { id: '55555555-5555-4555-8555-555555555555', email: 'operator@example.test' }, memberships: [{ organizationId, role }] });

describe('atomic organization device registration', () => {
  test('calls the privileged RPC with validated safe defaults and returns its id', async () => {
    let request;
    const result = await registerOrganizationDevice(session('operator'), input, requestId, config, async (url, init) => {
      request = { url: String(url), init, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ device_id: deviceId, created: true }), { status: 200 });
    });
    expect(result).toEqual({ ok: true, deviceId, created: true });
    expect(request.url).toContain('/rpc/skylink_register_network_device');
    expect(request.init.cache).toBe('no-store');
    expect(request.init.redirect).toBe('error');
    expect(request.init.credentials).toBe('omit');
    expect(request.body.p_organization_id).toBe(organizationId);
    expect(request.body.p_actor_user_id).toBe(session('operator').user.id);
    expect(request.body.p_request_id).toBe(requestId);
    expect(request.body.p_model).toBe('GL-MT6000');
    expect(JSON.stringify(request.body)).not.toContain('approved_control');
    expect(JSON.stringify(request.body)).not.toContain('qos.write');
  });
  test('denies viewer and billing roles before database access', async () => {
    for (const role of ['viewer', 'billing']) {
      let called = false;
      expect(await registerOrganizationDevice(session(role), input, requestId, config, async () => { called = true; return new Response('{}'); }))
        .toEqual({ ok: false, reason: 'permission_denied' });
      expect(called).toBe(false);
    }
  });
  test('rejects malformed input and idempotency keys before database access', async () => {
    let called = false;
    expect(await registerOrganizationDevice(session('admin'), { ...input, siteId: 'bad' }, requestId, config, async () => { called = true; return new Response('{}'); }))
      .toEqual({ ok: false, reason: 'invalid_input' });
    expect(await registerOrganizationDevice(session('admin'), input, 'bad-key', config, async () => { called = true; return new Response('{}'); }))
      .toEqual({ ok: false, reason: 'invalid_input' });
    expect(called).toBe(false);
  });
  test('fails closed when privileged database configuration is missing', async () => {
    const result = await registerOrganizationDevice(session('admin'), input, requestId, { ...config, serviceRoleKey: '' }, async () => new Response('{}'));
    expect(result).toEqual({ ok: false, reason: 'not_configured' });
  });
  test('rejects unsafe Supabase URL components before sending credentials', async () => {
    let called = false;
    const result = await registerOrganizationDevice(session('admin'), input, requestId,
      { ...config, supabaseUrl: 'https://user:pass@skylink-test.supabase.co/?token=x' },
      async () => { called = true; return new Response('{}'); });
    expect(result).toEqual({ ok: false, reason: 'not_configured' });
    expect(called).toBe(false);
  });
  test('normalizes provider failures and malformed results', async () => {
    expect(await registerOrganizationDevice(session('admin'), input, requestId, config, async () => { throw new Error('provider secret'); }))
      .toEqual({ ok: false, reason: 'database_unavailable' });
    expect(await registerOrganizationDevice(session('admin'), input, requestId, config, async () => new Response('not-json')))
      .toEqual({ ok: false, reason: 'invalid_database_response' });
    expect(await registerOrganizationDevice(session('admin'), input, requestId, config, async () => new Response(JSON.stringify({ device_id: 'bad', created: true }))))
      .toEqual({ ok: false, reason: 'invalid_database_response' });
    expect(await registerOrganizationDevice(session('admin'), input, requestId, config, async () =>
      new Response(JSON.stringify({ message: 'registration_idempotency_key_reused' }), { status: 400 })))
      .toEqual({ ok: false, reason: 'idempotency_conflict' });
  });
});