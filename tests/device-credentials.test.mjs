import { describe, expect, test } from 'bun:test';
import { createOpenWrtCredentialResolver } from '../src/server/device-credentials.ts';

const context = { credentialRef: 'secret://skylink/org-1/router-1', organizationId: 'org-1', deviceId: 'router-1' };
const credential = { organizationId: 'org-1', deviceId: 'router-1', vendor: 'openwrt', baseUrl: 'https://router.example/', username: 'router-admin', password: 'server-only-password' };

describe('server-side OpenWrt credential resolution', () => {
  test('resolves a reference into server-only adapter config', async () => {
    let requestedReference;
    const resolve = createOpenWrtCredentialResolver({ get: async (reference) => { requestedReference = reference; return credential; } });
    expect(await resolve(context)).toEqual({ ok: true, config: { baseUrl: 'https://router.example', username: 'router-admin', password: 'server-only-password' } });
    expect(requestedReference).toBe(context.credentialRef);
  });
  test('fails closed for missing, malformed and unknown references', async () => {
    const resolve = createOpenWrtCredentialResolver({ get: async () => null });
    expect(await resolve({ ...context, credentialRef: undefined })).toEqual({ ok: false, reason: 'missing_reference' });
    expect(await resolve({ ...context, credentialRef: '../secrets' })).toEqual({ ok: false, reason: 'invalid_reference' });
    expect(await resolve(context)).toEqual({ ok: false, reason: 'not_found' });
  });
  test('prevents cross-tenant and cross-device credential substitution', async () => {
    const resolve = createOpenWrtCredentialResolver({ get: async () => ({ ...credential, organizationId: 'other-org' }) });
    expect(await resolve(context)).toEqual({ ok: false, reason: 'scope_mismatch' });
  });
  test('rejects insecure endpoints and invalid secret values', async () => {
    const insecure = createOpenWrtCredentialResolver({ get: async () => ({ ...credential, baseUrl: 'http://router.example/' }) });
    expect(await insecure(context)).toEqual({ ok: false, reason: 'invalid_secret' });
    const malformed = createOpenWrtCredentialResolver({ get: async () => ({ ...credential, password: 'bad\nsecret' }) });
    expect(await malformed(context)).toEqual({ ok: false, reason: 'invalid_secret' });
  });
  test('does not leak secret-store exceptions', async () => {
    const resolve = createOpenWrtCredentialResolver({ get: async () => { throw new Error('secret-store internals'); } });
    expect(await resolve(context)).toEqual({ ok: false, reason: 'not_found' });
  });
});