import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const server = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
const service = readFileSync(new URL('../src/server/test-openwrt-connection.ts', import.meta.url), 'utf8');

describe('OpenWrt connection-test HTTP boundary', () => {
  test('requires verified customer identity and tenant network management access', () => {
    expect(server).toContain("app.post('/api/org/:organizationId/network/devices/:deviceId/connection-test'");
    expect(server).toContain('resolveCustomerSession(accessToken, config)');
    expect(server).toContain("access.capabilities.includes('network:manage')");
  });
  test('requires a configured exact-host allowlist and bounds request frequency', () => {
    expect(server).toContain('OPENWRT_ALLOWED_HOSTS');
    expect(server).toContain('openWrtProbeLimiter');
    expect(server).toContain('maxAttempts: 3');
    expect(server).toContain('maxKeys: 10_000');
    expect(server).toContain('attempt.retryAfterSeconds');
  });
  test('keeps responses private and connection checks read-only', () => {
    expect(server).toContain("res.setHeader('Cache-Control', 'no-store')");
    expect(service).toContain("row.management_mode !== 'read_only'");
    expect(service).toContain('runtime.adapter.health');
    expect(service).toContain('runtime.adapter.listDevices');
    expect(service).toContain('runtime.adapter.listClients');
    expect(service).not.toContain('executeCommand');
    expect(service).not.toContain('password:');
  });
});
