import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/migrations/20261229000700_skylink_device_registration.sql', import.meta.url), 'utf8');

describe('device registration RPC security', () => {
  test('uses a fixed SECURITY DEFINER context and restricts RPC execution', () => {
    expect(sql.toLowerCase()).toContain('security definer');
    expect(sql).toContain('set search_path = pg_catalog, public, auth');
    expect(sql).toContain("coalesce(auth.role(), '') <> 'service_role'");
    expect(sql).toContain('from public, anon, authenticated');
    expect(sql).toContain('to service_role');
  });

  test('checks tenant membership and site ownership before insertion', () => {
    expect(sql).toContain("role in ('owner','admin','operator')");
    expect(sql).toContain('s.organization_id = p_organization_id and s.id = p_site_id');
    expect(sql).toContain("'read_only', 'unconfigured', '[]'::jsonb");
  });

  test('has valid idempotency DDL and one canonical RPC definition', () => {
    expect(sql).toContain("request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}$')");
    expect(sql).toContain('grant all on public.skylink_device_registration_requests to service_role');
    expect(sql.split('create or replace function public.skylink_register_network_device').length - 1).toBe(1);
    expect(sql.includes('),\n  created_at timestamptz')).toBe(false);
  });

  test('serializes retries, rejects key reuse and writes audit atomically', () => {
    expect(sql).toContain('primary key (organization_id, request_id)');
    expect(sql).toContain('pg_advisory_xact_lock');
    expect(sql).toContain('registration_idempotency_key_reused');
    expect(sql).toContain('v_existing_fingerprint <> v_request_fingerprint');
    expect(sql).toContain('insert into public.skylink_device_registration_requests');
    expect(sql).toContain('insert into public.skylink_audit_log');
    expect(sql).toContain('network_device.register');
  });
});
