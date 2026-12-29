import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

const schema = await readFile(new URL('../supabase/migrations/20261229000500_skylink_client_traffic.sql', import.meta.url), 'utf8');

describe('SkyLink client traffic history schema', () => {
  test('ties every traffic sample to the same tenant, site and client', () => {
    expect(schema).toContain('skylink_network_clients_org_site_id_uidx');
    expect(schema).toMatch(/foreign key \(organization_id, site_id, client_id\)[\s\S]*?references public\.skylink_network_clients\(organization_id, site_id, id\)/);
  });

  test('stores non-negative cumulative counters and explicit source timestamps', () => {
    expect(schema).toContain('rx_bytes bigint not null check (rx_bytes >= 0)');
    expect(schema).toContain('tx_bytes bigint not null check (tx_bytes >= 0)');
    expect(schema).toContain("check (observation_source in ('live','cached','estimated','simulated'))");
    expect(schema).toContain('observed_at timestamptz not null');
    expect(schema).toContain('received_at timestamptz not null default now()');
  });

  test('limits browser access to tenant-scoped reads', () => {
    expect(schema).toContain('alter table public.skylink_client_traffic_samples enable row level security;');
    expect(schema).toContain('on public.skylink_client_traffic_samples for select to authenticated');
    expect(schema).toContain("m.role in ('owner','admin','operator','viewer')");
    expect(schema).toContain('revoke insert, update, delete on public.skylink_client_traffic_samples from anon, authenticated;');
  });
});
