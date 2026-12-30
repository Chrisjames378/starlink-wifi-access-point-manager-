export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

interface WindowEntry { windowStart: number; count: number; }

/** Bounded in-process fixed-window limiter. Use a shared store for multi-instance deployments. */
export function createFixedWindowRateLimiter(options: {
  windowMs: number;
  maxAttempts: number;
  maxKeys?: number;
  now?: () => number;
}) {
  const { windowMs, maxAttempts, now = Date.now } = options;
  const maxKeys = options.maxKeys ?? 10_000;
  if (!Number.isSafeInteger(windowMs) || windowMs < 1
    || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1
    || !Number.isSafeInteger(maxKeys) || maxKeys < 1) {
    throw new Error('Invalid rate-limit configuration.');
  }
  const entries = new Map<string, WindowEntry>();
  return {
    check(key: string): RateLimitDecision {
      if (!key || key.length > 512) return { allowed: false, retryAfterSeconds: Math.ceil(windowMs / 1000) };
      const timestamp = now();
      for (const [storedKey, entry] of entries) {
        if (timestamp - entry.windowStart >= windowMs || timestamp < entry.windowStart) entries.delete(storedKey);
      }
      let entry = entries.get(key);
      if (!entry || timestamp - entry.windowStart >= windowMs || timestamp < entry.windowStart) {
        if (!entry && entries.size >= maxKeys) {
          const oldest = entries.keys().next();
          if (!oldest.done) entries.delete(oldest.value);
        }
        entry = { windowStart: timestamp, count: 0 };
        entries.set(key, entry);
      } else {
        // Refresh insertion order so eviction targets the least recently used active key.
        entries.delete(key);
        entries.set(key, entry);
      }
      if (entry.count >= maxAttempts) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((entry.windowStart + windowMs - timestamp) / 1000)),
        };
      }
      entry.count += 1;
      return { allowed: true, retryAfterSeconds: 0 };
    },
    size(): number { return entries.size; },
  };
}
