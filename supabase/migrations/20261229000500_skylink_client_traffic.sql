-- Historical per-client traffic counter snapshots.
-- Counters are cumulative router readings; deltas must be calculated between consecutive
-- samples and must account for router counter resets. This migration is not applied.
create unique index if not exists skylink_network_clients_org_site_id_uidx
  on public.skylink_network_clients(organization_id, site_id, id);

create table if not exists public.skylink_client_traffic_samples (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  site_id uuid not null,
  client_id uuid not null,
  rx_bytes bigint not null check (rx_bytes >= 0),
  tx_bytes bigint not null check (tx_bytes >= 0),
  observation_source text not null check (observation_source in ('live','cached','estimated','simulated')),
  observed_at timestamptz not null,
  received_at timestamptz not null default now(),
  foreign key (organization_id, site_id, client_id)
    references public.skylink_network_clients(organization_id, site_id, id)
    on delete restrict
);

create index if not exists skylink_client_traffic_org_client_time_idx
  on public.skylink_client_traffic_samples(organization_id, client_id, observed_at desc);

create index if not exists skylink_client_traffic_org_site_time_idx
  on public.skylink_client_traffic_samples(organization_id, site_id, observed_at desc);

alter table public.skylink_client_traffic_samples enable row level security;
create policy "Members can read their client traffic samples"
  on public.skylink_client_traffic_samples for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = skylink_client_traffic_samples.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner','admin','operator','viewer')
  ));
revoke insert, update, delete on public.skylink_client_traffic_samples from anon, authenticated;
grant select on public.skylink_client_traffic_samples to authenticated;
