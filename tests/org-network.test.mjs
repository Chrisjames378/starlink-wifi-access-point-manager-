import { describe, expect, test } from 'bun:test';
import { classifyTelemetryFreshness, listOrganizationDevices } from '../src/server/org-network.js';

const organizationId = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';
const userId = '2f1c9a42-51a0-4a70-9d62-2c6b48e0e8b1';
const deviceId = '4f1c9a42-51a0-4a70-9d62-2c6b48e0e8b3';
const siteId = '5f1c9a42-51a0-4a70-9d62-2c6b48e0e8b4';
const config = {
  supabaseUrl: 'https://skylink-test.supabase.co',
  publishableKey: 'test-publishable',
  serviceRoleKey: 'server-only-test',
};

function session(role, org = organizationId) {
  return { user: { id: userId, email: null }, memberships: [{ organizationId: org, role }] };
}

describe('tenant-scoped network device reads', () => {
  test('returns a bounded allow-listed device view for an authorized viewer', async () => {
    let requestedUrl = '';
    let authorization = '';
    const fetcher = async (url, init) => {
      requestedUrl = String(url);
      authorization = new Headers(init.headers).get('Authorization') || '';
      return new Response(JSON.stringify([
        {
          id: deviceId, site_id: siteId, vendor: 'openwrt', model: 'Test Router',
          display_name: 'Main router', management_mode: 'read_only',
          connection_state: 'online', capabilities: ['clients:read', 42],
          last_seen_at: '2026-12-29T00:00:00Z', updated_at: '2026-12-29T00:01:00Z',
          secret: 'must-not-escape',
        },
        { id: 'not-a-uuid', site_id: siteId, vendor: 'other', display_name: 'bad row',
          management_mode: 'read_only', connection_state: 'online', updated_at: 'now' },
      ]), { status: 200 });
    };

    const result = await listOrganizationDevices(session('viewer'), organizationId, config, fetcher);
    expect(result).toEqual([{
      id: deviceId, siteId, vendor: 'openwrt', model: 'Test Router',
      displayName: 'Main router', managementMode: 'read_only',
      connectionState: 'online', capabilities: ['clients:read'],
      lastSeenAt: '2026-12-29T00:00:00Z', telemetryFreshness: 'stale', updatedAt: '2026-12-29T00:01:00Z',
    }]);
    expect(requestedUrl).toContain('organization_id=eq.');
    expect(requestedUrl).toContain('limit=100');
    expect(authorization).toBe('Bearer server-only-test');
    expect(JSON.stringify(result)).not.toContain('must-not-escape');
  });

  test('fails closed when the server-only Supabase key is missing', async () => {
    let called = false;
    await expect(listOrganizationDevices(session('viewer'), organizationId,
      { ...config, serviceRoleKey: '' }, async () => {
        called = true;
        return new Response('[]');
      })).rejects.toThrow('organization_data_not_configured');
    expect(called).toBe(false);
  });

  test('uses no-store and rejects redirects for privileged database reads', async () => {
    let request;
    await listOrganizationDevices(session('viewer'), organizationId, config,
      async (url, init) => {
        request = { url: String(url), init };
        return new Response('[]', { status: 200 });
      });
    expect(request.init.cache).toBe('no-store');
    expect(request.init.redirect).toBe('error');
    expect(request.init.signal).toBeDefined();
  });

  test('denies billing-only members from network device reads', async () => {
    let called = false;
    await expect(listOrganizationDevices(session('billing'), organizationId, config, async () => {
      called = true;
      return new Response('[]');
    })).rejects.toThrow('organization_network_read_denied');
    expect(called).toBe(false);
  });

  test('denies members of a different organization before database access', async () => {
    let called = false;
    await expect(listOrganizationDevices(session('viewer', '6f1c9a42-51a0-4a70-9d62-2c6b48e0e8b5'), organizationId, config, async () => {
      called = true;
      return new Response('[]');
    })).rejects.toThrow('organization_network_read_denied');
    expect(called).toBe(false);
  });
});
