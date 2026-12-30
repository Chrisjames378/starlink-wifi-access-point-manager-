export type OutageState = 'online' | 'offline' | 'degraded' | 'error';
export interface OutageObservation { observedAt: string; state: OutageState; source: string; }
export interface DeviceOutageEvent {
  id: string;
  deviceId: string;
  startedAt: string;
  lastObservedAt: string;
  recoveredAt: string | null;
  status: 'open' | 'recovered' | 'unknown';
  severity: 'degraded' | 'outage' | 'error';
  lastState: Exclude<OutageState, 'online'>;
  durationMs: number | null;
  observationCount: number;
}

const STATES = new Set<OutageState>(['online', 'offline', 'degraded', 'error']);
const SEVERITY: Record<Exclude<OutageState, 'online'>, number> = { degraded: 1, offline: 2, error: 3 };

/**
 * Derive incidents from live observations only. A telemetry gap makes the incident
 * unknown, never recovered. This is deterministic analysis, not an active probe.
 */
export function deriveDeviceOutageEvents(
  deviceId: string,
  observations: OutageObservation[],
  nowMs = Date.now(),
  maxGapMs = 15 * 60 * 1000,
): DeviceOutageEvent[] {
  if (typeof deviceId !== 'string' || !deviceId.trim() || deviceId.length > 128
    || !Number.isFinite(nowMs) || !Number.isFinite(maxGapMs)
    || maxGapMs < 60_000 || maxGapMs > 24 * 60 * 60 * 1000) {
    throw new Error('invalid_outage_event_input');
  }
  const sorted = observations
    .filter(item => item.source === 'live' && STATES.has(item.state))
    .map(item => ({ at: Date.parse(item.observedAt), state: item.state }))
    .filter(item => Number.isFinite(item.at) && item.at <= nowMs)
    .sort((a, b) => a.at - b.at);
  const unique = sorted.filter((item, index) => index === sorted.length - 1 || sorted[index + 1].at !== item.at);
  const events: DeviceOutageEvent[] = [];
  let active: { startedAt: number; lastAt: number; severity: 'degraded' | 'outage' | 'error'; lastState: 'offline' | 'degraded' | 'error'; count: number } | null = null;

  const finish = (status: DeviceOutageEvent['status'], recoveredAt: number | null) => {
    if (!active) return;
    events.push({
      id: `device-outage:${deviceId}:${active.startedAt}`,
      deviceId,
      startedAt: new Date(active.startedAt).toISOString(),
      lastObservedAt: new Date(active.lastAt).toISOString(),
      recoveredAt: recoveredAt === null ? null : new Date(recoveredAt).toISOString(),
      status,
      severity: active.severity,
      lastState: active.lastState,
      durationMs: recoveredAt === null ? (status === 'unknown' ? active.lastAt - active.startedAt : null) : recoveredAt - active.startedAt,
      observationCount: active.count,
    });
    active = null;
  };

  for (const item of unique) {
    if (!active) {
      if (item.state !== 'online') {
        active = {
          startedAt: item.at, lastAt: item.at,
          severity: item.state === 'offline' ? 'outage' : item.state,
          lastState: item.state, count: 1,
        };
      }
      continue;
    }

    if (item.at - active.lastAt > maxGapMs) {
      finish('unknown', null);
      if (item.state !== 'online') {
        active = {
          startedAt: item.at, lastAt: item.at,
          severity: item.state === 'offline' ? 'outage' : item.state,
          lastState: item.state, count: 1,
        };
      }
      continue;
    }

    if (item.state === 'online') {
      finish('recovered', item.at);
      continue;
    }

    active.lastAt = item.at;
    active.lastState = item.state;
    active.count += 1;
    const severity = item.state === 'offline' ? 'outage' : item.state;
    if (SEVERITY[item.state] > SEVERITY[active.severity === 'outage' ? 'offline' : active.severity]) {
      active.severity = severity;
    }
  }

  if (active) finish(nowMs - active.lastAt <= maxGapMs ? 'open' : 'unknown', null);
  return events;
}
