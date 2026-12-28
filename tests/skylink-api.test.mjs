import { describe, expect, test } from 'bun:test';
import { createSkyLinkApi, SkyLinkApiError } from '../src/client/skylink-api.js';

const organizationId = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';

describe('SkyLink browser API client', () => {
  test('sends bearer token without persisting it or sending cookies', async () => {
    let request;
    const api = createSkyLinkApi({
      baseUrl: 'https://skylink.example/',
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(JSON.stringify({ user: { id: 'user-id', email: null }, memberships: [] }), { status: 200 });
      },
    });
    await api.getCustomerSession('short-lived-access-token');
    expect(request.url).toBe('https://skylink.example/api/auth/session');
    expect(new Headers(request.init.headers).get('Authorization')).toBe('Bearer short-lived-access-token');
    expect(request.init.credentials).toBe('omit');
    expect(request.init.cache).toBe('no-store');
  });

  test('requests tenant network overview through the authenticated endpoint', async () => {
    let requestedUrl = '';
    const api = createSkyLinkApi({
      fetcher: async (url) => {
        requestedUrl = String(url);
        return new Response(JSON.stringify({ organizationId, sites: [], devices: [], source: 'supabase' }), { status: 200 });
      },
    });
    const result = await api.getNetworkOverview(organizationId.toUpperCase(), 'valid-token');
    expect(requestedUrl).toBe(`/api/org/${organizationId}/network/overview`);
    expect(result.source).toBe('supabase');
  });

  test('rejects malformed tenant IDs and access tokens before network calls', async () => {
    let calls = 0;
    const api = createSkyLinkApi({ fetcher: async () => { calls += 1; return new Response('{}'); } });
    await expect(api.getNetworkOverview('not-a-uuid', 'valid-token')).rejects.toThrow('valid organization ID');
    await expect(api.getCustomerSession('token with spaces')).rejects.toThrow('valid customer access token');
    expect(calls).toBe(0);
  });

  test('maps authorization failures to safe user-facing errors', async () => {
    const api = createSkyLinkApi({ fetcher: async () => new Response('{}', { status: 403 }) });
    await expect(api.getOrganizationAccess(organizationId, 'valid-token')).rejects.toMatchObject({
      name: 'SkyLinkApiError',
      status: 403,
      message: 'Your account does not have permission to view this network.',
    } satisfies Partial<SkyLinkApiError>);
  });
});
