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
    return Response.json([[6, 'unknown', {}]]);
  };
  return { fetcher, calls };
}

describe('OpenWrt read-only adapter', () => {
  test('requires a secure HTTPS origin and credentials', () => {
    expect(() => createOpenWrtAdapter({ baseUrl: 'http://192.168.1.1', username: 'admin', password: 'secret' })).toThrow();
    expect(() => createOpenWrtAdapter({ baseUrl: 'https://router.example', username: '', password: 'secret' })).toThrow();
    expect(() => createOpenWrtAdapter({ baseUrl: 'https://user:pass@router.example', username: 'admin', password: 'secret' })).toThrow();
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
    expect([...adapter.capabilities]).toEqual(['health.read', 'inventory.read']);
    expect(await adapter.executeCommand(context, { type: 'qos.set', profile: 'voice', reason: 'test' }))
      .toMatchObject({ accepted: false, executed: false, code: 'unsupported' });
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
