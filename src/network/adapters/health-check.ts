import type { AdapterContext, AdapterHealth, NetworkAdapter, TelemetrySource } from './types.js';

const SOURCES = new Set<TelemetrySource>(['live', 'cached', 'estimated', 'simulated']);
const STATES = new Set(['online', 'offline', 'degraded', 'error']);

export interface AdapterHealthCheckOptions {
  timeoutMs?: number;
  now?: () => Date;
}

/** Executes a bounded, cancellable health probe and normalizes failures. */
export async function checkAdapterHealth(
  adapter: Pick<NetworkAdapter, 'health'>,
  context: AdapterContext,
  options: AdapterHealthCheckOptions = {},
): Promise<AdapterHealth> {
  const timeoutMs = Math.max(250, Math.min(options.timeoutMs ?? context.timeoutMs, 15_000));
  const now = options.now ?? (() => new Date());
  const controller = new AbortController();
  const signal = context.signal
    ? AbortSignal.any([context.signal, controller.signal])
    : controller.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  let abortListener: (() => void) | undefined;

  try {
    const aborted = new Promise<never>((_, reject) => {
      abortListener = () => reject(signal.reason ?? new Error('adapter_health_aborted'));
      if (signal.aborted) abortListener();
      else signal.addEventListener('abort', abortListener, { once: true });
    });
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort(new Error('adapter_health_timeout'));
        reject(new Error('adapter_health_timeout'));
      }, timeoutMs);
    });
    const result = await Promise.race([
      adapter.health({ ...context, signal }),
      timeout,
      aborted,
    ]);
    if (!result || !STATES.has(result.state) || !SOURCES.has(result.source)
      || typeof result.checkedAt !== 'string' || !Number.isFinite(Date.parse(result.checkedAt))
      || (result.latencyMs !== undefined && (!Number.isFinite(result.latencyMs) || result.latencyMs < 0 || result.latencyMs > 120_000))) {
      return {
        state: 'error',
        checkedAt: now().toISOString(),
        message: 'Adapter returned an invalid health response.',
        source: 'simulated',
      };
    }
    return {
      state: result.state,
      checkedAt: result.checkedAt,
      ...(result.latencyMs === undefined ? {} : { latencyMs: result.latencyMs }),
      ...(typeof result.message === 'string' ? { message: result.message.slice(0, 240) } : {}),
      source: result.source,
    };
  } catch {
    return {
      state: 'error',
      checkedAt: now().toISOString(),
      message: timedOut ? 'Adapter health check timed out.' : 'Adapter health check cancelled or failed.',
      source: 'simulated',
    };
  } finally {
    if (timer) clearTimeout(timer);
    if (abortListener) signal.removeEventListener('abort', abortListener);
  }
}
