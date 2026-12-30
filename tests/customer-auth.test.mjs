import { describe, expect, test } from 'bun:test';
import { readBearerToken, resolveCustomerSession, signInCustomerWithPassword, refreshCustomerSession, revokeCustomerSession, requestCustomerPasswordRecovery, updateCustomerPassword } from '../src/server/customer-auth.js';

const config = {
  supabaseUrl: 'https://example.supabase.co',
  publishableKey: 'sb_publishable_test',
  serviceRoleKey: 'server-only-test-key',
};
const userId = '2f1c9a42-51a0-4a70-9d62-2c6b48e0e8b1';
const organizationId = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';

describe('SkyLink customer session resolver', () => {
  test('parses only a single bearer token', () => {
    expect(readBearerToken('Bearer access-token')).toBe('access-token');
    expect(readBearerToken(undefined)).toBeNull();
    expect(readBearerToken('Basic access-token')).toBeNull();
    expect(readBearerToken('Bearer  access-token')).toBeNull();
  });

  test('validates the access token, filters malformed memberships and deduplicates tenant IDs', async () => {
    const calls = [];
    const fetcher = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({ url: String(input), headers });
      if (String(input).endsWith('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: userId, email: 'guest@example.com', app_metadata: { role: 'service_role' } }), { status: 200 });
      }
      return new Response(JSON.stringify([
        { organization_id: organizationId, role: 'viewer', secret: 'discard' },
        { organization_id: organizationId.toUpperCase(), role: 'admin' },
        { organization_id: 'not-a-uuid', role: 'owner' },
        { organization_id: '4f1c9a42-51a0-4a70-9d62-2c6b48e0e8b3', role: 'unknown' },
      ]), { status: 200 });
    };

    const result = await resolveCustomerSession('valid-access-token', config, fetcher);
    expect(result).toEqual({
      user: { id: userId, email: 'guest@example.com' },
      memberships: [{ organizationId, role: 'viewer' }],
    });
    expect(calls).toHaveLength(2);
    expect(calls[0].headers.get('Authorization')).toBe('Bearer valid-access-token');
    expect(calls[1].headers.get('Authorization')).toBe('Bearer server-only-test-key');
    expect(calls[1].url).toContain('user_id=eq.');
  });

  test('rejects invalid sessions without querying memberships', async () => {
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return new Response('{}', { status: 401 });
    };
    expect(await resolveCustomerSession('expired-token', config, fetcher)).toBeNull();
    expect(calls).toBe(1);
  });

  test('fails closed when configuration is missing or token is malformed', async () => {
    await expect(resolveCustomerSession('token', { ...config, serviceRoleKey: '' }, async () => new Response('{}')))
      .rejects.toThrow('customer_auth_not_configured');
    await expect(resolveCustomerSession('token with spaces', config, async () => new Response('{}')))
      .resolves.toBeNull();
  });

  test('signs in with the publishable key and returns only validated session fields', async () => {
    let request;
    const fetcher = async (url, init) => {
      request = { url: String(url), init };
      return new Response(JSON.stringify({
        access_token: 'a'.repeat(40), refresh_token: 'r'.repeat(40), expires_in: 3600,
        token_type: 'bearer', user: { id: userId, email: 'customer@example.com', app_metadata: { role: 'service_role' } },
      }), { status: 200 });
    };
    const result = await signInCustomerWithPassword(' Customer@Example.com ', 'strong-password', config, fetcher);
    expect(request.url).toBe('https://example.supabase.co/auth/v1/token?grant_type=password');
    expect(new Headers(request.init.headers).get('apikey')).toBe(config.publishableKey);
    expect(new Headers(request.init.headers).get('Authorization')).toBeNull();
    expect(JSON.parse(request.init.body)).toEqual({ email: 'customer@example.com', password: 'strong-password' });
    expect(result).toEqual({
      accessToken: 'a'.repeat(40), refreshToken: 'r'.repeat(40), expiresIn: 3600,
      tokenType: 'bearer', user: { id: userId, email: 'customer@example.com' },
    });
  });

  test('normalizes invalid credentials and rejects malformed provider sessions', async () => {
    await expect(signInCustomerWithPassword('customer@example.com', 'strong-password', config,
      async () => new Response('{}', { status: 400 }))).rejects.toThrow('customer_auth_invalid_credentials');
    await expect(signInCustomerWithPassword('customer@example.com', 'strong-password', config,
      async () => new Response(JSON.stringify({ access_token: 'short' }), { status: 200 }))).rejects.toThrow('customer_auth_invalid_provider_response');
  });

  test('rejects invalid sign-in input before calling Supabase', async () => {
    let calls = 0;
    await expect(signInCustomerWithPassword('not-an-email', 'short', config, async () => {
      calls += 1; return new Response('{}');
    })).rejects.toThrow('customer_auth_invalid_input');
    expect(calls).toBe(0);
  });


  test('rotates a refresh token using Supabase and validates the replacement session', async () => {
    let request;
    const fetcher = async (url, init) => {
      request = { url: String(url), init };
      return new Response(JSON.stringify({
        access_token: 'n'.repeat(40), refresh_token: 'z'.repeat(40), expires_in: 1800,
        token_type: 'bearer', user: { id: userId, email: 'customer@example.com' },
      }), { status: 200 });
    };
    const result = await refreshCustomerSession('r'.repeat(40), config, fetcher);
    expect(request.url).toBe('https://example.supabase.co/auth/v1/token?grant_type=refresh_token');
    expect(JSON.parse(request.init.body)).toEqual({ refresh_token: 'r'.repeat(40) });
    expect(new Headers(request.init.headers).get('apikey')).toBe(config.publishableKey);
    expect(result.accessToken).toBe('n'.repeat(40));
    expect(result.refreshToken).toBe('z'.repeat(40));
  });

  test('rejects expired refresh tokens and malformed refresh credentials', async () => {
    await expect(refreshCustomerSession('r'.repeat(40), config,
      async () => new Response('{}', { status: 400 }))).rejects.toThrow('customer_auth_invalid_refresh_token');
    await expect(refreshCustomerSession('bad token', config,
      async () => new Response('{}', { status: 200 }))).rejects.toThrow('customer_auth_invalid_refresh_token');
  });

  test('revokes a customer session through the Supabase logout endpoint', async () => {
    let request;
    await revokeCustomerSession('a'.repeat(40), config, async (url, init) => {
      request = { url: String(url), init };
      return new Response(null, { status: 204 });
    });
    expect(request.url).toBe('https://example.supabase.co/auth/v1/logout');
    expect(request.init.method).toBe('POST');
    expect(new Headers(request.init.headers).get('Authorization')).toBe(`Bearer ${'a'.repeat(40)}`);
  });


  test('requests password recovery with normalized email and an allow-listed HTTPS redirect', async () => {
    let request;
    await requestCustomerPasswordRecovery(' Customer@Example.com ', 'https://skylink.example/reset-password', config, async (url, init) => {
      request = { url: String(url), init };
      return new Response('{}', { status: 200 });
    });
    expect(request.url).toContain('/auth/v1/recover?redirect_to=');
    expect(decodeURIComponent(request.url.split('redirect_to=')[1])).toBe('https://skylink.example/reset-password');
    expect(JSON.parse(request.init.body)).toEqual({ email: 'customer@example.com' });
    expect(new Headers(request.init.headers).get('apikey')).toBe(config.publishableKey);
  });

  test('rejects unsafe password recovery redirect URLs and malformed email', async () => {
    await expect(requestCustomerPasswordRecovery('not-an-email', 'https://skylink.example/reset', config,
      async () => new Response('{}'))).rejects.toThrow('customer_auth_invalid_input');
    await expect(requestCustomerPasswordRecovery('customer@example.com', 'javascript:alert(1)', config,
      async () => new Response('{}'))).rejects.toThrow('invalid_customer_recovery_config');
  });


  test('updates password using the recovery access token without service-role credentials', async () => {
    let request;
    await updateCustomerPassword('a'.repeat(40), 'new-secure-password', config, async (url, init) => {
      request = { url: String(url), init };
      return new Response(JSON.stringify({ id: userId }), { status: 200 });
    });
    expect(request.url).toBe('https://example.supabase.co/auth/v1/user');
    expect(request.init.method).toBe('PUT');
    expect(JSON.parse(request.init.body)).toEqual({ password: 'new-secure-password' });
    expect(new Headers(request.init.headers).get('apikey')).toBe(config.publishableKey);
    expect(new Headers(request.init.headers).get('Authorization')).toBe(`Bearer ${'a'.repeat(40)}`);
  });

  test('rejects short passwords and invalid recovery tokens before provider requests', async () => {
    await expect(updateCustomerPassword('a'.repeat(40), 'short', config,
      async () => new Response('{}', { status: 200 }))).rejects.toThrow('customer_auth_invalid_password');
    await expect(updateCustomerPassword('bad token', 'long-enough-password', config,
      async () => new Response('{}', { status: 200 }))).rejects.toThrow('customer_auth_invalid_access_token');
  });

});
