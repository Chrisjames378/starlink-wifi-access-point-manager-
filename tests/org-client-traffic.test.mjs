import { describe, expect, test } from 'bun:test';
import { listOrganizationClientTraffic, summarizeClientTraffic } from '../src/server/org-client-traffic.js';

const clientId = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';
const orgId = '4f1c9a42-51a0-4a70-9d62-2c6b48e0e8b3';
const session = { user: { id: '5f1c9a42-51a0-4a70-9d62-2c6b48e0e8b4', email: null }, memberships: [{ organizationId: orgId, role: 'viewer' }] };
const time = (seconds) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();
const row = (seconds, rx, tx, extra = {}) => ({ client_id: clientId, rx_bytes: rx, tx_bytes: tx, observed_at: time(seconds), observation_source: 'live', ...extra });

describe('client traffic analytics', () => {
  test('calculates byte deltas and rates from consecutive live cumulative counters', () => {
    const result = summarizeClientTraffic([row(0, 1000, 2000), row(10, 2000, 4000), row(20, 5000, 7000)]);
    expect(result).toHaveLength(1);
    expect(result[0].receivedBytes).toBe(4000);
    expect(result[0].sentBytes).toBe(5000);
    expect(result[0].receiveBytesPerSecond).toBe(300);
    expect(result[0].sendBytesPerSecond).toBe(300);
    expect(result[0].samples).toBe(3);
    expect(result[0].hourlyTrend).toEqual([{ hour: '2026-01-01T00:00:00.000Z', receivedBytes: 4000, sentBytes: 5000, intervals: 2 }]);
  });

  test('groups valid counter deltas into UTC hour buckets and omits reset intervals', () => {
    const samples = [
      row(3590, 100, 100),
      { ...row(3605, 300, 400), observed_at: '2026-01-01T01:00:05.000Z' },
      { ...row(3615, 10, 10), observed_at: '2026-01-01T01:00:15.000Z' },
      { ...row(3625, 50, 70), observed_at: '2026-01-01T01:00:25.000Z' },
    ];
    const result = summarizeClientTraffic(samples)[0];
    expect(result.hourlyTrend).toEqual([
      { hour: '2026-01-01T01:00:00.000Z', receivedBytes: 240, sentBytes: 360, intervals: 2 },
    ]);
    expect(result.counterResets).toBe(1);
  });

  test('ignores non-live, malformed and out-of-order duplicate samples; treats counter drops as resets', () => {
    const result = summarizeClientTraffic([
      row(0, 100, 100),
      row(10, 200, 300),
      row(20, 20, 10),
      row(30, 70, 60, { observation_source: 'simulated' }),
      row(40, -1, 10),
    ]);
    expect(result[0].receivedBytes).toBe(100);
    expect(result[0].sentBytes).toBe(200);
    expect(result[0].counterResets).toBe(1);
    expect(result[0].receiveBytesPerSecond).toBeNull();
  });

  test('requires tenant network-read membership and bounds query window', async () => {
    const config = { supabaseUrl: 'https://test.supabase.co', serviceRoleKey: 'server-key' };
    let called = false;
    await expect(listOrganizationClientTraffic({ ...session, memberships: [] }, orgId, config, {
      fetcher: async () => { called = true; return new Response('[]'); },
    })).rejects.toThrow('organization_network_read_denied');
    await expect(listOrganizationClientTraffic(session, orgId, config, {
      since: new Date(Date.now() - 8 * 86400000).toISOString(),
      fetcher: async () => { called = true; return new Response('[]'); },
    })).rejects.toThrow('invalid_traffic_window');
    expect(called).toBe(false);
  });

  test('uses server credentials, tenant filter and no-store for bounded query', async () => {
    let request;
    const now = Date.UTC(2026, 0, 1, 0, 0, 30);
    const result = await listOrganizationClientTraffic(session, orgId, {
      supabaseUrl: 'https://test.supabase.co', serviceRoleKey: 'server-key',
    }, {
      nowMs: now,
      since: new Date(now - 86400000).toISOString(),
      fetcher: async (url, init) => {
        request = { url: String(url), init };
        return new Response(JSON.stringify([row(0, 100, 100), row(10, 200, 300)]));
      },
    });
    const url = new URL(request.url);
    expect(url.searchParams.get('organization_id')).toBe(`eq.${orgId}`);
    expect(url.searchParams.get('limit')).toBe('5000');
    expect(new Headers(request.init.headers).get('Authorization')).toBe('Bearer server-key');
    expect(request.init.cache).toBe('no-store');
    expect(result[0].receivedBytes).toBe(100);
  });
});
