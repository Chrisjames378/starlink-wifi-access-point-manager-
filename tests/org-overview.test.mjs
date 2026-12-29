import { describe, expect, test } from 'bun:test';
import { getOrganizationNetworkOverview } from '../src/server/org-overview.js';

const organizationId = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';
const userId = '2f1c9a42-51a0-4a70-9d62-2c6b48e0e8b1';
const siteId = '5f1c9a42-51a0-4a70-9d62-2c6b48e0e8b4';
const deviceId = '7f1c9a42-51a0-4a70-9d62-2c6b48e0e8b6';
const config = {
  supabaseUrl: 'https://skylink-test.supabase.co',
  publishableKey: 'test-publishable',
  serviceRoleKey: 'server-only-test',
};
const session = {
  user: { id: userId, email: null },
  memberships: [{ organizationId, role: 'viewer' }],
};

describe('organization network overview', () => {
  test('combines tenant-filtered sites and devices into one read model', async () => {
    const requested = [];
    const fetcher = async (url) => {
      requested.push(String(url));
      if (String(url).includes('/skylink_sites?')) {
        return new Response(JSON.stringify([
          { id: siteId, name: 'Main Site', timezone: 'Pacific/Auckland', created_at: '2026-12-29T00:00:00Z' },
        ]), { status: 200 });
      }
      return new Response(JSON.stringify([
        { id: deviceId, site_id: siteId, vendor: 'starlink', model: 'Gen 3', display_name: 'Gateway', management_mode: 'read_only', connection_state: 'unconfigured', capabilities: ['status'], last_seen_at: null, updated_at: '2026-12-29T00:00:00Z' },
      ]), { status: 200 });
    };
    const result = await getOrganizationNetworkOverview(session, organizationId, config, fetcher);
    expect(result.sites).toHaveLength(1);
    expect(result.devices).toHaveLength(1);
    expect(requested).toHaveLength(3);
    expect(requested.every((url) => url.includes('organization_id=eq.'))).toBe(true);
  });

  test('fails closed for a member without network read permission', async () => {
    let called = false;
    const billingSession = { ...session, memberships: [{ organizationId, role: 'billing' }] };
    await expect(getOrganizationNetworkOverview(billingSession, organizationId, config, async () => {
      called = true;
      return new Response('[]');
    })).rejects.toThrow('organization_network_read_denied');
    expect(called).toBe(false);
  });
});
