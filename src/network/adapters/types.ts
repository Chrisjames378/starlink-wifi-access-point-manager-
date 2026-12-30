export type NetworkVendor =
  | 'starlink'
  | 'openwrt'
  | 'mikrotik'
  | 'unifi'
  | 'omada'
  | 'cisco'
  | 'aruba'
  | 'ruckus'
  | 'cambium'
  | 'grandstream'
  | 'glinet'
  | 'pfsense'
  | 'opnsense'
  | 'other';

export type TelemetrySource = 'live' | 'cached' | 'estimated' | 'simulated';

export type AdapterCapability =
  | 'health.read'
  | 'inventory.read'
  | 'clients.read'
  | 'traffic.read'
  | 'wireless.read'
  | 'qos.read'
  | 'qos.write'
  | 'client.block'
  | 'client.unblock'
  | 'configuration.write';

export interface AdapterDevice {
  id: string;
  vendor: NetworkVendor;
  model?: string;
  name: string;
  connectionState: 'online' | 'offline' | 'degraded' | 'error';
  lastSeenAt?: string;
  source: TelemetrySource;
}

export interface AdapterHealth {
  state: 'online' | 'offline' | 'degraded' | 'error';
  checkedAt: string;
  latencyMs?: number;
  message?: string;
  source: TelemetrySource;
}

export interface NetworkClient {
  id: string;
  macAddress: string;
  hostname?: string;
  ipAddress?: string;
  connected: boolean;
  rxBytes?: number;
  txBytes?: number;
  source: TelemetrySource;
  observedAt: string;
}

export interface NetworkMetric {
  name: string;
  value: number;
  unit: string;
  source: TelemetrySource;
  observedAt: string;
}

export interface AdapterContext {
  deviceId: string;
  organizationId: string;
  siteId: string;
  // Credentials are resolved by the server-side secret manager, never from browser input.
  credentialRef?: string;
  timeoutMs: number;
  // Optional cancellation signal for bounded probes and caller disconnects.
  signal?: AbortSignal;
}

export type NetworkCommand =
  | { type: 'client.block'; macAddress: string; reason: string }
  | { type: 'client.unblock'; macAddress: string; reason: string }
  | { type: 'qos.set'; profile: 'voice' | 'balanced' | 'bulk'; reason: string };

export type CommandResult =
  | { accepted: true; executed: true; vendorRequestId?: string; completedAt: string }
  | { accepted: false; executed: false; code: 'unsupported' | 'not_authorized' | 'not_configured' | 'validation_error'; message: string };

export interface NetworkAdapter {
  readonly vendor: NetworkVendor;
  readonly capabilities: ReadonlySet<AdapterCapability>;
  health(context: AdapterContext): Promise<AdapterHealth>;
  listDevices(context: AdapterContext): Promise<AdapterDevice[]>;
  listClients(context: AdapterContext): Promise<NetworkClient[]>;
  readMetrics(context: AdapterContext): Promise<NetworkMetric[]>;
  executeCommand(context: AdapterContext, command: NetworkCommand): Promise<CommandResult>;
}

export const MAC_ADDRESS_PATTERN = /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/;

export function validateMacAddress(value: string): boolean {
  return MAC_ADDRESS_PATTERN.test(value.trim().toUpperCase());
}
