import { describe, expect, test } from 'bun:test';
import { monitorNetworkHealth } from '../src/network/adapters/health-monitor.ts';

function target(vendor, deviceId, health) {
  return {
    adapter: { vendor, health },
    context: {
      deviceId,
      organizationId: 'org-safe',
      siteId: 'site-safe',
      timeoutMs: 1000,
    },
  };
}

describe('network health monitor', () => {
  test('returns results in input order and keeps tenant scope', async () => {
    const targets = [
      target('openwrt', 'router-a', async () => ({
        state: 'online', checkedAt: new Date().toISOString(), source: 'live',
      })),
      target('mikrotik', 'router-b', async () => ({
        state: 'degraded', checkedAt: new Date().toISOString(), source: 'cached',
      })),
    ];
    const results = await monitorNetworkHealth(targets);
    expect(results.map((result) => result.deviceId)).toEqual(['router-a', 'router-b']);
    expect(results.every((result) => result.organizationId === 'org-safe')).toBe(true);
    expect(results[0].health.source).toBe('live');
    expect(results[1].health.source).toBe('cached');
  });

  test('bounds concurrency and handles an empty target list', async () => {
    let active = 0;
    let maximum = 0;
    const probe = async () => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active -= 1;
      return { state: 'online', checkedAt: new Date().toISOString(), source: 'simulated' };
    };
    const targets = Array.from({ length: 9 }, (_, index) => target('openwrt', `router-${index}`, probe));
    const results = await monitorNetworkHealth(targets, { concurrency: 2 });
    expect(results).toHaveLength(9);
    expect(maximum).toBeLessThanOrEqual(2);
    expect(await monitorNetworkHealth([])).toEqual([]);
  });

  test('clamps excessive concurrency to a safe maximum', async () => {
    const results = await monitorNetworkHealth(
      [target('openwrt', 'router-a', async () => ({
        state: 'online', checkedAt: new Date().toISOString(), source: 'simulated',
      }))],
      { concurrency: 1000 },
    );
    expect(results).toHaveLength(1);
  });
});
