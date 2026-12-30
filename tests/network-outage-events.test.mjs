import { describe, expect, test } from 'bun:test';
import { deriveDeviceOutageEvents } from '../src/network/outage-events.js';

const start = Date.parse('2026-12-30T00:00:00.000Z');
const minute = 60_000;
const obs = (at, state, source = 'live') => ({ observedAt: new Date(start + at * minute).toISOString(), state, source });
const device = 'router-01';

describe('device outage and recovery events', () => {
  test('opens an incident and confirms recovery only with a timely live online sample', () => {
    const events = deriveDeviceOutageEvents(device, [obs(0, 'offline'), obs(5, 'error'), obs(9, 'online')], start + 10 * minute);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ status: 'recovered', severity: 'error', lastState: 'error', observationCount: 2 });
    expect(events[0].durationMs).toBe(9 * minute);
    expect(events[0].recoveredAt).toBe(new Date(start + 9 * minute).toISOString());
  });

  test('does not treat a monitoring gap as recovery', () => {
    const events = deriveDeviceOutageEvents(device, [obs(0, 'offline')], start + 40 * minute, 10 * minute);
    expect(events[0]).toMatchObject({ status: 'unknown', recoveredAt: null, durationMs: null });
  });

  test('marks an incident open while the latest live evidence remains fresh', () => {
    const events = deriveDeviceOutageEvents(device, [obs(0, 'degraded'), obs(5, 'offline')], start + 8 * minute);
    expect(events[0]).toMatchObject({ status: 'open', severity: 'outage', lastState: 'offline', observationCount: 2, durationMs: null });
  });

  test('starts a separate incident after an evidence gap', () => {
    const events = deriveDeviceOutageEvents(device, [obs(0, 'offline'), obs(30, 'degraded')], start + 32 * minute, 10 * minute);
    expect(events).toHaveLength(2);
    expect(events[0].status).toBe('unknown');
    expect(events[1]).toMatchObject({ status: 'open', severity: 'degraded' });
  });

  test('ignores simulated, malformed and future observations', () => {
    const events = deriveDeviceOutageEvents(device, [
      obs(0, 'offline', 'simulated'),
      { observedAt: 'bad-time', state: 'offline', source: 'live' },
      obs(20, 'offline'),
    ], start + 10 * minute);
    expect(events).toHaveLength(0);
  });

  test('deduplicates timestamps using the final supplied observation and validates input', () => {
    const events = deriveDeviceOutageEvents(device, [obs(0, 'offline'), obs(0, 'online')], start + minute);
    expect(events).toHaveLength(0);
    expect(() => deriveDeviceOutageEvents('', [], start)).toThrow('invalid_outage_event_input');
    expect(() => deriveDeviceOutageEvents(device, [], start, 1000)).toThrow('invalid_outage_event_input');
  });
});
