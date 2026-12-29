-- Atomic, tenant-checked device registration with idempotency and audit.
-- Apply only after owner approval on the dedicated SkyLink Supabase project.

create table if not exists public.skylink_device_registration_requests (
  organization_id uuid not null references public.skylink_organizations(id) on delete cascade,
  request_id uuid not null,
  device_id uuid not null references public.skylink_network_devices(id) on delete restrict,
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64} timestamptz not null default now(),
  primary key (organization_id, request_id)
);
alter table public.skylink_device_registration_requests enable row level security;
revoke all on public.skylink_device_registration_requests from anon, authenticated;

create or replace function public.skylink_register_network_device(
  p_organization_id uuid,
  p_site_id uuid,
  p_vendor text,
  p_display_name text,
  p_model text,
  p_actor_user_id uuid,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_device_id uuid;
  v_existing_device uuid;
  v_existing_fingerprint text;
  v_request_fingerprint text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'registration_service_role_required' using errcode = '42501';
  end if;
  if p_organization_id is null or p_site_id is null or p_actor_user_id is null or p_request_id is null then
    raise exception 'registration_invalid_input' using errcode = '22023';
  end if;
  if p_vendor not in ('starlink','openwrt','mikrotik','unifi','omada','cisco','aruba','ruckus','cambium','grandstream','glinet','pfsense','opnsense','other')
    or p_display_name is null or length(btrim(p_display_name)) not between 1 and 120
    or p_display_name ~ '[[:cntrl:]]'
    or (p_model is not null and (length(p_model) > 120 or p_model ~ '[[:cntrl:]]')) then
    raise exception 'registration_invalid_input' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = p_organization_id and m.user_id = p_actor_user_id
      and m.role in ('owner','admin','operator')
  ) then
    raise exception 'registration_permission_denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.skylink_sites s
    where s.organization_id = p_organization_id and s.id = p_site_id
  ) then
    raise exception 'registration_site_not_found' using errcode = 'P0002';
  end if;
  -- Serialize concurrent retries using the same tenant-scoped key.
  perform pg_advisory_xact_lock(hashtextextended(p_organization_id::text || ':' || p_request_id::text, 0));
  v_request_fingerprint := encode(digest(convert_to(jsonb_build_object(
    'site_id', p_site_id,
    'vendor', p_vendor,
    'display_name', btrim(p_display_name),
    'model', nullif(btrim(p_model), '')
  )::text, 'UTF8'), 'sha256'), 'hex');
  select r.device_id, r.request_fingerprint into v_existing_device, v_existing_fingerprint
  from public.skylink_device_registration_requests r
  where r.organization_id = p_organization_id and r.request_id = p_request_id;
  if v_existing_device is not null then
    if v_existing_fingerprint <> v_request_fingerprint then
      raise exception 'registration_idempotency_key_reused' using errcode = '22023';
    end if;
    return jsonb_build_object('device_id', v_existing_device, 'created', false);
  end if;
  insert into public.skylink_network_devices (
    organization_id, site_id, vendor, display_name, model,
    management_mode, connection_state, capabilities
  ) values (
    p_organization_id, p_site_id, p_vendor, btrim(p_display_name), nullif(btrim(p_model), ''),
    'read_only', 'unconfigured', '[]'::jsonb
  ) returning id into v_device_id;
  insert into public.skylink_device_registration_requests (organization_id, request_id, device_id, request_fingerprint)
    values (p_organization_id, p_request_id, v_device_id, v_request_fingerprint);
  insert into public.skylink_audit_log (organization_id, actor_user_id, actor_type, action, target_type, target_id, outcome, details)
    values (p_organization_id, p_actor_user_id, 'user', 'network_device.register', 'network_device', v_device_id::text, 'success',
      jsonb_build_object('vendor', p_vendor, 'site_id', p_site_id, 'management_mode', 'read_only'));
  return jsonb_build_object('device_id', v_device_id, 'created', true);
end;
$$;

revoke all on function public.skylink_register_network_device(uuid, uuid, text, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.skylink_register_network_device(uuid, uuid, text, text, text, uuid, uuid) to service_role;),
  created_at timestamptz not null default now(),
  primary key (organization_id, request_id)
);
alter table public.skylink_device_registration_requests enable row level security;
revoke all on public.skylink_device_registration_requests from anon, authenticated;

create or replace function public.skylink_register_network_device(
  p_organization_id uuid,
  p_site_id uuid,
  p_vendor text,
  p_display_name text,
  p_model text,
  p_actor_user_id uuid,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_device_id uuid;
  v_existing_device uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'registration_service_role_required' using errcode = '42501';
  end if;
  if p_organization_id is null or p_site_id is null or p_actor_user_id is null or p_request_id is null then
    raise exception 'registration_invalid_input' using errcode = '22023';
  end if;
  if p_vendor not in ('starlink','openwrt','mikrotik','unifi','omada','cisco','aruba','ruckus','cambium','grandstream','glinet','pfsense','opnsense','other')
    or p_display_name is null or length(btrim(p_display_name)) not between 1 and 120
    or p_display_name ~ '[[:cntrl:]]'
    or (p_model is not null and (length(p_model) > 120 or p_model ~ '[[:cntrl:]]')) then
    raise exception 'registration_invalid_input' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = p_organization_id and m.user_id = p_actor_user_id
      and m.role in ('owner','admin','operator')
  ) then
    raise exception 'registration_permission_denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.skylink_sites s
    where s.organization_id = p_organization_id and s.id = p_site_id
  ) then
    raise exception 'registration_site_not_found' using errcode = 'P0002';
  end if;
  select r.device_id into v_existing_device
  from public.skylink_device_registration_requests r
  where r.organization_id = p_organization_id and r.request_id = p_request_id;
  if v_existing_device is not null then
    return jsonb_build_object('device_id', v_existing_device, 'created', false);
  end if;
  insert into public.skylink_network_devices (
    organization_id, site_id, vendor, display_name, model,
    management_mode, connection_state, capabilities
  ) values (
    p_organization_id, p_site_id, p_vendor, btrim(p_display_name), nullif(btrim(p_model), ''),
    'read_only', 'unconfigured', '[]'::jsonb
  ) returning id into v_device_id;
  insert into public.skylink_device_registration_requests (organization_id, request_id, device_id)
    values (p_organization_id, p_request_id, v_device_id);
  insert into public.skylink_audit_log (organization_id, actor_user_id, actor_type, action, target_type, target_id, outcome, details)
    values (p_organization_id, p_actor_user_id, 'user', 'network_device.register', 'network_device', v_device_id::text, 'success',
      jsonb_build_object('vendor', p_vendor, 'site_id', p_site_id, 'management_mode', 'read_only'));
  return jsonb_build_object('device_id', v_device_id, 'created', true);
end;
$$;

revoke all on function public.skylink_register_network_device(uuid, uuid, text, text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.skylink_register_network_device(uuid, uuid, text, text, text, uuid, uuid) to service_role;