import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261229000800_skylink_device_secret_vault.sql', import.meta.url), 'utf8');

describe('device secret vault migration security contract', () => {
  test('stores only encrypted fields and version metadata', () => {
    expect(sql).toContain('create table if not exists public.skylink_device_secrets');
    expect(sql).toContain('ciphertext text not null');
    expect(sql).toContain('nonce text not null');
    expect(sql).toContain('auth_tag text not null');
    expect(sql).toContain('key_version text not null');
    expect(sql).not.toMatch(/password\s+text/i);
    expect(sql).not.toMatch(/username\s+text/i);
  });
  test('enforces tenant and device ownership relationships', () => {
    expect(sql).toContain('foreign key (organization_id, device_id)');
    expect(sql).toContain('references public.skylink_network_devices(organization_id, id)');
    expect(sql).toContain('foreign key (organization_id, credential_ref)');
    expect(sql).toContain('references public.skylink_device_secrets(organization_id, id)');
  });
  test('keeps the vault table and RPC unavailable to browser roles', () => {
    expect(sql).toContain('alter table public.skylink_device_secrets enable row level security');
    expect(sql).toContain('revoke all on public.skylink_device_secrets from public, anon, authenticated');
    expect(sql).toContain('grant all on public.skylink_device_secrets to service_role');
    expect(sql).toContain("coalesce(auth.role(), '') <> 'service_role'");
    expect(sql).toContain('grant execute on function public.skylink_store_device_secret');
  });
  test('requires an authorized tenant member and an OpenWrt device', () => {
    expect(sql).toContain("m.role in ('owner','admin','operator')");
    expect(sql).toContain("d.vendor = 'openwrt'");
    expect(sql).toContain('for update');
  });
  test('audits credential creation and rotation without writing plaintext', () => {
    expect(sql).toContain('network_device.credentials.rotate');
    expect(sql).toContain('network_device.credentials.store');
    expect(sql).toContain("'key_version', p_key_version");
    expect(sql).not.toContain('p_password');
    expect(sql).not.toContain('p_username');
  });
});
