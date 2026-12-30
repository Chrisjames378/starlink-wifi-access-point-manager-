import type { CustomerAuthConfig, CustomerSession } from './customer-auth.js';
import { getOrganizationAccess } from './org-permissions.js';

export interface ClientTrafficSummary {
  clientId: string;
  samples: number;
  latestObservedAt: string;
  receivedBytes: number;
  sentBytes: number;
  receiveBytesPerSecond: number | null;
  sendBytesPerSecond: number | null;
  intervalSeconds: number | null;
  counterResets: number;
  hourlyTrend: { hour: string; receivedBytes: number; sentBytes: number; intervals: number }[];
  source: 'live';
}

interface TrafficSample {
  client_id: string;
  rx_bytes: number;
  tx_bytes: number;
  observed_at: string;
  observation_source: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_ROWS = 5000;
const MAX_COUNTER = BigInt(Number.MAX_SAFE_INTEGER);

/** Calculate deltas only between chronologically adjacent, live samples. Counter decreases are resets, never negative traffic. */
export function summarizeClientTraffic(samples: TrafficSample[]): ClientTrafficSummary[] {
  const grouped = new Map<string, TrafficSample[]>();
  for (const sample of samples) {
    if (!UUID.test(sample.client_id) || sample.observation_source !== 'live' ||
      !Number.isSafeInteger(sample.rx_bytes) || sample.rx_bytes < 0 ||
      !Number.isSafeInteger(sample.tx_bytes) || sample.tx_bytes < 0 ||
      typeof sample.observed_at !== 'string' || !Number.isFinite(Date.parse(sample.observed_at))) continue;
    const list = grouped.get(sample.client_id) ?? [];
    list.push(sample);
    grouped.set(sample.client_id, list);
  }

  const summaries: ClientTrafficSummary[] = [];
  for (const [clientId, rows] of grouped) {
    rows.sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at));
    let receivedBytes = 0;
    let sentBytes = 0;
    let counterResets = 0;
    let latestIntervalSeconds: number | null = null;
    let latestReceiveRate: number | null = null;
    let latestSendRate: number | null = null;
    const hourly = new Map<string, { receivedBytes: number; sentBytes: number; intervals: number }>();
    for (let index = 1; index < rows.length; index++) {
      const previous = rows[index - 1];
      const current = rows[index];
      const seconds = (Date.parse(current.observed_at) - Date.parse(previous.observed_at)) / 1000;
      if (seconds <= 0) continue;
      const rxReset = current.rx_bytes < previous.rx_bytes;
      const txReset = current.tx_bytes < previous.tx_bytes;
      if (rxReset || txReset) {
        counterResets++;
        latestReceiveRate = null;
        latestSendRate = null;
        latestIntervalSeconds = seconds;
        continue;
      }
      const rxDelta = current.rx_bytes - previous.rx_bytes;
      const txDelta = current.tx_bytes - previous.tx_bytes;
      receivedBytes += rxDelta;
      sentBytes += txDelta;
      const bucketTime = new Date(Math.floor(Date.parse(current.observed_at) / 3_600_000) * 3_600_000).toISOString();
      const bucket = hourly.get(bucketTime) ?? { receivedBytes: 0, sentBytes: 0, intervals: 0 };
      bucket.receivedBytes += rxDelta;
      bucket.sentBytes += txDelta;
      bucket.intervals++;
      hourly.set(bucketTime, bucket);
      latestReceiveRate = rxDelta / seconds;
      latestSendRate = txDelta / seconds;
      latestIntervalSeconds = seconds;
    }
    const latest = rows[rows.length - 1];
    summaries.push({
      clientId, samples: rows.length, latestObservedAt: latest.observed_at,
      receivedBytes, sentBytes,
      receiveBytesPerSecond: latestReceiveRate,
      sendBytesPerSecond: latestSendRate,
      intervalSeconds: latestIntervalSeconds,
      counterResets,
      hourlyTrend: [...hourly.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-24)
        .map(([hour, values]) => ({ hour, ...values })),
      source: 'live',
    });
  }
  return summaries.sort((a, b) => Date.parse(b.latestObservedAt) - Date.parse(a.latestObservedAt));
}

export async function listOrganizationClientTraffic(
  session: CustomerSession,
  organizationId: string,
  config: CustomerAuthConfig,
  options: { since?: string; fetcher?: typeof fetch; nowMs?: number } = {},
): Promise<ClientTrafficSummary[]> {
  const access = getOrganizationAccess(session, organizationId);
  if (!access || !access.capabilities.includes('network:read')) throw new Error('organization_network_read_denied');
  if (!config.supabaseUrl || !config.serviceRoleKey) throw new Error('organization_data_not_configured');
  if (!UUID.test(organizationId)) throw new Error('invalid_organization_id');
  const nowMs = options.nowMs ?? Date.now();
  const since = options.since ?? new Date(nowMs - 24 * 60 * 60 * 1000).toISOString();
  const sinceMs = Date.parse(since);
  if (!Number.isFinite(sinceMs) || sinceMs > nowMs || sinceMs < nowMs - 7 * 24 * 60 * 60 * 1000) {
    throw new Error('invalid_traffic_window');
  }
  let baseUrl: URL;
  try {
    baseUrl = new URL(config.supabaseUrl);
    if ((baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost') || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) throw new Error();
  } catch { throw new Error('invalid_supabase_url'); }

  const url = new URL('/rest/v1/skylink_client_traffic_samples', baseUrl);
  url.searchParams.set('select', 'client_id,rx_bytes,tx_bytes,observed_at,observation_source');
  url.searchParams.set('organization_id', `eq.${organizationId}`);
  url.searchParams.set('observed_at', `gte.${new Date(sinceMs).toISOString()}`);
  url.searchParams.set('order', 'client_id.asc,observed_at.asc');
  url.searchParams.set('limit', String(MAX_ROWS));
  const fetcher = options.fetcher ?? fetch;
  const response = await fetcher(url.toString(), {
    headers: { apikey: config.serviceRoleKey, Authorization: `Bearer ${config.serviceRoleKey}`, Accept: 'application/json' },
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new Error('organization_traffic_lookup_failed'); });
  if (!response.ok) throw new Error('organization_traffic_lookup_failed');
  const rows = await response.json().catch(() => null) as unknown;
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) throw new Error('invalid_organization_traffic_response');
  return summarizeClientTraffic(rows as TrafficSample[]);
}
