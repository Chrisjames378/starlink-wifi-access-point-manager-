import { describe, expect, test } from 'bun:test';
import { diagnoseNetwork } from '../src/network/diagnostics.js';

describe('network diagnostics', () => {
  test('turns offline device state into a cautious troubleshooting recommendation', () => {
    const result = diagnoseNetwork([{ id: 'd1', displayName: 'Lobby AP', connectionState: 'offline', telemetryFreshness: 'stale' }], [], []);
    expect(result).toHaveLength(1);
    expect(result[0].severity).toBe('warning');
    expect(result[0].recommendation).toContain('Check power');
  });
  test('explains counter resets and insufficient samples only for live inventory', () => {
    const clients = [{ id: 'c1', hostname: 'Phone', observationSource: 'live' }, { id: 'c2', hostname: 'Demo', observationSource: 'simulated' }];
    const traffic = [
      { clientId: 'c1', samples: 1, receiveBytesPerSecond: null, sendBytesPerSecond: null, counterResets: 1, source: 'live' },
      { clientId: 'c2', samples: 1, receiveBytesPerSecond: null, sendBytesPerSecond: null, counterResets: 3, source: 'live' },
    ];
    const result = diagnoseNetwork([], clients, traffic);
    expect(result.map(item => item.id)).toEqual(['counter-reset:c1', 'insufficient-samples:c1']);
  });
  test('ignores non-live traffic and returns no speculative bandwidth anomaly', () => {
    expect(diagnoseNetwork([], [{ id: 'c1', hostname: null, observationSource: 'cached' }], [
      { clientId: 'c1', samples: 10, receiveBytesPerSecond: 999999999, sendBytesPerSecond: 0, counterResets: 0, source: 'simulated' },
    ])).toEqual([]);
  });
});
