import { describe, expect, test } from 'bun:test';
import { createOpenWrtDeviceRuntime, isOpenWrtHostAllowed } from '../src/server/openwrt-device-runtime.ts';

const context = {
  organizationId: '11111111-1111-4111-8111-111111111111',
  deviceId: '22222222-2222-4222-8222-222222222222',
  siteId: '44444444-4444-4444-8444-444444444444',
  credentialRef: '33333333-3333-4333-8333-333333333333',
  timeoutMs: 8000,
};
const credential = {
  organizationId: context.organizationId, deviceId: context.deviceId, vendor: 'openwrt' as const,
  baseUrl: 'https://router.example', username: 'admin', password: 'server-secret',
};
describe('tenant-scoped OpenWrt runtime factory', () => {
  test('allows only explicitly listed HTTPS hostnames', () => {
    expect(isOpenWrtHostAllowed('https://router.example/', ['router.example'])).toBe(true);
    expect(isOpenWrtHostAllowed('https://router.example/', ['other.example'])).toBe(false);
    expect(isOpenWrtHostAllowed('http://router.example/', ['router.example'])).toBe(false);
    expect(isOpenWrtHostAllowed('https://127.0.0.1/', ['127.0.0.1'])).toBe(false);
    expect(isOpenWrtHostAllowed('https://router.local/', ['router.local'])).toBe(false);
    expect(isOpenWrtHostAllowed('https://router.example:8443/', ['router.example'])).toBe(false);
    expect(isOpenWrtHostAllowed('https://router.example/path', ['router.example'])).toBe(false);
  });
  test('resolves scoped credentials without making a router request', async () => {
    let calls = 0;
    const store = { get: async () => { calls += 1; return credential; } };
    const result = await createOpenWrtDeviceRuntime(context, store, ['router.example'], async () => {
      throw new Error('router must not be contacted by factory');
    });
    expect(result.ok).toBe(true);
    expect(calls).toBe(1);
  });
  test('rejects cross-tenant, missing and unapproved credentials', async () => {
    const wrong = { ...credential, organizationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' };
    const result = await createOpenWrtDeviceRuntime(context, { get: async () => wrong }, ['router.example']);
    expect(result).toEqual({ ok: false, reason: 'scope_mismatch' });
    const absent = await createOpenWrtDeviceRuntime({ ...context, credentialRef: undefined }, { get: async () => null }, ['router.example']);
    expect(absent).toEqual({ ok: false, reason: 'missing_reference' });
    const blocked = await createOpenWrtDeviceRuntime(context, { get: async () => credential }, []);
    expect(blocked).toEqual({ ok: false, reason: 'host_not_allowed' });
  });
});
