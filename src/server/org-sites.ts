import type { CustomerAuthConfig, CustomerSession } from './customer-auth.js';
import { getOrganizationAccess } from './org-permissions.js';

export interface OrganizationSite {
  id: string;
  name: string;
  timezone: string;
  createdAt: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listOrganizationSites(
  session: CustomerSession,
  organizationId: string,
  config: CustomerAuthConfig,
  fetcher: typeof fetch = fetch,
): Promise<OrganizationSite[]> {
  const access = getOrganizationAccess(session, organizationId);
  if (!access || !access.capabilities.includes('network:read')) {
    throw new Error('organization_network_read_denied');
  }

  if (!config.supabaseUrl || !config.serviceRoleKey) throw new Error('organization_data_not_configured');
  let baseUrl: URL;
  try { baseUrl = new URL(config.supabaseUrl); } catch { throw new Error('invalid_supabase_url'); }
  if (baseUrl.protocol !== 'https:' && baseUrl.hostname !== 'localhost') {
    throw new Error('invalid_supabase_url');
  }
  const url = new URL('/rest/v1/skylink_sites', baseUrl);
  url.searchParams.set('select', 'id,name,timezone,created_at');
  url.searchParams.set('organization_id', `eq.${organizationId}`);
  url.searchParams.set('order', 'name.asc');
  url.searchParams.set('limit', '100');

  const response = await fetcher(url.toString(), {
    headers: {
      apikey: config.serviceRoleKey,
      Authorization: `Bearer ${config.serviceRoleKey}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new Error('organization_site_lookup_failed'); });
  if (!response.ok) throw new Error('organization_site_lookup_failed');
  const rows = await response.json() as Array<Record<string, unknown>>;
  if (!Array.isArray(rows)) throw new Error('invalid_organization_site_response');

  return rows.flatMap((row) => {
    if (typeof row.id !== 'string' || !UUID_PATTERN.test(row.id)
      || typeof row.name !== 'string' || !row.name.trim()
      || typeof row.timezone !== 'string' || !row.timezone.trim()
      || typeof row.created_at !== 'string') return [];
    return [{
      id: row.id,
      name: row.name.trim().slice(0, 120),
      timezone: row.timezone.trim().slice(0, 80),
      createdAt: row.created_at.slice(0, 40),
    }];
  });
}
