import { describe, expect, test } from 'bun:test';
import { createSkyLinkApi } from '../src/client/skylink-api.js';

const organizationId = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';

describe('SkyLink browser API client', () => {
  test('sends bearer token without persisting it or sending cookies', async () => {
    let request;
    const api = createSkyLinkApi({
      baseUrl: 'https://skylink.example/',
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(JSON.stringify({ user: { id: '8b4e2d17-7f39-4d80-9e11-4c9b3f2a1d60', email: null }, memberships: [] }), { status: 200 });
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
        return new Response(JSON.stringify({ organizationId, sites: [], devices: [], clients: [], source: 'supabase' }), { status: 200 });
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
    });
  });

  test('customer sign-in posts credentials without cookies and validates the returned session', async () => {
    let request;
    const api = createSkyLinkApi({
      baseUrl: 'https://skylink.example',
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(JSON.stringify({
          accessToken: 'a'.repeat(40), refreshToken: 'r'.repeat(40), expiresIn: 3600,
          tokenType: 'bearer', user: { id: '8b4e2d17-7f39-4d80-9e11-4c9b3f2a1d60', email: 'customer@example.com' },
        }), { status: 200 });
      },
    });
    const result = await api.signInCustomer(' Customer@Example.com ', 'strong-password');
    expect(request.url).toBe('https://skylink.example/api/auth/sign-in');
    expect(request.init.method).toBe('POST');
    expect(request.init.credentials).toBe('omit');
    expect(request.init.cache).toBe('no-store');
    expect(JSON.parse(request.init.body).email).toBe('customer@example.com');
    expect(result.tokenType).toBe('bearer');
  });

  test('maps sign-in throttling and rejects invalid sign-in response payloads', async () => {
    const throttled = createSkyLinkApi({ fetcher: async () => new Response('{}', { status: 429 }) });
    await expect(throttled.signInCustomer('customer@example.com', 'strong-password')).rejects.toMatchObject({
      name: 'SkyLinkApiError', status: 429,
    });
    const malformed = createSkyLinkApi({ fetcher: async () => new Response(JSON.stringify({ accessToken: 'x' }), { status: 200 }) });
    await expect(malformed.signInCustomer('customer@example.com', 'strong-password')).rejects.toMatchObject({
      name: 'SkyLinkApiError', status: 502,
    });
  });


  test('refreshes a session without cookies and validates rotated tokens', async () => {
    let request;
    const api = createSkyLinkApi({
      baseUrl: 'https://skylink.example',
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(JSON.stringify({
          accessToken: 'n'.repeat(40), refreshToken: 'z'.repeat(40), expiresIn: 1800,
          tokenType: 'bearer', user: { id: '8b4e2d17-7f39-4d80-9e11-4c9b3f2a1d60', email: 'customer@example.com' },
        }), { status: 200 });
      },
    });
    const next = await api.refreshCustomerSession('r'.repeat(40));
    expect(request.url).toBe('https://skylink.example/api/auth/refresh');
    expect(request.init.credentials).toBe('omit');
    expect(request.init.cache).toBe('no-store');
    expect(JSON.parse(request.init.body).refreshToken).toBe('r'.repeat(40));
    expect(next.refreshToken).toBe('z'.repeat(40));
  });

  test('calls server-side sign-out with bearer authorization', async () => {
    let request;
    const api = createSkyLinkApi({
      baseUrl: 'https://skylink.example',
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(null, { status: 204 });
      },
    });
    await api.signOutCustomer('a'.repeat(40));
    expect(request.url).toBe('https://skylink.example/api/auth/sign-out');
    expect(request.init.method).toBe('POST');
    expect(new Headers(request.init.headers).get('Authorization')).toBe(`Bearer ${'a'.repeat(40)}`);
  });


  test('requests password recovery without cookies and normalizes the email', async () => {
    let request;
    const api = createSkyLinkApi({
      baseUrl: 'https://skylink.example',
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(JSON.stringify({ message: 'If an account exists, instructions will be sent.' }), { status: 202 });
      },
    });
    await api.requestPasswordRecovery(' Customer@Example.com ');
    expect(request.url).toBe('https://skylink.example/api/auth/recover');
    expect(request.init.method).toBe('POST');
    expect(request.init.credentials).toBe('omit');
    expect(request.init.cache).toBe('no-store');
    expect(JSON.parse(request.init.body)).toEqual({ email: 'customer@example.com' });
  });


  test('sends password reset with bearer token and no cookies', async () => {
    let request;
    const api = createSkyLinkApi({
      baseUrl: 'https://skylink.example',
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(null, { status: 204 });
      },
    });
    await api.resetCustomerPassword('a'.repeat(40), 'new-secure-password');
    expect(request.url).toBe('https://skylink.example/api/auth/reset-password');
    expect(request.init.method).toBe('POST');
    expect(request.init.credentials).toBe('omit');
    expect(request.init.cache).toBe('no-store');
    expect(new Headers(request.init.headers).get('Authorization')).toBe(`Bearer ${'a'.repeat(40)}`);
    expect(JSON.parse(request.init.body)).toEqual({ newPassword: 'new-secure-password' });
  });


  test('loads validated tenant client traffic analytics through the bearer API', async () => {
    let request;
    const api = createSkyLinkApi({
      baseUrl: 'https://skylink.example',
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(JSON.stringify({
          organizationId, source: 'supabase', traffic: [{
            clientId: '8b4e2d17-7f39-4d80-9e11-4c9b3f2a1d60', samples: 2,
            latestObservedAt: '2026-01-01T00:00:10.000Z', receivedBytes: 100,
            sentBytes: 200, receiveBytesPerSecond: 10, sendBytesPerSecond: 20,
            intervalSeconds: 10, counterResets: 0, hourlyTrend: [{ hour: '2026-01-01T00:00:00.000Z', receivedBytes: 100, sentBytes: 200, intervals: 1 }], source: 'live',
          }],
        }), { status: 200 });
      },
    });
    const result = await api.getClientTraffic(organizationId, 'valid-token');
    expect(request.url).toBe(`https://skylink.example/api/org/${organizationId}/network/traffic`);
    expect(new Headers(request.init.headers).get('Authorization')).toBe('Bearer valid-token');
    expect(request.init.cache).toBe('no-store');
    expect(result[0].receiveBytesPerSecond).toBe(10);
  });

  test('rejects simulated or malformed traffic analytics responses', async () => {
    const api = createSkyLinkApi({ fetcher: async () => new Response(JSON.stringify({
      organizationId, source: 'supabase', traffic: [{
        clientId: '8b4e2d17-7f39-4d80-9e11-4c9b3f2a1d60', samples: 2,
        latestObservedAt: '2026-01-01T00:00:10.000Z', receivedBytes: 100,
        sentBytes: 200, receiveBytesPerSecond: 10, sendBytesPerSecond: 20,
        intervalSeconds: 10, counterResets: 0, source: 'simulated',
      }],
    }), { status: 200 }) });
    await expect(api.getClientTraffic(organizationId, 'valid-token')).rejects.toMatchObject({ status: 502 });
  });

});
  test('registers a read-only device with a bearer token and idempotency key', async () => {
    let request;
    const api = createSkyLinkApi({
      baseUrl: 'https://skylink.example',
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(JSON.stringify({ deviceId: '33333333-3333-4333-8333-333333333333', created: true, managementMode: 'read_only', connectionState: 'unconfigured' }), { status: 201 });
      },
    });
    const result = await api.registerNetworkDevice(organizationId, 'valid-token', { siteId: '22222222-2222-4222-8222-222222222222', vendor: 'openwrt', displayName: 'Office router', model: 'GL-MT6000' });
    expect(result).toEqual({ deviceId: '33333333-3333-4333-8333-333333333333', created: true });
    expect(request.url).toBe(`https://skylink.example/api/org/${organizationId}/network/devices`);
    expect(request.init.method).toBe('POST');
    expect(request.init.credentials).toBe('omit');
    expect(request.init.cache).toBe('no-store');
    expect(new Headers(request.init.headers).get('Authorization')).toBe('Bearer valid-token');
    expect(new Headers(request.init.headers).get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/i);
    expect(JSON.parse(request.init.body)).toEqual({ siteId: '22222222-2222-4222-8222-222222222222', vendor: 'openwrt', displayName: 'Office router', model: 'GL-MT6000' });
  });

  test('rejects invalid device input before network access and maps permission/conflict failures', async () => {
    let calls = 0;
    const invalid = createSkyLinkApi({ fetcher: async () => { calls += 1; return new Response('{}'); } });
    await expect(invalid.registerNetworkDevice(organizationId, 'valid-token', { siteId: 'bad', vendor: 'openwrt', displayName: 'Router' })).rejects.toMatchObject({ status: 400 });
    await expect(invalid.registerNetworkDevice(organizationId, 'valid-token', { siteId: '22222222-2222-4222-8222-222222222222', vendor: 'openwrt', displayName: 'Router\\n' })).rejects.toMatchObject({ status: 400 });
    expect(calls).toBe(0);
    const denied = createSkyLinkApi({ fetcher: async () => new Response('{}', { status: 403 }) });
    await expect(denied.registerNetworkDevice(organizationId, 'valid-token', { siteId: '22222222-2222-4222-8222-222222222222', vendor: 'openwrt', displayName: 'Router' })).rejects.toMatchObject({ status: 403, message: 'Your organization role cannot register network devices.' });
    const conflict = createSkyLinkApi({ fetcher: async () => new Response('{}', { status: 409 }) });
    await expect(conflict.registerNetworkDevice(organizationId, 'valid-token', { siteId: '22222222-2222-4222-8222-222222222222', vendor: 'openwrt', displayName: 'Router' })).rejects.toMatchObject({ status: 409 });
  });

