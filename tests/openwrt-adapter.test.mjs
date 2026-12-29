import { describe, expect, test } from 'bun:test';
import { createOpenWrtAdapter } from '../src/network/adapters/openwrt.ts';

const context = { deviceId: 'router-1', organizationId: 'org-1', siteId: 'site-1', timeoutMs: 1500 };

function fakeFetch() {
  const calls = [];
  const fetcher = async (_url, init) => {
    calls.push({ init, body: JSON.parse(init.body) });
    const request = JSON.parse(init.body);
    if (request[1] === 'session') {
      return Response.json([[0, 'session', { ubus_rpc_session: '0123456789abcdef0123456789abcdef' }]]);
    }
    if (request[2] === 'board') {
      return Response.json([[0, 'board', { hostname: 'lab-router', model: 'OpenWrt test device' }]]);
    }
    if (request[2] === 'info') return Response.json([[0, 'info', { uptime: 100 }]]);
    if (request[1] === 'dhcp' && request[2] === 'ipv4leases') {
      return Response.json([[0, 'leases', { leases: [
        { macaddr: 'AA:BB:CC:DD:EE:01', ipaddr: '192.168.1.101', hostname: 'test-phone' },
        { macaddr: 'not-a-mac', ipaddr: '999.1.1.1', hostname: 'invalid' },
        { macaddr: 'AA:BB:CC:DD:EE:02', ipaddr: '999.1.1.1', hostname: 'partial-device' },
        { macaddr: 'AA:BB:CC:DD:EE:03', ipaddr: '224.0.0.1', hostname: 'multicast-lease' },
        { macaddr: 'AA:BB:CC:DD:EE:04', ipaddr: '127.0.0.1', hostname: 'loopback-lease' },
        { macaddr: 'AA:BB:CC:DD:EE:05', ipaddr: '0.0.0.0', hostname: 'unspecified-lease' },
      ] }]]);
    }
    if (request[1] === 'network.wireless' && request[2] === 'status') {
      return Response.json([[0, 'wireless', {
        radios: { radio0: { interfaces: [{ ifname: 'wlan0', up: true }, { ifname: 'wlan1', up: false }] } },
      }]]);
    }
    if (request[1] === 'hostapd.wlan0' && request[2] === 'get_clients') {
      return Response.json([[0, 'clients', { clients: {
        'AA:BB:CC:DD:EE:01': { bytes: { rx: 1234, tx: 5678 } },
        'AA:BB:CC:DD:EE:02': { bytes: { rx: 10, tx: 20 } },
        'AA:BB:CC:DD:EE:03': { bytes: { rx: 30, tx: 40 } },
        'AA:BB:CC:DD:EE:04': { bytes: { rx: 50, tx: 60 } },
        'AA:BB:CC:DD:EE:05': { bytes: { rx: 70, tx: 80 } },
        'invalid-mac': { bytes: { rx: 1, tx: 2 } },
      } }]]);
    }
    return Response.json([[6, 'unknown', {}]]);
  };
  return { fetcher, calls };
}

describe('OpenWrt read-only adapter', () => {
  test('requires a secure HTTPS origin and credentials', () => {
    expect(() => createOpenWrtAdapter({ baseUrl: 'http://192.168.1.1', username: 'admin', password: 'secret' })).toThrow();
    expect(() => createOpenWrtAdapter({ baseUrl: 'https://router.example', username: '', password: 'secret' })).toThrow();
    expect(() => createOpenWrtAdapter({ baseUrl: 'https://user:pass@router.example', username: 'admin', password: 'secret' })).toThrow();
    expect(() => createOpenWrtAdapter({ baseUrl: 'https://router.example', username: 'admin\\n', password: 'secret' })).toThrow();
    expect(() => createOpenWrtAdapter({ baseUrl: 'https://router.example', username: 'a'.repeat(129), password: 'secret' })).toThrow();
    expect(() => createOpenWrtAdapter({ baseUrl: 'https://router.example', username: 'admin', password: 'p'.repeat(257) })).toThrow();
    expect(() => createOpenWrtAdapter({ baseUrl: 'https://router.example', username: 'admin', password: 'bad\\nsecret' })).toThrow();
  });

  test('authenticates and reports live read-only health', async () => {
    const { fetcher, calls } = fakeFetch();
    const adapter = createOpenWrtAdapter({
      baseUrl: 'https://router.example', username: 'admin', password: 'server-side-secret',
      fetcher, now: () => new Date('2026-12-29T00:00:00.000Z'),
    });
    const result = await adapter.health(context);
    expect(result.state).toBe('online');
    expect(result.source).toBe('live');
    expect(calls).toHaveLength(3);
    expect(calls.every((call) => call.init.cache === 'no-store' && call.init.redirect === 'error')).toBe(true);
    expect(calls[0].body[1]).toBe('session');
    expect(calls.some((call) => call.body[1] === 'system' && call.body[2] === 'board')).toBe(true);
  });

  test('lists router identity and refuses all write operations', async () => {
    const { fetcher } = fakeFetch();
    const adapter = createOpenWrtAdapter({ baseUrl: 'https://router.example', username: 'admin', password: 'secret', fetcher });
    const devices = await adapter.listDevices(context);
    expect(devices[0]).toMatchObject({ id: 'router-1', vendor: 'openwrt', name: 'lab-router', model: 'OpenWrt test device', source: 'live' });
    expect([...adapter.capabilities]).toEqual(['health.read', 'inventory.read', 'clients.read', 'wireless.read']);
    expect(await adapter.executeCommand(context, { type: 'qos.set', profile: 'voice', reason: 'test' }))
      .toMatchObject({ accepted: false, executed: false, code: 'unsupported' });
  });

  test('discovers authenticated wireless clients and filters malformed entries', async () => {
    const { fetcher, calls } = fakeFetch();
    const adapter = createOpenWrtAdapter({
      baseUrl: 'https://router.example', username: 'admin', password: 'secret',
      fetcher, now: () => new Date('2026-12-29T02:00:00.000Z'),
    });
    const clients = await adapter.listClients(context);
    expect(clients).toHaveLength(5);
    expect(clients[0]).toMatchObject({
      id: 'aa:bb:cc:dd:ee:01',
      macAddress: 'AA:BB:CC:DD:EE:01',
      hostname: 'test-phone',
      ipAddress: '192.168.1.101',
      connected: true,
      rxBytes: 1234,
      txBytes: 5678,
      source: 'live',
    });
    expect(clients[1]).toMatchObject({ macAddress: 'AA:BB:CC:DD:EE:02', hostname: 'partial-device', connected: true });
    expect(clients[1].ipAddress).toBeUndefined();
    for (const macAddress of ['AA:BB:CC:DD:EE:03', 'AA:BB:CC:DD:EE:04', 'AA:BB:CC:DD:EE:05']) {
      const client = clients.find((item) => item.macAddress === macAddress);
      expect(client).toBeDefined();
      expect(client.ipAddress).toBeUndefined();
      expect(client.hostname).toBeDefined();
    }
    expect(calls.some((call) => call.body[1] === 'network.wireless' && call.body[2] === 'status')).toBe(true);
    expect(calls.some((call) => call.body[1] === 'hostapd.wlan0' && call.body[2] === 'get_clients')).toBe(true);
    expect(calls.some((call) => call.body[1] === 'hostapd.wlan1')).toBe(false);
  });

  test('keeps wireless client discovery working when DHCP lease lookup is unavailable', async () => {
    const { fetcher: baseFetch } = fakeFetch();
    const fetcher = async (url, init) => {
      const request = JSON.parse(init.body);
      if (request[1] === 'dhcp' && request[2] === 'ipv4leases') {
        return Response.json([[6, 'method_not_found', {}]]);
      }
      return baseFetch(url, init);
    };
    const adapter = createOpenWrtAdapter({
      baseUrl: 'https://router.example', username: 'admin', password: 'secret', fetcher,
      now: () => new Date('2026-12-29T03:00:00.000Z'),
    });
    const clients = await adapter.listClients(context);
    expect(clients).toHaveLength(5);
    expect(clients[0]).toMatchObject({ macAddress: 'AA:BB:CC:DD:EE:01', connected: true, source: 'live' });
    expect(clients[0].hostname).toBeUndefined();
    expect(clients[0].ipAddress).toBeUndefined();
  });

  test('passes cancellation through to the OpenWrt transport', async () => {
    const controller = new AbortController();
    let transportAborted = false;
    const adapter = createOpenWrtAdapter({
      baseUrl: 'https://router.example',
      username: 'admin',
      password: 'secret',
      fetcher: async (_url, init) => new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          transportAborted = true;
          reject(init.signal.reason);
        }, { once: true });
      }),
    });
    const pending = adapter.health({ ...context, signal: controller.signal });
    controller.abort();
    const result = await pending;
    expect(transportAborted).toBe(true);
    expect(result.state).toBe('error');
  });

  test('does not expose provider error details in health output', async () => {
    const adapter = createOpenWrtAdapter({
      baseUrl: 'https://router.example', username: 'admin', password: 'secret',
      fetcher: async () => new Response('internal credential failure', { status: 401 }),
    });
    const result = await adapter.health(context);
    expect(result.state).toBe('error');
    expect(result.source).toBe('simulated');
    expect(result.message).not.toContain('credential failure');
  });
});
