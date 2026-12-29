import type {
  AdapterCapability, AdapterContext, AdapterDevice, AdapterHealth,
  NetworkAdapter, NetworkClient, NetworkCommand, NetworkMetric,
} from './types.js';

export interface OpenWrtAdapterConfig {
  baseUrl: string;
  username: string;
  password: string;
  fetcher?: typeof fetch;
  now?: () => Date;
}

type UbusEnvelope = [number, string, Record<string, unknown>];
const CAPABILITIES: ReadonlySet<AdapterCapability> = new Set(['health.read', 'inventory.read']);
const MAX_TIMEOUT_MS = 15_000;

function safeBaseUrl(value: string): string {
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password
    || parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new Error('OpenWrt endpoint must be an HTTPS origin without embedded credentials or path.');
  }
  return parsed.origin;
}

/** Read-only ubus adapter. Construct only with server-resolved secrets. */
export function createOpenWrtAdapter(config: OpenWrtAdapterConfig): NetworkAdapter {
  const baseUrl = safeBaseUrl(config.baseUrl);
  if (!config.username.trim() || !config.password) throw new Error('OpenWrt credentials are required.');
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
    const payload = await response.json() as UbusEnvelope[];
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
          source: 'simulated',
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
    async listClients(_context: AdapterContext): Promise<NetworkClient[]> { return []; },
    async readMetrics(_context: AdapterContext): Promise<NetworkMetric[]> { return []; },
    async executeCommand(_context: AdapterContext, _command: NetworkCommand) {
      return {
        accepted: false as const, executed: false as const, code: 'unsupported' as const,
        message: 'OpenWrt write operations are not enabled in this adapter.',
      };
    },
  };
}
