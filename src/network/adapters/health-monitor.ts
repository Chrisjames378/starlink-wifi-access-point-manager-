import type { AdapterContext, AdapterHealth, NetworkAdapter } from './types.js';
import { checkAdapterHealth } from './health-check.js';

export interface HealthMonitorTarget {
  adapter: Pick<NetworkAdapter, 'vendor' | 'health'>;
  context: AdapterContext;
}

export interface HealthMonitorResult {
  vendor: string;
  deviceId: string;
  organizationId: string;
  siteId: string;
  health: AdapterHealth;
}

export interface HealthMonitorOptions {
  concurrency?: number;
  timeoutMs?: number;
}

/** Runs read-only health checks with bounded parallelism. */
export async function monitorNetworkHealth(
  targets: readonly HealthMonitorTarget[],
  options: HealthMonitorOptions = {},
): Promise<HealthMonitorResult[]> {
  const concurrency = Math.max(1, Math.min(Math.floor(options.concurrency ?? 4), 16));
  const results: HealthMonitorResult[] = new Array(targets.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = nextIndex++;
      if (index >= targets.length) return;
      const target = targets[index];
      const health = await checkAdapterHealth(target.adapter, target.context, {
        ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
      });
      results[index] = {
        vendor: target.adapter.vendor,
        deviceId: target.context.deviceId,
        organizationId: target.context.organizationId,
        siteId: target.context.siteId,
        health,
      };
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, () => worker()));
  return results;
}
