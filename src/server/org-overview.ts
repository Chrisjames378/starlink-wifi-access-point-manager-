import type { CustomerAuthConfig, CustomerSession } from './customer-auth.js';
import { listOrganizationDevices, type OrganizationDevice } from './org-network.js';
import { listOrganizationSites, type OrganizationSite } from './org-sites.js';
import { listOrganizationClients, type OrganizationNetworkClient } from './org-clients.js';

export interface OrganizationNetworkOverview {
  sites: OrganizationSite[];
  devices: OrganizationDevice[];
  clients: OrganizationNetworkClient[];
}

export async function getOrganizationNetworkOverview(
  session: CustomerSession,
  organizationId: string,
  config: CustomerAuthConfig,
  fetcher: typeof fetch = fetch,
): Promise<OrganizationNetworkOverview> {
  const [sites, devices, clients] = await Promise.all([
    listOrganizationSites(session, organizationId, config, fetcher),
    listOrganizationDevices(session, organizationId, config, fetcher),
    listOrganizationClients(session, organizationId, config, fetcher),
  ]);
  return { sites, devices, clients };
}
