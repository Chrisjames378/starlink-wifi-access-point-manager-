import { describe, expect, test } from 'bun:test';
import { checkAdapterHealth } from '../src/network/adapters/health-check.ts';

const context = {
  deviceId: 'device-1',
  organizationId: 'org-1',
  siteId: 'site-1',
  timeoutMs: 1000,
};

describe('bounded adapter health checks', () => {
  test('preserves live source only when the adapter explicitly reports live data', async () => {
    const result = await checkAdapterHealth({
      health: async () => ({
        state: 'online',
        checkedAt: '2026-12-29T00:00:00.000Z',
        latencyMs: 23,
        source: 'live',
        message: 'Reachable',
      }),
    }, context);
    expect(result).toEqual({
      state: 'online',
      checkedAt: '2026-12-29T00:00:00.000Z',
      latencyMs: 23,
      source: 'live',
      message: 'Reachable',
    });
  });

  test('reports timeout without claiming live telemetry', async () => {
    const result = await checkAdapterHealth({
      health: () => new Promise(() => {}),
    }, context, {
      timeoutMs: 250,
      now: () => new Date('2026-12-29T01:00:00.000Z'),
    });
    expect(result.state).toBe('error');
    expect(result.source).toBe('simulated');
    expect(result.message).toContain('timed out');
  });

  test('rejects invalid timestamps and out-of-range latency', async () => {
    const invalidTimestamp = await checkAdapterHealth({
      health: async () => ({ state: 'online', checkedAt: 'not-a-date', source: 'live' }),
    }, context);
    expect(invalidTimestamp.state).toBe('error');
    expect(invalidTimestamp.source).toBe('simulated');

    const invalidLatency = await checkAdapterHealth({
      health: async () => ({ state: 'online', checkedAt: new Date().toISOString(), latencyMs: -1, source: 'live' }),
    }, context);
    expect(invalidLatency.state).toBe('error');
    expect(invalidLatency.source).toBe('simulated');
  });

  test('sanitizes adapter-provided messages', async () => {
    const result = await checkAdapterHealth({
      health: async () => ({
        state: 'degraded',
        checkedAt: new Date().toISOString(),
        source: 'cached',
        message: 'x'.repeat(500),
      }),
    }, context);
    expect(result.message).toHaveLength(240);
    expect(result.source).toBe('cached');
  });
});
