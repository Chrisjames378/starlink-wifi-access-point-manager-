import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

const schema = await readFile(new URL('../supabase/migrations/20261230000100_skylink_device_health_history.sql', import.meta.url), 'utf8');

describe('SkyLink device health history schema', () => {
  test('stores constrained state and explicit observation source', () => {
    expect(schema).toContain("connection_state in ('online','offline','degraded','error')");
    expect(schema).toContain("observation_source in ('live','cached','estimated','simulated')");
    expect(schema).toContain('observed_at timestamptz not null');
    expect(schema).toContain('received_at timestamptz not null default now()');
  });

  test('enforces same-tenant site and device ownership', () => {
    expect(schema).toMatch(/foreign key \(organization_id, site_id\)[\s\S]*?references public\.skylink_sites\(organization_id, id\)/);
    expect(schema).toMatch(/foreign key \(organization_id, device_id\)[\s\S]*?references public\.skylink_network_devices\(organization_id, id\)/);
  });

  test('restricts browser writes and scopes reads to network members', () => {
    expect(schema).toContain('alter table public.skylink_device_health_samples enable row level security;');
    expect(schema).toContain('on public.skylink_device_health_samples for select to authenticated');
    expect(schema).toContain("m.role in ('owner','admin','operator','viewer')");
    expect(schema).toContain('revoke insert, update, delete on public.skylink_device_health_samples from anon, authenticated;');
  });

  test('indexes tenant, device and observation time for bounded history reads', () => {
    expect(schema).toContain('skylink_device_health_org_device_time_idx');
    expect(schema).toContain('(organization_id, device_id, observed_at desc)');
  });
});
