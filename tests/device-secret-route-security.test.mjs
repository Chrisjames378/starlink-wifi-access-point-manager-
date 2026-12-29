import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const server = readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
const service = readFileSync(new URL('../src/server/store-device-secret.ts', import.meta.url), 'utf8');

describe('device credential HTTP boundary', () => {
  test('requires a bearer customer session and verified tenant management capability', () => {
    expect(server).toContain("app.post('/api/org/:organizationId/network/devices/:deviceId/credentials'");
    expect(server).toContain('readBearerToken(req.get(\'authorization\'))');
    expect(server).toContain('resolveCustomerSession(accessToken, config)');
    expect(server).toContain("access.capabilities.includes('network:manage')");
    expect(service).toContain("hasOrganizationCapability(session, organizationId, 'network:manage')");
  });
  test('loads server-only key material and applies bounded credential setup throttling', () => {
    expect(server).toContain('loadDeviceSecretKeyring()');
    expect(server).toContain('deviceCredentialAttempts');
    expect(server).toContain('attempt.count >= 5');
    expect(server).toContain("res.setHeader('Retry-After', '900')");
  });
  test('does not echo plaintext credentials and marks setup as unconfigured', () => {
    expect(server).toContain('credentialRef: result.credentialRef');
    expect(server).toContain("connectionState: 'unconfigured'");
    expect(server).toContain("res.setHeader('Cache-Control', 'no-store')");
    expect(server).not.toContain('password: result.password');
    expect(service).toContain('encryptDeviceSecret');
    expect(service).toContain('p_ciphertext: encrypted.ciphertext');
    expect(service).not.toContain('p_password:');
    expect(service).not.toContain('p_username:');
  });
});
