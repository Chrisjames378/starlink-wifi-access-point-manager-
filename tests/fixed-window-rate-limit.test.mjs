import { describe, expect, test } from 'bun:test';
import { createFixedWindowRateLimiter } from '../src/server/fixed-window-rate-limit.ts';

describe('bounded fixed-window rate limiter', () => {
  test('allows the configured number of attempts and returns retry time', () => {
    let now = 1000;
    const limiter = createFixedWindowRateLimiter({ windowMs: 60_000, maxAttempts: 2, now: () => now });
    expect(limiter.check('client').allowed).toBe(true);
    expect(limiter.check('client').allowed).toBe(true);
    expect(limiter.check('client')).toEqual({ allowed: false, retryAfterSeconds: 60 });
    now += 60_000;
    expect(limiter.check('client').allowed).toBe(true);
  });

  test('expires old keys and bounds memory without clearing active entries', () => {
    let now = 0;
    const limiter = createFixedWindowRateLimiter({ windowMs: 1000, maxAttempts: 1, maxKeys: 2, now: () => now });
    limiter.check('a');
    limiter.check('b');
    limiter.check('c');
    expect(limiter.size()).toBe(2);
    expect(limiter.check('c').allowed).toBe(false);
    now = 1000;
    expect(limiter.check('d').allowed).toBe(true);
    expect(limiter.size()).toBeLessThanOrEqual(2);
  });

  test('rejects invalid keys and invalid configuration', () => {
    const limiter = createFixedWindowRateLimiter({ windowMs: 1000, maxAttempts: 1 });
    expect(limiter.check('')).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(() => createFixedWindowRateLimiter({ windowMs: 0, maxAttempts: 1 })).toThrow();
  });

  test('handles a backwards clock by starting a fresh window', () => {
    let now = 1000;
    const limiter = createFixedWindowRateLimiter({ windowMs: 1000, maxAttempts: 1, now: () => now });
    limiter.check('a');
    now = 500;
    expect(limiter.check('a').allowed).toBe(true);
  });
});
