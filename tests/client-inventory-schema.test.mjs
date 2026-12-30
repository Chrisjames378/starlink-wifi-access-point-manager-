import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

const schema = await readFile(new URL('../supabase/migrations/20261229000400_skylink_client_inventory.sql', import.meta.url), 'utf8');

describe('SkyLink connected-client schema security', () => {
  test('stores tenant, site and optional access-point relationships', () => {
    expect(schema).toMatch(/organization_id uuid not null/);
    expect(schema).toMatch(/foreign key \(organization_id, site_id\)[\s\S]*?references public\.skylink_sites\(organization_id, id\)/);
    expect(schema).toMatch(/foreign key \(organization_id, access_point_id\)[\s\S]*?references public\.skylink_network_devices\(organization_id, id\)/);
  });

  test('constrains observation source and indexes tenant inventory lookups', () => {
    expect(schema).toContain("check (observation_source in ('live','cached','estimated','simulated'))");
    expect(schema).toContain('skylink_network_clients_org_mac_site_uidx');
    expect(schema).toContain('skylink_network_clients_org_site_seen_idx');
  });

  test('enables RLS and denies browser-side writes', () => {
    expect(schema).toContain('alter table public.skylink_network_clients enable row level security;');
    expect(schema).toContain('on public.skylink_network_clients for select to authenticated');
    expect(schema).toContain("m.role in ('owner','admin','operator','viewer')");
    expect(schema).toContain('revoke insert, update, delete on public.skylink_network_clients from anon, authenticated;');
  });
});
