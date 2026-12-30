import type { CustomerAuthConfig, CustomerSession } from './customer-auth.js';
import { getOrganizationAccess } from './org-permissions.js';

export interface OrganizationNetworkClient {
  id: string;
  siteId: string;
  accessPointId: string | null;
  macAddress: string;
  hostname: string | null;
  ipAddress: string | null;
  vendorHint: string | null;
  observationSource: 'live' | 'cached' | 'estimated' | 'simulated';
  firstSeenAt: string;
  lastSeenAt: string | null;
  updatedAt: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAC = /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i;
const SOURCES = new Set(['live', 'cached', 'estimated', 'simulated']);

function validIp(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 45) return null;
  // Postgres inet is authoritative; this conservative filter prevents control chars and markup.
  if (!/^[0-9a-f:.]+$/i.test(value) || !value.includes('.')) return null;
  const octets = value.split('.');
  if (octets.length !== 4 || octets.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  const nums = octets.map(Number);
  if (nums[0] === 0 || nums[0] === 127 || nums[0] >= 224 || nums.every(n => n === 255)) return null;
  return nums.join('.');
}

export async function listOrganizationClients(
  session: CustomerSession,
  organizationId: string,
  config: CustomerAuthConfig,
  fetcher: typeof fetch = fetch,
): Promise<OrganizationNetworkClient[]> {
  const access = getOrganizationAccess(session, organizationId);
  if (!access || !access.capabilities.includes('network:read')) throw new Error('organization_network_read_denied');
  if (!config.supabaseUrl || !config.serviceRoleKey) throw new Error('organization_data_not_configured');
  let baseUrl: URL;
  try { baseUrl = new URL(config.supabaseUrl); } catch { throw new Error('invalid_supabase_url'); }
  if (baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost') throw new Error('invalid_supabase_url');

  const url = new URL('/rest/v1/skylink_network_clients', baseUrl);
  url.searchParams.set('select', 'id,site_id,access_point_id,mac_address,hostname,ip_address,vendor_hint,observation_source,first_seen_at,last_seen_at,updated_at');
  url.searchParams.set('organization_id', `eq.${organizationId}`);
  url.searchParams.set('order', 'last_seen_at.desc.nullslast');
  url.searchParams.set('limit', '200');
  const response = await fetcher(url.toString(), {
    headers: { apikey: config.serviceRoleKey, Authorization: `Bearer ${config.serviceRoleKey}`, Accept: 'application/json' },
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new Error('organization_client_lookup_failed'); });
  if (!response.ok) throw new Error('organization_client_lookup_failed');
  const rows = await response.json() as Array<Record<string, unknown>>;
  if (!Array.isArray(rows)) throw new Error('invalid_organization_client_response');
  return rows.flatMap(row => {
    if (typeof row.id !== 'string' || !UUID.test(row.id) ||
      typeof row.site_id !== 'string' || !UUID.test(row.site_id) ||
      (row.access_point_id !== null && row.access_point_id !== undefined && (typeof row.access_point_id !== 'string' || !UUID.test(row.access_point_id))) ||
      typeof row.mac_address !== 'string' || !MAC.test(row.mac_address) ||
      typeof row.first_seen_at !== 'string' || !Number.isFinite(Date.parse(row.first_seen_at)) ||
      typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at)) ||
      typeof row.observation_source !== 'string' || !SOURCES.has(row.observation_source)) return [];
    const lastSeenAt = typeof row.last_seen_at === 'string' && Number.isFinite(Date.parse(row.last_seen_at)) ? row.last_seen_at : null;
    return [{
      id: row.id, siteId: row.site_id, accessPointId: typeof row.access_point_id === 'string' ? row.access_point_id : null,
      macAddress: row.mac_address.toUpperCase(),
      hostname: typeof row.hostname === 'string' ? row.hostname.slice(0, 253) : null,
      ipAddress: validIp(row.ip_address),
      vendorHint: typeof row.vendor_hint === 'string' ? row.vendor_hint.slice(0, 80) : null,
      observationSource: row.observation_source as OrganizationNetworkClient['observationSource'],
      firstSeenAt: row.first_seen_at, lastSeenAt, updatedAt: row.updated_at,
    }];
  });
}
