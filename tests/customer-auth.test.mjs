import { describe, expect, test } from 'bun:test';
import { readBearerToken, resolveCustomerSession, signInCustomerWithPassword } from '../src/server/customer-auth.js';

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
});
