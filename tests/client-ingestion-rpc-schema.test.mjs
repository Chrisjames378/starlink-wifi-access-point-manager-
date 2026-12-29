import { describe, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';

const schema = await readFile(new URL('../supabase/migrations/20261229000600_skylink_client_ingestion_rpc.sql', import.meta.url), 'utf8');

describe('SkyLink trusted client ingestion RPC', () => {
  test('restricts execution to the Supabase service role', () => {
    expect(schema).toContain('security definer');
    expect(schema).toContain('set search_path = public, pg_temp');
    expect(schema).toContain('revoke all on function public.skylink_ingest_client_observations');
    expect(schema).toContain('to service_role');
  });

  test('bounds batch size and validates scope and client identifiers', () => {
    expect(schema).toContain('jsonb_array_length(p_observations) > 500');
    expect(schema).toContain('access_point_scope_mismatch');
    expect(schema).toContain('invalid_client_mac');
    expect(schema).toContain('invalid_observation_time');
  });

  test('upserts live inventory and idempotently stores cumulative counters', () => {
    expect(schema).toContain("observation_source, first_seen_at, last_seen_at, updated_at");
    expect(schema).toContain("set observation_source = 'live'");
    expect(schema).toContain('on conflict (organization_id, client_id, observed_at) do nothing');
    expect(schema).toContain('traffic_samples_inserted');
  });
});
