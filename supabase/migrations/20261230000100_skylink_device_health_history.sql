-- Persist source-labelled device health observations for uptime and outage reporting.
-- Apply only after the core and tenant-integrity migrations on the dedicated SkyLink project.
create table if not exists public.skylink_device_health_samples (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  site_id uuid not null,
  device_id uuid not null,
  connection_state text not null check (connection_state in ('online','offline','degraded','error')),
  observation_source text not null check (observation_source in ('live','cached','estimated','simulated')),
  observed_at timestamptz not null,
  received_at timestamptz not null default now(),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  foreign key (organization_id, site_id)
    references public.skylink_sites(organization_id, id) on delete restrict,
  foreign key (organization_id, device_id)
    references public.skylink_network_devices(organization_id, id) on delete restrict
);

create index if not exists skylink_device_health_org_device_time_idx
  on public.skylink_device_health_samples(organization_id, device_id, observed_at desc);

create index if not exists skylink_device_health_org_site_time_idx
  on public.skylink_device_health_samples(organization_id, site_id, observed_at desc);

alter table public.skylink_device_health_samples enable row level security;

create policy "Network members can read device health history"
  on public.skylink_device_health_samples for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = skylink_device_health_samples.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner','admin','operator','viewer')
  ));

revoke insert, update, delete on public.skylink_device_health_samples from anon, authenticated;
grant select on public.skylink_device_health_samples to authenticated;
revoke all on public.skylink_device_health_samples from anon;
grant all on public.skylink_device_health_samples to service_role;
