-- Enforce tenant-consistent relationships across SkyLink records.
-- Apply only after the core SkyLink migrations, on the dedicated SkyLink project.
-- Restrictive deletes are intentional: clear dependent references explicitly before deleting
-- a site/device or removing a member who owns a subscription.

-- PostgreSQL requires a unique key over the exact referenced column pair.
-- Device IDs are globally unique already, but the composite key makes tenant ownership
-- enforceable by the foreign keys below.
create unique index if not exists skylink_network_devices_org_id_uidx
  on public.skylink_network_devices(organization_id, id);

alter table public.skylink_telemetry
  drop constraint if exists skylink_telemetry_device_id_fkey;
alter table public.skylink_telemetry
  add constraint skylink_telemetry_device_tenant_fkey
  foreign key (organization_id, device_id)
  references public.skylink_network_devices(organization_id, id)
  on delete restrict;

alter table public.skylink_network_events
  drop constraint if exists skylink_network_events_site_id_fkey;
alter table public.skylink_network_events
  add constraint skylink_network_events_site_tenant_fkey
  foreign key (organization_id, site_id)
  references public.skylink_sites(organization_id, id)
  on delete restrict;

alter table public.skylink_network_events
  drop constraint if exists skylink_network_events_device_id_fkey;
alter table public.skylink_network_events
  add constraint skylink_network_events_device_tenant_fkey
  foreign key (organization_id, device_id)
  references public.skylink_network_devices(organization_id, id)
  on delete restrict;

alter table public.skylink_vouchers
  drop constraint if exists skylink_vouchers_site_id_fkey;
alter table public.skylink_vouchers
  add constraint skylink_vouchers_site_tenant_fkey
  foreign key (organization_id, site_id)
  references public.skylink_sites(organization_id, id)
  on delete restrict;

alter table public.skylink_subscriptions
  add constraint skylink_subscriptions_member_tenant_fkey
  foreign key (organization_id, user_id)
  references public.skylink_org_members(organization_id, user_id)
  on delete restrict;

create index if not exists skylink_telemetry_org_device_idx
  on public.skylink_telemetry(organization_id, device_id);
create index if not exists skylink_network_events_org_site_idx
  on public.skylink_network_events(organization_id, site_id);
create index if not exists skylink_network_events_org_device_idx
  on public.skylink_network_events(organization_id, device_id);
create index if not exists skylink_vouchers_org_site_idx
  on public.skylink_vouchers(organization_id, site_id);
create index if not exists skylink_subscriptions_org_user_idx
  on public.skylink_subscriptions(organization_id, user_id);
