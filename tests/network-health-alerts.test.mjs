import { describe, expect, test } from 'bun:test';
import { buildNetworkHealthAlerts } from '../src/network/health-alerts.js';

const now = Date.parse('2026-12-29T12:00:00.000Z');
const device = (overrides = {}) => ({
  id: 'device-1', displayName: 'Lobby AP', connectionState: 'online',
  telemetryFreshness: 'recent', lastSeenAt: '2026-12-29T11:59:00.000Z', ...overrides,
});
const client = (overrides = {}) => ({
  id: 'client-1', hostname: 'Guest phone', observationSource: 'live',
  lastSeenAt: '2026-12-29T11:30:00.000Z', ...overrides,
});

describe('network health alert rules', () => {
  test('reports offline and degraded devices with severity ordering', () => {
    const alerts = buildNetworkHealthAlerts([
      device({ id: 'd1', connectionState: 'degraded' }),
      device({ id: 'd2', connectionState: 'offline' }),
      device({ id: 'd3', telemetryFreshness: 'stale' }),
      device({ id: 'd4', telemetryFreshness: 'unknown' }),
    ], [], now);
    expect(alerts.map(item => item.kind)).toEqual([
      'device_offline', 'device_degraded', 'device_telemetry_stale', 'device_telemetry_unknown',
    ]);
  });

  test('flags only live clients older than the freshness threshold', () => {
    const alerts = buildNetworkHealthAlerts([
      device(),
    ], [
      client({ id: 'old-live' }),
      client({ id: 'recent-live', lastSeenAt: '2026-12-29T11:55:00.000Z' }),
      client({ id: 'simulated', observationSource: 'simulated' }),
      client({ id: 'unknown', lastSeenAt: null }),
    ], now);
    expect(alerts.map(item => item.id)).toEqual(['client:old-live', 'client:unknown']);
    expect(alerts[0].severity).toBe('warning');
    expect(alerts[1].severity).toBe('info');
  });

  test('does not alert at the exact threshold and rejects unsafe thresholds', () => {
    const alerts = buildNetworkHealthAlerts([], [
      client({ lastSeenAt: new Date(now - 15 * 60 * 1000).toISOString() }),
    ], now);
    expect(alerts).toHaveLength(0);
    expect(() => buildNetworkHealthAlerts([], [], now, 1000)).toThrow('invalid_network_alert_window');
    expect(() => buildNetworkHealthAlerts([], [], Number.NaN)).toThrow('invalid_network_alert_window');
  });
});
