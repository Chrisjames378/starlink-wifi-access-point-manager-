import type { NetworkAdapter, NetworkVendor } from './types.js';

const supportedVendors: readonly NetworkVendor[] = [
  'starlink',
  'openwrt',
  'mikrotik',
  'unifi',
  'omada',
  'cisco',
  'aruba',
  'ruckus',
  'cambium',
  'grandstream',
  'glinet',
  'pfsense',
  'opnsense',
  'other',
];

/**
 * Registry intentionally starts empty. A vendor is only reported as integrated
 * after a real adapter is registered and its capability/contract tests pass.
 */
export class NetworkAdapterRegistry {
  private readonly adapters = new Map<NetworkVendor, NetworkAdapter>();

  register(adapter: NetworkAdapter): void {
    if (!supportedVendors.includes(adapter.vendor)) {
      throw new Error(`Unsupported network vendor: ${adapter.vendor}`);
    }
    if (this.adapters.has(adapter.vendor)) {
      throw new Error(`A network adapter is already registered for ${adapter.vendor}`);
    }
    this.adapters.set(adapter.vendor, adapter);
  }

  get(vendor: NetworkVendor): NetworkAdapter | undefined {
    return this.adapters.get(vendor);
  }

  availability(): Array<{ vendor: NetworkVendor; integrated: boolean; capabilities: string[] }> {
    return supportedVendors.map((vendor) => {
      const adapter = this.adapters.get(vendor);
      return {
        vendor,
        integrated: Boolean(adapter),
        capabilities: adapter ? [...adapter.capabilities] : [],
      };
    });
  }
}

export const networkAdapters = new NetworkAdapterRegistry();
