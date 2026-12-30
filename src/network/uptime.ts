export type UptimeState = 'online' | 'offline' | 'degraded' | 'error';
export interface UptimeObservation {
  observedAt: string;
  state: UptimeState;
  source: string;
}
export interface DeviceUptimeSummary {
  periodStart: string;
  periodEnd: string;
  windowMs: number;
  observedMs: number;
  unknownMs: number;
  onlineMs: number;
  offlineMs: number;
  degradedMs: number;
  errorMs: number;
  coveragePercent: number;
  availabilityPercent: number | null;
  sampleCount: number;
  transitions: number;
}

/**
 * Summarize source-labelled device observations without inventing availability.
 * Each live observation is held forward only until the next sample or maxGapMs.
 * Availability is calculated over observed time; coverage is reported separately.
 */
export function summarizeDeviceUptime(
  observations: UptimeObservation[],
  periodStartMs: number,
  periodEndMs: number,
  maxGapMs = 15 * 60 * 1000,
): DeviceUptimeSummary {
  if (!Number.isFinite(periodStartMs) || !Number.isFinite(periodEndMs) ||
      periodEndMs <= periodStartMs || !Number.isFinite(maxGapMs) ||
      maxGapMs < 60_000 || maxGapMs > 24 * 60 * 60 * 1000) {
    throw new Error('invalid_uptime_window');
  }
  const validStates = new Set<UptimeState>(['online', 'offline', 'degraded', 'error']);
  const sorted = observations
    .filter(item => item.source === 'live' && validStates.has(item.state))
    .map(item => ({ at: Date.parse(item.observedAt), state: item.state }))
    .filter(item => Number.isFinite(item.at) && item.at >= periodStartMs && item.at < periodEndMs)
    .sort((a, b) => a.at - b.at);

  // For duplicate timestamps, retain the final supplied observation at that instant.
  const unique = sorted.filter((item, index) => index === sorted.length - 1 || sorted[index + 1].at !== item.at);
  const totals = { online: 0, offline: 0, degraded: 0, error: 0 };
  let observedMs = 0;
  let transitions = 0;
  for (let i = 0; i < unique.length; i += 1) {
    const current = unique[i];
    const nextAt = unique[i + 1]?.at ?? periodEndMs;
    const intervalEnd = Math.min(nextAt, current.at + maxGapMs, periodEndMs);
    const duration = Math.max(0, intervalEnd - current.at);
    totals[current.state] += duration;
    observedMs += duration;
    if (i > 0 && current.at - unique[i - 1].at <= maxGapMs && current.state !== unique[i - 1].state) {
      transitions += 1;
    }
  }
  const windowMs = periodEndMs - periodStartMs;
  return {
    periodStart: new Date(periodStartMs).toISOString(),
    periodEnd: new Date(periodEndMs).toISOString(),
    windowMs,
    observedMs,
    unknownMs: windowMs - observedMs,
    onlineMs: totals.online,
    offlineMs: totals.offline,
    degradedMs: totals.degraded,
    errorMs: totals.error,
    coveragePercent: observedMs / windowMs * 100,
    availabilityPercent: observedMs > 0 ? totals.online / observedMs * 100 : null,
    sampleCount: unique.length,
    transitions,
  };
}
