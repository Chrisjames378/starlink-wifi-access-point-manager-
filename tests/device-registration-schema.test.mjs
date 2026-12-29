import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const sql = readFileSync(new URL('../supabase/migrations/20261229000700_skylink_device_registration.sql', import.meta.url), 'utf8');

describe('device registration RPC security', () => {
  test('is SECURITY DEFINER with fixed search path and service-role-only execute', () => {
    expect(sql).toMatch(/security definer/i);
    expect(sql).toMatch(/set search_path = pg_catalog, public, auth/i);
    expect(sql).toMatch(/auth\.role\(\).*service_role/is);
    expect(sql).toMatch(/revoke all on function[\s\S]*from public, anon, authenticated/i);
    expect(sql).toMatch(/grant execute on function[\s\S]*to service_role/i);
  });
  test('checks tenant membership and site ownership before insertion', () => {
    expect(sql).toMatch(/role in \('owner','admin','operator'\)/i);
    expect(sql).toMatch(/s\.organization_id = p_organization_id and s\.id = p_site_id/i);
    expect(sql).toMatch(/management_mode, connection_state, capabilities[\s\S]*'read_only', 'unconfigured', '\[\]'::jsonb/i);
  });
  test('has a valid fingerprint constraint, grants only the service role and contains one function definition', () => {
    expect(sql).toMatch(/request_fingerprint text not null check \\(request_fingerprint ~ '\\^\\[0-9a-f\\]\\{64\\}\\
    expect(sql).toMatch(/primary key \(organization_id, request_id\)/i);
    expect(sql).toMatch(/request_fingerprint text not null/i);
    expect(sql).toMatch(/pg_advisory_xact_lock/i);
    expect(sql).toMatch(/registration_idempotency_key_reused/i);
    expect(sql).toMatch(/v_existing_fingerprint <> v_request_fingerprint/i);
    expect(sql).toMatch(/insert into public\.skylink_device_registration_requests/i);
    expect(sql).toMatch(/insert into public\.skylink_audit_log/i);
    expect(sql).toMatch(/network_device\.register/i);
  });
});\\)/i);
    expect(sql).toMatch(/grant all on public\\.skylink_device_registration_requests to service_role/i);
    expect(sql.match(/create or replace function public\\.skylink_register_network_device/gi)).toHaveLength(1);
    expect(sql).not.toMatch(/\),\\s*created_at timestamptz/);
  });
  test('writes an idempotency record and audit event atomically', () => {
    expect(sql).toMatch(/primary key \(organization_id, request_id\)/i);
    expect(sql).toMatch(/request_fingerprint text not null/i);
    expect(sql).toMatch(/pg_advisory_xact_lock/i);
    expect(sql).toMatch(/registration_idempotency_key_reused/i);
    expect(sql).toMatch(/v_existing_fingerprint <> v_request_fingerprint/i);
    expect(sql).toMatch(/insert into public\.skylink_device_registration_requests/i);
    expect(sql).toMatch(/insert into public\.skylink_audit_log/i);
    expect(sql).toMatch(/network_device\.register/i);
  });
});