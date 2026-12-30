import { describe, expect, test } from 'bun:test';
import { listOrganizationSites } from '../src/server/org-sites.js';

const organizationId = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';
const userId = '2f1c9a42-51a0-4a70-9d62-2c6b48e0e8b1';
const siteId = '5f1c9a42-51a0-4a70-9d62-2c6b48e0e8b4';
const config = {
  supabaseUrl: 'https://skylink-test.supabase.co',
  publishableKey: 'test-publishable',
  serviceRoleKey: 'server-only-test',
};

function session(role, org = organizationId) {
  return { user: { id: userId, email: null }, memberships: [{ organizationId: org, role }] };
}

describe('tenant-scoped site reads', () => {
  test('returns only bounded site fields for an authorized viewer', async () => {
    let requestedUrl = '';
    let authorization = '';
    const fetcher = async (url, init) => {
      requestedUrl = String(url);
      authorization = new Headers(init.headers).get('Authorization') || '';
      return new Response(JSON.stringify([
        { id: siteId, name: '  Main Site  ', timezone: 'Pacific/Auckland', created_at: '2026-12-29T00:00:00Z', secret: 'never-return' },
        { id: 'bad-id', name: 'Bad', timezone: 'UTC', created_at: 'now' },
      ]), { status: 200 });
    };

    const result = await listOrganizationSites(session('viewer'), organizationId, config, fetcher);
    expect(result).toEqual([{
      id: siteId, name: 'Main Site', timezone: 'Pacific/Auckland', createdAt: '2026-12-29T00:00:00Z',
    }]);
    expect(requestedUrl).toContain('organization_id=eq.');
    expect(requestedUrl).toContain('limit=100');
    expect(authorization).toBe('Bearer server-only-test');
    expect(JSON.stringify(result)).not.toContain('never-return');
  });

  test('fails closed when the server-only Supabase key is missing', async () => {
    let called = false;
    await expect(listOrganizationSites(session('viewer'), organizationId,
      { ...config, serviceRoleKey: '' }, async () => {
        called = true;
        return new Response('[]');
      })).rejects.toThrow('organization_data_not_configured');
    expect(called).toBe(false);
  });

  test('uses no-store and rejects redirects for privileged database reads', async () => {
    let request;
    await listOrganizationSites(session('viewer'), organizationId, config,
      async (url, init) => {
        request = { url: String(url), init };
        return new Response('[]', { status: 200 });
      });
    expect(request.init.cache).toBe('no-store');
    expect(request.init.redirect).toBe('error');
    expect(request.init.signal).toBeDefined();
  });

  test('denies billing-only members before database access', async () => {
    let called = false;
    await expect(listOrganizationSites(session('billing'), organizationId, config, async () => {
      called = true;
      return new Response('[]');
    })).rejects.toThrow('organization_network_read_denied');
    expect(called).toBe(false);
  });

  test('denies a different tenant before database access', async () => {
    let called = false;
    await expect(listOrganizationSites(session('viewer', '6f1c9a42-51a0-4a70-9d62-2c6b48e0e8b5'), organizationId, config, async () => {
      called = true;
      return new Response('[]');
    })).rejects.toThrow('organization_network_read_denied');
    expect(called).toBe(false);
  });
});
