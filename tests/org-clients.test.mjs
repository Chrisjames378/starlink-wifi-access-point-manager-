import { describe, expect, test } from 'bun:test';
import { listOrganizationClients } from '../src/server/org-clients.js';

const organizationId = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';
const userId = '2f1c9a42-51a0-4a70-9d62-2c6b48e0e8b1';
const siteId = '5f1c9a42-51a0-4a70-9d62-2c6b48e0e8b4';
const clientId = '7f1c9a42-51a0-4a70-9d62-2c6b48e0e8b7';
const accessPointId = '4f1c9a42-51a0-4a70-9d62-2c6b48e0e8b3';
const config = { supabaseUrl: 'https://skylink-test.supabase.co', publishableKey: 'test', serviceRoleKey: 'server-only-test' };
const session = (role, org = organizationId) => ({ user: { id: userId, email: null }, memberships: [{ organizationId: org, role }] });

describe('tenant-scoped connected client reads', () => {
  test('returns bounded client fields and filters invalid addresses and rows', async () => {
    let url = '';
    const result = await listOrganizationClients(session('viewer'), organizationId, config, async (requested, init) => {
      url = String(requested);
      expect(init.cache).toBe('no-store');
      expect(init.redirect).toBe('error');
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer server-only-test');
      return new Response(JSON.stringify([
        { id: clientId, site_id: siteId, access_point_id: accessPointId, mac_address: 'aa:bb:cc:dd:ee:ff',
          hostname: 'phone.local', ip_address: '192.168.1.20', vendor_hint: 'Example', observation_source: 'live',
          first_seen_at: '2026-12-29T00:00:00Z', last_seen_at: '2026-12-29T00:01:00Z', updated_at: '2026-12-29T00:01:00Z',
          secret: 'must-not-escape' },
        { id: clientId, site_id: siteId, access_point_id: null, mac_address: 'bad', hostname: 'bad', ip_address: '127.0.0.1',
          observation_source: 'live', first_seen_at: 'now', updated_at: 'now' },
      ]), { status: 200 });
    });
    expect(url).toContain('organization_id=eq.');
    expect(url).toContain('limit=200');
    expect(result).toEqual([{
      id: clientId, siteId, accessPointId, macAddress: 'AA:BB:CC:DD:EE:FF', hostname: 'phone.local',
      ipAddress: '192.168.1.20', vendorHint: 'Example', observationSource: 'live',
      firstSeenAt: '2026-12-29T00:00:00Z', lastSeenAt: '2026-12-29T00:01:00Z', updatedAt: '2026-12-29T00:01:00Z',
    }]);
    expect(JSON.stringify(result)).not.toContain('must-not-escape');
  });

  test('denies other tenants and billing-only members before fetching', async () => {
    let called = false;
    const fetcher = async () => { called = true; return new Response('[]'); };
    await expect(listOrganizationClients(session('viewer', '6f1c9a42-51a0-4a70-9d62-2c6b48e0e8b5'), organizationId, config, fetcher)).rejects.toThrow('organization_network_read_denied');
    await expect(listOrganizationClients(session('billing'), organizationId, config, fetcher)).rejects.toThrow('organization_network_read_denied');
    expect(called).toBe(false);
  });

  test('fails closed when service credentials are absent', async () => {
    let called = false;
    await expect(listOrganizationClients(session('viewer'), organizationId, { ...config, serviceRoleKey: '' }, async () => {
      called = true; return new Response('[]');
    })).rejects.toThrow('organization_data_not_configured');
    expect(called).toBe(false);
  });
});
