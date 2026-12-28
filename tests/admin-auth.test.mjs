import { describe, expect, test } from 'bun:test';
import { hasValidAdminToken } from '../src/server/admin-auth.js';

const sample = 'sample-test-administrator-token-long-enough';

describe('SkyLink privileged API authentication', () => {
  test('accepts an exact bearer token with a sufficiently long configured secret', () => {
    expect(hasValidAdminToken('Bearer ' + sample, sample)).toBe(true);
  });
  test('rejects missing, malformed and incorrect credentials', () => {
    expect(hasValidAdminToken(undefined, sample)).toBe(false);
    expect(hasValidAdminToken(sample, sample)).toBe(false);
    expect(hasValidAdminToken('Bearer incorrect-value', sample)).toBe(false);
    expect(hasValidAdminToken('Bearer  ' + sample, sample)).toBe(false);
  });
  test('fails closed when the configured secret is absent or too short', () => {
    expect(hasValidAdminToken('Bearer ' + sample, undefined)).toBe(false);
    expect(hasValidAdminToken('Bearer short', 'short')).toBe(false);
  });
  test('rejects tokens with a different byte length', () => {
    expect(hasValidAdminToken('Bearer ' + sample + 'x', sample)).toBe(false);
  });
});
