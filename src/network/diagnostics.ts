export type DiagnosticSeverity = 'warning' | 'info';
export interface NetworkDiagnostic {
  id: string;
  severity: DiagnosticSeverity;
  title: string;
  evidence: string;
  recommendation: string;
  source: 'stored_observations';
}
interface DeviceInput { id: string; displayName: string; connectionState: string; telemetryFreshness: string; }
interface ClientInput { id: string; hostname: string | null; observationSource: string; accessPointId?: string | null; lastSeenAt?: string | null; }
interface TrafficInput {
  clientId: string;
  samples: number;
  receiveBytesPerSecond: number | null;
  sendBytesPerSecond: number | null;
  counterResets: number;
  source: string;
}

/** Explain observable data-quality and network symptoms; no predictive model or device command is implied. */
export function diagnoseNetwork(
  devices: DeviceInput[],
  clients: ClientInput[],
  traffic: TrafficInput[],
  nowMs = Date.now(),
  staleAfterMs = 15 * 60 * 1000,
): NetworkDiagnostic[] {
  if (!Number.isFinite(nowMs) || !Number.isFinite(staleAfterMs) || staleAfterMs < 60_000 || staleAfterMs > 24 * 60 * 60 * 1000) throw new Error('invalid_diagnostic_window');
  const results: NetworkDiagnostic[] = [];
  for (const device of devices) {
    if (device.connectionState === 'offline' || device.connectionState === 'error') {
      results.push({ id: `device-state:${device.id}`, severity: 'warning', title: `${device.displayName}: device state needs investigation`,
        evidence: `Stored device state is "${device.connectionState}".`,
        recommendation: 'Check power, cabling, upstream connectivity and the device management interface before attempting any configuration change.',
        source: 'stored_observations' });
    } else if (device.telemetryFreshness === 'stale') {
      results.push({ id: `device-telemetry:${device.id}`, severity: 'info', title: `${device.displayName}: telemetry is stale`,
        evidence: 'The network overview marks this device telemetry as stale.',
        recommendation: 'Verify the monitoring agent, device reachability and last successful collection time.',
        source: 'stored_observations' });
    }
  }
  const staleByAccessPoint = new Map<string, number>();
  for (const client of clients) {
    if (client.observationSource !== 'live' || !client.accessPointId || !client.lastSeenAt) continue;
    const seenAt = Date.parse(client.lastSeenAt);
    if (!Number.isFinite(seenAt) || nowMs - seenAt <= staleAfterMs) continue;
    staleByAccessPoint.set(client.accessPointId, (staleByAccessPoint.get(client.accessPointId) ?? 0) + 1);
  }
  for (const [accessPointId, count] of staleByAccessPoint) {
    if (count < 3) continue;
    const device = devices.find(item => item.id === accessPointId);
    results.push({ id: `ap-client-cluster:${accessPointId}`, severity: 'warning',
      title: `${device?.displayName ?? 'Access point'}: multiple clients have stale observations`,
      evidence: `${count} live client records associated with this access point have not been observed within the freshness window.`,
      recommendation: 'Check the access point power and uplink, then verify its client-discovery collector. Treat this as a possible shared issue until the access point is physically checked.',
      source: 'stored_observations' });
  }
  const liveClientIds = new Set(clients.filter(client => client.observationSource === 'live').map(client => client.id));
  for (const sample of traffic) {
    if (sample.source !== 'live' || !liveClientIds.has(sample.clientId)) continue;
    if (sample.counterResets > 0) {
      results.push({ id: `counter-reset:${sample.clientId}`, severity: 'info', title: 'Client traffic counter reset detected',
        evidence: `${sample.counterResets} counter reset(s) were recorded in the available traffic window.`,
        recommendation: 'Check whether the access point restarted or its interface counters reset. Compare server receipt times with device uptime before treating this as lost traffic.',
        source: 'stored_observations' });
    }
    if (sample.samples < 2 || sample.receiveBytesPerSecond === null || sample.sendBytesPerSecond === null) {
      results.push({ id: `insufficient-samples:${sample.clientId}`, severity: 'info', title: 'Insufficient traffic history for rate analysis',
        evidence: 'Fewer than two usable consecutive live counter observations are available.',
        recommendation: 'Collect another trusted router observation. Avoid drawing throughput conclusions from a single cumulative counter.',
        source: 'stored_observations' });
    }
  }
  return results.sort((a, b) => (a.severity === b.severity ? a.title.localeCompare(b.title) : a.severity === 'warning' ? -1 : 1));
}
