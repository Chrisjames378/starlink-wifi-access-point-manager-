export type NetworkAlertSeverity = 'critical' | 'warning' | 'info';
export type NetworkAlertKind = 'device_offline' | 'device_degraded' | 'device_telemetry_stale' | 'device_telemetry_unknown' | 'client_stale' | 'client_last_seen_unknown';

export interface NetworkHealthAlert {
  id: string;
  kind: NetworkAlertKind;
  severity: NetworkAlertSeverity;
  subject: string;
  detail: string;
  observedAt: string | null;
  source: 'supabase';
}

interface DeviceInput {
  id: string;
  displayName: string;
  connectionState: string;
  telemetryFreshness: 'recent' | 'stale' | 'unknown';
  lastSeenAt: string | null;
}
interface ClientInput {
  id: string;
  hostname: string | null;
  observationSource: string;
  lastSeenAt: string | null;
}

/** Derive conservative alerts from persisted, source-labelled observations; this does not probe hardware. */
export function buildNetworkHealthAlerts(
  devices: DeviceInput[],
  clients: ClientInput[],
  nowMs = Date.now(),
  staleAfterMs = 15 * 60 * 1000,
): NetworkHealthAlert[] {
  if (!Number.isFinite(nowMs) || !Number.isFinite(staleAfterMs) || staleAfterMs < 60_000 || staleAfterMs > 24 * 60 * 60 * 1000) {
    throw new Error('invalid_network_alert_window');
  }
  const alerts: NetworkHealthAlert[] = [];
  for (const device of devices) {
    const name = device.displayName.slice(0, 120) || 'Network device';
    if (device.connectionState === 'offline' || device.connectionState === 'error') {
      alerts.push({ id: `device:${device.id}`, kind: 'device_offline', severity: 'critical', subject: name,
        detail: device.connectionState === 'error' ? 'Device is reporting an error state.' : 'Device is marked offline in the stored network overview.',
        observedAt: device.lastSeenAt, source: 'supabase' });
    } else if (device.connectionState === 'degraded') {
      alerts.push({ id: `device:${device.id}`, kind: 'device_degraded', severity: 'warning', subject: name,
        detail: 'Device is marked degraded in the stored network overview.', observedAt: device.lastSeenAt, source: 'supabase' });
    } else if (device.telemetryFreshness === 'stale') {
      alerts.push({ id: `device:${device.id}`, kind: 'device_telemetry_stale', severity: 'warning', subject: name,
        detail: 'No recent device telemetry is recorded.', observedAt: device.lastSeenAt, source: 'supabase' });
    } else if (device.telemetryFreshness === 'unknown') {
      alerts.push({ id: `device:${device.id}`, kind: 'device_telemetry_unknown', severity: 'info', subject: name,
        detail: 'Device telemetry freshness cannot currently be determined.', observedAt: device.lastSeenAt, source: 'supabase' });
    }
  }
  for (const client of clients) {
    if (client.observationSource !== 'live') continue;
    const subject = client.hostname?.slice(0, 120) || 'Unnamed client';
    if (!client.lastSeenAt || !Number.isFinite(Date.parse(client.lastSeenAt))) {
      alerts.push({ id: `client:${client.id}`, kind: 'client_last_seen_unknown', severity: 'info', subject,
        detail: 'The last-seen time is missing or invalid.', observedAt: null, source: 'supabase' });
      continue;
    }
    const age = nowMs - Date.parse(client.lastSeenAt);
    if (age > staleAfterMs) {
      const minutes = Math.floor(age / 60_000);
      alerts.push({ id: `client:${client.id}`, kind: 'client_stale', severity: 'warning', subject,
        detail: `Last live observation was ${minutes} minute(s) ago.`, observedAt: client.lastSeenAt, source: 'supabase' });
    }
  }
  const rank: Record<NetworkAlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => rank[a.severity] - rank[b.severity] || a.subject.localeCompare(b.subject));
}
