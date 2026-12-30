import { describe, expect, test } from 'bun:test';
import { summarizeDeviceUptime } from '../src/network/uptime.js';

const start = Date.parse('2026-12-30T00:00:00.000Z');
const minute = 60_000;
const obs = (at, state, source = 'live') => ({ observedAt: new Date(start + at * minute).toISOString(), state, source });

describe('device uptime summaries', () => {
  test('calculates state durations and transitions from live observations', () => {
    const result = summarizeDeviceUptime([
      obs(0, 'online'), obs(5, 'offline'), obs(8, 'degraded'), obs(10, 'online'),
    ], start, start + 12 * minute, 15 * minute);
    expect(result.onlineMs).toBe(7 * minute);
    expect(result.offlineMs).toBe(3 * minute);
    expect(result.degradedMs).toBe(2 * minute);
    expect(result.observedMs).toBe(12 * minute);
    expect(result.unknownMs).toBe(0);
    expect(result.transitions).toBe(3);
    expect(result.availabilityPercent).toBeCloseTo(7 / 12 * 100);
  });

  test('limits stale samples and reports unknown coverage separately', () => {
    const result = summarizeDeviceUptime([obs(0, 'online')], start, start + 60 * minute, 10 * minute);
    expect(result.onlineMs).toBe(10 * minute);
    expect(result.unknownMs).toBe(50 * minute);
    expect(result.coveragePercent).toBeCloseTo(100 / 6);
    expect(result.availabilityPercent).toBe(100);
  });

  test('ignores simulated, malformed and out-of-window observations', () => {
    const result = summarizeDeviceUptime([
      obs(0, 'online', 'simulated'), obs(2, 'offline'),
      { observedAt: 'not-a-date', state: 'online', source: 'live' },
      obs(12, 'online'),
    ], start, start + 12 * minute);
    expect(result.sampleCount).toBe(1);
    expect(result.offlineMs).toBe(10 * minute);
    expect(result.availabilityPercent).toBe(0);
  });

  test('keeps availability unknown when there is no live evidence', () => {
    const result = summarizeDeviceUptime([], start, start + minute);
    expect(result.availabilityPercent).toBeNull();
    expect(result.coveragePercent).toBe(0);
    expect(result.unknownMs).toBe(minute);
  });

  test('uses the final observation for duplicate timestamps and validates bounds', () => {
    const result = summarizeDeviceUptime([obs(0, 'online'), obs(0, 'offline')], start, start + minute);
    expect(result.offlineMs).toBe(minute);
    expect(result.sampleCount).toBe(1);
    expect(() => summarizeDeviceUptime([], start, start)).toThrow('invalid_uptime_window');
    expect(() => summarizeDeviceUptime([], start, start + minute, 1000)).toThrow('invalid_uptime_window');
  });
});
