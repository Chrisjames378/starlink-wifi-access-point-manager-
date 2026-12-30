import { describe, expect, test } from 'bun:test';
import { securityHeaders } from '../src/server/security-headers.js';

describe('SkyLink browser security headers', () => {
  test('sets defensive headers and continues the middleware chain', () => {
    const headers = new Map();
    let nextCalled = false;
    const response = { setHeader: (name, value) => headers.set(name.toLowerCase(), value) };
    securityHeaders({}, response, () => { nextCalled = true; });
    expect(nextCalled).toBe(true);
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('x-xss-protection')).toBe('0');
    expect(headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=(self)');
  });
});
