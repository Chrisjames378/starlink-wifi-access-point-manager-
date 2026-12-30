-- Tenant-scoped connected-client inventory. This migration is committed only; do not apply until the dedicated SkyLink database is confirmed.
create table if not exists public.skylink_network_clients (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.skylink_organizations(id) on delete cascade,
  site_id uuid not null,
  access_point_id uuid,
  mac_address macaddr not null,
  hostname text check (hostname is null or length(hostname) <= 253),
  ip_address inet,
  vendor_hint text check (vendor_hint is null or length(vendor_hint) <= 80),
  observation_source text not null default 'cached' check (observation_source in ('live','cached','estimated','simulated')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (organization_id, site_id) references public.skylink_sites(organization_id, id) on delete restrict,
  foreign key (organization_id, access_point_id) references public.skylink_network_devices(organization_id, id) on delete restrict,
  unique (organization_id, id)
);
create unique index if not exists skylink_network_clients_org_mac_site_uidx
  on public.skylink_network_clients(organization_id, site_id, mac_address);
create index if not exists skylink_network_clients_org_site_seen_idx
  on public.skylink_network_clients(organization_id, site_id, last_seen_at desc);
alter table public.skylink_network_clients enable row level security;
create policy "Members can read their network clients"
  on public.skylink_network_clients for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = skylink_network_clients.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner','admin','operator','viewer')
  ));
revoke insert, update, delete on public.skylink_network_clients from anon, authenticated;
grant select on public.skylink_network_clients to authenticated;
