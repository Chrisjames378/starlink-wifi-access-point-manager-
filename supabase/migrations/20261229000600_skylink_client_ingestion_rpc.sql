-- Trusted server-side ingestion entry point for live adapter observations.
-- This function is callable only with the Supabase service_role credential.
create unique index if not exists skylink_client_traffic_org_client_observed_uidx
  on public.skylink_client_traffic_samples(organization_id, client_id, observed_at);

create or replace function public.skylink_ingest_client_observations(
  p_organization_id uuid,
  p_site_id uuid,
  p_access_point_id uuid,
  p_observations jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  observation jsonb;
  client_mac macaddr;
  client_id uuid;
  client_hostname text;
  client_ip inet;
  observed_time timestamptz;
  rx_counter bigint;
  tx_counter bigint;
  clients_count integer := 0;
  samples_count integer := 0;
  inserted_count integer;
begin
  if p_organization_id is null or p_site_id is null then
    raise exception 'invalid_ingestion_scope';
  end if;
  if p_access_point_id is not null and not exists (
    select 1 from public.skylink_network_devices d
    where d.organization_id = p_organization_id
      and d.site_id = p_site_id
      and d.id = p_access_point_id
  ) then
    raise exception 'access_point_scope_mismatch';
  end if;

  if p_observations is null or jsonb_typeof(p_observations) <> 'array'
     or jsonb_array_length(p_observations) > 500 then
    raise exception 'invalid_observation_batch';
  end if;

  for observation in select value from jsonb_array_elements(p_observations)
  loop
    if jsonb_typeof(observation) <> 'object' then
      raise exception 'invalid_observation';
    end if;

    if coalesce(observation->>'mac_address', '') !~* '^([0-9a-f]{2}:){5}[0-9a-f]{2}$' then
      raise exception 'invalid_client_mac';
    end if;
    client_mac := (observation->>'mac_address')::macaddr;

    observed_time := (observation->>'observed_at')::timestamptz;
    if observed_time is null or observed_time > now() + interval '60 seconds' then
      raise exception 'invalid_observation_time';
    end if;

    client_hostname := nullif(left(trim(coalesce(observation->>'hostname', '')), 253), '');
    client_ip := null;
    if nullif(observation->>'ip_address', '') is not null then
      client_ip := (observation->>'ip_address')::inet;
      if family(client_ip) <> 4
        or (set_masklen(client_ip, 32) = '0.0.0.0'::inet)
        or (set_masklen(client_ip, 32) << '127.0.0.0/8'::inet)
        or (set_masklen(client_ip, 32) << '224.0.0.0/4'::inet)
        or set_masklen(client_ip, 32) = '255.255.255.255'::inet then
        client_ip := null;
      end if;
    end if;

    rx_counter := null;
    tx_counter := null;
    if observation ? 'rx_bytes' and observation->'rx_bytes' <> 'null'::jsonb then
      if (observation->>'rx_bytes') !~ '^\d{1,19}$' then raise exception 'invalid_rx_counter'; end if;
      rx_counter := (observation->>'rx_bytes')::bigint;
    end if;
    if observation ? 'tx_bytes' and observation->'tx_bytes' <> 'null'::jsonb then
      if (observation->>'tx_bytes') !~ '^\d{1,19}$' then raise exception 'invalid_tx_counter'; end if;
      tx_counter := (observation->>'tx_bytes')::bigint;
    end if;

    insert into public.skylink_network_clients (
      organization_id, site_id, access_point_id, mac_address, hostname, ip_address,
      observation_source, first_seen_at, last_seen_at, updated_at
    ) values (
      p_organization_id, p_site_id, p_access_point_id, client_mac, client_hostname, client_ip,
      'live', observed_time, observed_time, now()
    )
    on conflict (organization_id, site_id, mac_address) do update
      set access_point_id = coalesce(excluded.access_point_id, skylink_network_clients.access_point_id),
          hostname = coalesce(excluded.hostname, skylink_network_clients.hostname),
          ip_address = coalesce(excluded.ip_address, skylink_network_clients.ip_address),
          observation_source = 'live',
          first_seen_at = least(skylink_network_clients.first_seen_at, excluded.first_seen_at),
          last_seen_at = greatest(coalesce(skylink_network_clients.last_seen_at, excluded.last_seen_at), excluded.last_seen_at),
          updated_at = now()
    returning id into client_id;
    clients_count := clients_count + 1;

    if rx_counter is not null and tx_counter is not null then
      insert into public.skylink_client_traffic_samples (
        organization_id, site_id, client_id, rx_bytes, tx_bytes, observation_source, observed_at
      ) values (
        p_organization_id, p_site_id, client_id, rx_counter, tx_counter, 'live', observed_time
      ) on conflict (organization_id, client_id, observed_at) do nothing;
      get diagnostics inserted_count = row_count;
      samples_count := samples_count + inserted_count;
    end if;
  end loop;

  return jsonb_build_object('clients_upserted', clients_count, 'traffic_samples_inserted', samples_count);
end;
$$;

revoke all on function public.skylink_ingest_client_observations(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.skylink_ingest_client_observations(uuid, uuid, uuid, jsonb) to service_role;
