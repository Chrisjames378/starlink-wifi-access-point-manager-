import type { AdapterContext, NetworkAdapter, NetworkClient } from '../network/adapters/types.js';
import { validateMacAddress } from '../network/adapters/types.js';

export interface ClientIngestionConfig {
  supabaseUrl: string;
  serviceRoleKey: string;
}

export interface ClientIngestionResult {
  clientsUpserted: number;
  trafficSamplesInserted: number;
  observationsSubmitted: number;
  skippedNonLive: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeIpv4(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const parts = value.split('.');
  if (parts.length !== 4 || parts.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  const octets = parts.map(Number);
  if (octets[0] === 0 || octets[0] === 127 || octets[0] >= 224 || octets.every(part => part === 255)) return null;
  return octets.join('.');
}

function normalizeObservation(client: NetworkClient): Record<string, unknown> | null {
  if (client.source !== 'live' || client.connected !== true) return null;
  const mac = typeof client.macAddress === 'string' ? client.macAddress.trim().toUpperCase() : '';
  if (!validateMacAddress(mac) || typeof client.observedAt !== 'string' || !Number.isFinite(Date.parse(client.observedAt))) return null;
  const observedAt = new Date(client.observedAt).toISOString();
  if (Date.parse(observedAt) > Date.now() + 60_000) return null;
  const rx = client.rxBytes;
  const tx = client.txBytes;
  const validRx = Number.isSafeInteger(rx) && (rx as number) >= 0;
  const validTx = Number.isSafeInteger(tx) && (tx as number) >= 0;
  return {
    mac_address: mac,
    hostname: typeof client.hostname === 'string' ? client.hostname.trim().slice(0, 253) || null : null,
    ip_address: safeIpv4(client.ipAddress),
    observed_at: observedAt,
    ...(validRx && validTx ? { rx_bytes: rx, tx_bytes: tx } : {}),
  };
}

/**
 * Trusted server-only ingestion. The caller must obtain adapter/context from
 * server configuration and resolve router credentials outside this function.
 */
export async function ingestOpenWrtClientObservations(
  adapter: NetworkAdapter,
  context: AdapterContext,
  config: ClientIngestionConfig,
  fetcher: typeof fetch = fetch,
): Promise<ClientIngestionResult> {
  if (adapter.vendor !== 'openwrt' || !adapter.capabilities.has('clients.read')) throw new Error('client_ingestion_adapter_unsupported');
  if (!UUID.test(context.organizationId) || !UUID.test(context.siteId) || !UUID.test(context.deviceId)) {
    throw new Error('client_ingestion_scope_invalid');
  }
  if (!config.supabaseUrl || !config.serviceRoleKey) throw new Error('client_ingestion_not_configured');
  let baseUrl: URL;
  try {
    baseUrl = new URL(config.supabaseUrl);
    if ((baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost') || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) throw new Error('invalid_supabase_url');
  } catch { throw new Error('client_ingestion_not_configured'); }

  let clients: NetworkClient[];\n  try { clients = await adapter.listClients(context); }\n  catch { throw new Error('client_ingestion_adapter_failed'); }
  if (!Array.isArray(clients)) throw new Error('client_ingestion_adapter_response_invalid');
  const unique = new Map<string, Record<string, unknown>>();
  let skippedNonLive = 0;
  for (const client of clients.slice(0, 500)) {
    const normalized = normalizeObservation(client);
    if (!normalized) { skippedNonLive++; continue; }
    unique.set(String(normalized.mac_address).toLowerCase(), normalized);
  }
  const observations = [...unique.values()];
  if (observations.length === 0) {
    return { clientsUpserted: 0, trafficSamplesInserted: 0, observationsSubmitted: 0, skippedNonLive };
  }

  const rpcUrl = new URL('/rest/v1/rpc/skylink_ingest_client_observations', baseUrl);
  let response: Response;
  try {
    response = await fetcher(rpcUrl.toString(), {
      method: 'POST',
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        p_organization_id: context.organizationId,
        p_site_id: context.siteId,
        p_access_point_id: context.deviceId,
        p_observations: observations,
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
  } catch { throw new Error('client_ingestion_persistence_failed'); }
  if (!response.ok) throw new Error('client_ingestion_persistence_failed');
  let result: unknown;
  try { result = await response.json(); } catch { throw new Error('client_ingestion_response_invalid'); }
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('client_ingestion_response_invalid');
  const counts = result as Record<string, unknown>;
  if (!Number.isSafeInteger(counts.clients_upserted) || !Number.isSafeInteger(counts.traffic_samples_inserted) ||
      (counts.clients_upserted as number) < 0 || (counts.traffic_samples_inserted as number) < 0 ||
      (counts.clients_upserted as number) > observations.length || (counts.traffic_samples_inserted as number) > observations.length) {
    throw new Error('client_ingestion_response_invalid');
  }
  return {
    clientsUpserted: counts.clients_upserted as number,
    trafficSamplesInserted: counts.traffic_samples_inserted as number,
    observationsSubmitted: observations.length,
    skippedNonLive,
  };
}
