import { describe, expect, test } from 'bun:test';
import { ingestOpenWrtClientObservations } from '../src/server/client-ingestion.js';

const organizationId = '3f1c9a42-51a0-4a70-9d62-2c6b48e0e8b2';
const siteId = '5f1c9a42-51a0-4a70-9d62-2c6b48e0e8b4';
const deviceId = '4f1c9a42-51a0-4a70-9d62-2c6b48e0e8b3';
const context = { organizationId, siteId, deviceId, timeoutMs: 5000 };
const config = { supabaseUrl: 'https://skylink-test.supabase.co', serviceRoleKey: 'server-only-test' };
const adapter = (clients, vendor = 'openwrt') => ({
  vendor, capabilities: new Set(['clients.read']),
  async listClients() { return clients; },
});
const live = (overrides = {}) => ({
  id: 'aa:bb:cc:dd:ee:ff', macAddress: 'aa:bb:cc:dd:ee:ff', connected: true,
  hostname: 'phone.local', ipAddress: '192.168.1.20', rxBytes: 1000, txBytes: 2000,
  source: 'live', observedAt: new Date().toISOString(), ...overrides,
});

describe('server-side OpenWrt client ingestion', () => {
  test('submits only normalized live observations through the privileged RPC', async () => {
    let request;
    const result = await ingestOpenWrtClientObservations(adapter([
      live(), live({ hostname: 'phone-updated', rxBytes: 1500 }),
      live({ id: 'demo', macAddress: '11:22:33:44:55:66', source: 'simulated' }),
      live({ id: 'bad', macAddress: 'invalid' }),
    ]), context, config, async (url, init) => {
      request = { url: String(url), init, body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify({ clients_upserted: 1, traffic_samples_inserted: 1 }), { status: 200 });
    });
    expect(request.url).toBe('https://skylink-test.supabase.co/rest/v1/rpc/skylink_ingest_client_observations');
    expect(new Headers(request.init.headers).get('Authorization')).toBe('Bearer server-only-test');
    expect(request.init.cache).toBe('no-store');
    expect(request.body.p_organization_id).toBe(organizationId);
    expect(request.body.p_site_id).toBe(siteId);
    expect(request.body.p_access_point_id).toBe(deviceId);
    expect(request.body.p_observations).toHaveLength(1);
    expect(request.body.p_observations[0].hostname).toBe('phone-updated');
    expect(result).toEqual({ clientsUpserted: 1, trafficSamplesInserted: 1, observationsSubmitted: 1, skippedNonLive: 2 });
  });

  test('does not call persistence when no valid live clients are present', async () => {
    let called = false;
    const result = await ingestOpenWrtClientObservations(adapter([
      live({ source: 'simulated' }), live({ connected: false }),
    ]), context, config, async () => { called = true; return new Response('{}'); });
    expect(called).toBe(false);
    expect(result.observationsSubmitted).toBe(0);
    expect(result.skippedNonLive).toBe(2);
  });

  test('rejects invalid scope, unsupported adapter and missing database credentials', async () => {
    let called = false;
    const fetcher = async () => { called = true; return new Response('{}'); };
    await expect(ingestOpenWrtClientObservations(adapter([live()]), { ...context, siteId: 'bad' }, config, fetcher)).rejects.toThrow('client_ingestion_scope_invalid');
    await expect(ingestOpenWrtClientObservations(adapter([live()], 'unifi'), context, config, fetcher)).rejects.toThrow('client_ingestion_adapter_unsupported');
    await expect(ingestOpenWrtClientObservations(adapter([live()]), context, { ...config, serviceRoleKey: '' }, fetcher)).rejects.toThrow('client_ingestion_not_configured');
    expect(called).toBe(false);
  });

  test('fails closed on persistence errors and malformed RPC responses', async () => {
    await expect(ingestOpenWrtClientObservations(adapter([live()]), context, config, async () => new Response('no', { status: 500 }))).rejects.toThrow('client_ingestion_persistence_failed');
    await expect(ingestOpenWrtClientObservations(adapter([live()]), context, config, async () => new Response('[]'))).rejects.toThrow('client_ingestion_response_invalid');
  });
});
