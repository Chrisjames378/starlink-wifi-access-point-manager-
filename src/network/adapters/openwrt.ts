import type {
  AdapterCapability, AdapterContext, AdapterDevice, AdapterHealth,
  NetworkAdapter, NetworkClient, NetworkCommand, NetworkMetric,
} from './types.js';
import { validateMacAddress } from './types.js';
import { readBoundedJson } from './http-json.js';

export interface OpenWrtAdapterConfig {
  baseUrl: string;
  username: string;
  password: string;
  fetcher?: typeof fetch;
  now?: () => Date;
}

type UbusEnvelope = [number, string, Record<string, unknown>];
const CAPABILITIES: ReadonlySet<AdapterCapability> = new Set([
  'health.read', 'inventory.read', 'clients.read', 'wireless.read',
]);
const MAX_TIMEOUT_MS = 15_000;
const MAX_WIRELESS_INTERFACES = 16;

function safeBaseUrl(value: string): string {
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password
    || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('OpenWrt endpoint must be an HTTPS origin without embedded credentials or path.');
  }
  return parsed.origin;
}

function safeInterfaceName(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-zA-Z0-9_.-]{1,15}$/.test(value) ? value : undefined;
}

function readCounter(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  return undefined;
}

function validIpv4(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 45) return undefined;
  const parts = value.split('.');
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return undefined;
  const octets = parts.map(Number);
  // DHCP client addresses must be unicast host addresses, not unspecified,
  // loopback, multicast, or limited broadcast values.
  if (octets[0] === 0 || octets[0] === 127 || octets[0] >= 224
    || octets.every((octet) => octet === 255)) return undefined;
  return octets.join('.');
}

function readLeaseIndex(payload: Record<string, unknown>): Map<string, { hostname?: string; ipAddress?: string }> {
  const result = new Map<string, { hostname?: string; ipAddress?: string }>();
  const leases = payload.leases;
  if (!Array.isArray(leases)) return result;
  for (const raw of leases.slice(0, 2048)) {
    if (!raw || typeof raw !== 'object') continue;
    const lease = raw as Record<string, unknown>;
    const mac = typeof lease.macaddr === 'string' ? lease.macaddr.trim().toUpperCase() : '';
    if (!validateMacAddress(mac)) continue;
    const hostname = typeof lease.hostname === 'string' && lease.hostname.trim()
      ? lease.hostname.trim().slice(0, 100) : undefined;
    const ipAddress = validIpv4(lease.ipaddr);
    const key = mac.toLowerCase();
    const previous = result.get(key);
    result.set(key, {
      ...(hostname || previous?.hostname ? { hostname: hostname ?? previous?.hostname } : {}),
      ...(ipAddress || previous?.ipAddress ? { ipAddress: ipAddress ?? previous?.ipAddress } : {}),
    });
  }
  return result;
}

function readClientBytes(client: Record<string, unknown>, direction: 'rx' | 'tx'): number | undefined {
  const direct = readCounter(client[direction]);
  if (direct !== undefined) return direct;
  const counters = client.bytes;
  if (counters && typeof counters === 'object') {
    const nested = readCounter((counters as Record<string, unknown>)[direction]);
    if (nested !== undefined) return nested;
  }
  const detailed = client[direction];
  if (detailed && typeof detailed === 'object') {
    return readCounter((detailed as Record<string, unknown>).bytes);
  }
  return undefined;
}

/** Read-only ubus adapter. Construct only with server-resolved secrets. */
export function createOpenWrtAdapter(config: OpenWrtAdapterConfig): NetworkAdapter {
  const baseUrl = safeBaseUrl(config.baseUrl);
  if (typeof config.username !== 'string' || typeof config.password !== 'string'
    || !config.username.trim() || !config.password
    || config.username.length > 128 || config.password.length > 256
    || /[\u0000-\u001f\u007f]/.test(config.username)
    || /[\u0000-\u001f\u007f]/.test(config.password)) {
    throw new Error('OpenWrt credentials are missing or invalid.');
  }
  const fetcher = config.fetcher ?? fetch;
  const now = config.now ?? (() => new Date());

  async function post(body: unknown, timeoutMs: number, parentSignal?: AbortSignal): Promise<UbusEnvelope[]> {
    const timeoutSignal = AbortSignal.timeout(Math.max(250, Math.min(timeoutMs, MAX_TIMEOUT_MS)));
    const signal = parentSignal ? AbortSignal.any([parentSignal, timeoutSignal]) : timeoutSignal;
    const response = await fetcher(baseUrl + '/ubus', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      cache: 'no-store',
      redirect: 'error',
      signal,
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error('OpenWrt RPC request failed.');
    const payload = await readBoundedJson(response, 1_048_576) as UbusEnvelope[];
    if (!Array.isArray(payload) || !Array.isArray(payload[0])) throw new Error('Invalid OpenWrt RPC response.');
    return payload;
  }

  async function login(timeoutMs: number, signal?: AbortSignal): Promise<string> {
    const body = await post([
      '00000000000000000000000000000000',
      'session',
      'login',
      { username: config.username, password: config.password, timeout: 60 },
    ], timeoutMs, signal);
    const token = body[0]?.[2]?.ubus_rpc_session;
    if (typeof token !== 'string' || token.length < 16 || token.length > 128) {
      throw new Error('OpenWrt authentication response was invalid.');
    }
    return token;
  }

  async function rpc<T extends Record<string, unknown>>(
    session: string, object: string, method: string, args: Record<string, unknown>,
    timeoutMs: number, signal?: AbortSignal,
  ): Promise<T> {
    const body = await post([session, object, method, args], timeoutMs, signal);
    const envelope = body[0];
    if (envelope[0] !== 0 || !envelope[2] || typeof envelope[2] !== 'object') {
      throw new Error('OpenWrt RPC method failed.');
    }
    return envelope[2] as T;
  }

  async function inspect(context: AdapterContext) {
    const session = await login(context.timeoutMs, context.signal);
    const [board] = await Promise.all([
      rpc(session, 'system', 'board', {}, context.timeoutMs, context.signal),
      rpc(session, 'system', 'info', {}, context.timeoutMs, context.signal),
    ]);
    const hostname = typeof board.hostname === 'string' ? board.hostname.slice(0, 100) : 'OpenWrt router';
    const model = typeof board.model === 'string' ? board.model.slice(0, 120) : undefined;
    return { hostname, model };
  }

  async function readWirelessClients(context: AdapterContext): Promise<NetworkClient[]> {
    const session = await login(context.timeoutMs, context.signal);
    const wireless = await rpc(session, 'network.wireless', 'status', {}, context.timeoutMs, context.signal);
    const radios = wireless.radios;
    if (!radios || typeof radios !== 'object' || Array.isArray(radios)) return [];

    const interfaces: string[] = [];
    for (const radio of Object.values(radios as Record<string, unknown>)) {
      if (!radio || typeof radio !== 'object') continue;
      const entries = (radio as Record<string, unknown>).interfaces;
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const item = entry as Record<string, unknown>;
        if (item.up !== true) continue;
        const ifname = safeInterfaceName(item.ifname);
        if (ifname && !interfaces.includes(ifname)) interfaces.push(ifname);
        if (interfaces.length >= MAX_WIRELESS_INTERFACES) break;
      }
      if (interfaces.length >= MAX_WIRELESS_INTERFACES) break;
    }

    const leases = new Map<string, { hostname?: string; ipAddress?: string }>();
    try {
      const leasePayload = await rpc(session, 'dhcp', 'ipv4leases', {}, context.timeoutMs, context.signal);
      for (const [mac, lease] of readLeaseIndex(leasePayload)) leases.set(mac, lease);
    } catch (error) {
      if (context.signal?.aborted) throw error;
      // DHCP lease access is optional; wireless association remains independently useful.
    }

    const found = new Map<string, NetworkClient>();
    for (const ifname of interfaces) {
      let response: Record<string, unknown>;
      try {
        response = await rpc(session, `hostapd.${ifname}`, 'get_clients', {}, context.timeoutMs, context.signal);
      } catch (error) {
        if (context.signal?.aborted) throw error;
        continue;
      }
      const clients = response.clients;
      if (!clients || typeof clients !== 'object' || Array.isArray(clients)) continue;
      for (const [rawMac, rawClient] of Object.entries(clients as Record<string, unknown>)) {
        const macAddress = rawMac.trim().toUpperCase();
        if (!validateMacAddress(macAddress) || !rawClient || typeof rawClient !== 'object') continue;
        const detail = rawClient as Record<string, unknown>;
        const key = macAddress.toLowerCase();
        const rxBytes = readClientBytes(detail, 'rx');
        const txBytes = readClientBytes(detail, 'tx');
        const lease = leases.get(key);
        found.set(key, {
          id: key,
          macAddress,
          ...(lease?.hostname ? { hostname: lease.hostname } : {}),
          ...(lease?.ipAddress ? { ipAddress: lease.ipAddress } : {}),
          connected: true,
          ...(rxBytes === undefined ? {} : { rxBytes }),
          ...(txBytes === undefined ? {} : { txBytes }),
          source: 'live',
          observedAt: now().toISOString(),
        });
      }
    }
    return [...found.values()];
  }

  return {
    vendor: 'openwrt',
    capabilities: CAPABILITIES,
    async health(context: AdapterContext): Promise<AdapterHealth> {
      const started = Date.now();
      try {
        await inspect(context);
        return {
          state: 'online', checkedAt: now().toISOString(),
          latencyMs: Math.max(0, Date.now() - started),
          message: 'Authenticated read-only OpenWrt system checks succeeded.', source: 'live',
        };
      } catch {
        return {
          state: 'error', checkedAt: now().toISOString(),
          message: 'OpenWrt health check failed; verify endpoint, credentials and network access.',
          // The failed response is still the result of a real provider probe, not simulated telemetry.
          source: 'live',
        };
      }
    },
    async listDevices(context: AdapterContext): Promise<AdapterDevice[]> {
      const device = await inspect(context);
      return [{
        id: context.deviceId, vendor: 'openwrt',
        ...(device.model ? { model: device.model } : {}),
        name: device.hostname, connectionState: 'online',
        lastSeenAt: now().toISOString(), source: 'live',
      }];
    },
    async listClients(context: AdapterContext): Promise<NetworkClient[]> {
      return readWirelessClients(context);
    },
    async readMetrics(_context: AdapterContext): Promise<NetworkMetric[]> { return []; },
    async executeCommand(_context: AdapterContext, _command: NetworkCommand) {
      return {
        accepted: false as const, executed: false as const, code: 'unsupported' as const,
        message: 'OpenWrt write operations are not enabled in this adapter.',
      };
    },
  };
}
