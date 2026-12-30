-- Encrypted, tenant-bound router credential storage.
-- Apply only to the dedicated SkyLink Supabase project after owner approval.
-- Ciphertext is produced by the application using AES-256-GCM; keys never enter Postgres.

create table if not exists public.skylink_device_secrets (
  id uuid primary key,
  organization_id uuid not null,
  device_id uuid not null,
  vendor text not null check (vendor = 'openwrt'),
  key_version text not null check (key_version ~ '^[A-Za-z0-9_-]{1,32}$'),
  ciphertext text not null check (length(ciphertext) between 1 and 8192),
  nonce text not null check (nonce ~ '^[A-Za-z0-9+/]{16}$'),
  auth_tag text not null check (auth_tag ~ '^[A-Za-z0-9+/]{22}==$'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rotated_at timestamptz,
  unique (organization_id, id),
  unique (organization_id, device_id),
  foreign key (organization_id, device_id)
    references public.skylink_network_devices(organization_id, id) on delete restrict
);

alter table public.skylink_network_devices add column if not exists credential_ref uuid;
alter table public.skylink_network_devices drop constraint if exists skylink_network_devices_credential_ref_fkey;
alter table public.skylink_network_devices
  add constraint skylink_network_devices_credential_ref_fkey
  foreign key (organization_id, credential_ref)
  references public.skylink_device_secrets(organization_id, id)
  on delete restrict deferrable initially deferred;

create index if not exists skylink_device_secrets_org_device_idx
  on public.skylink_device_secrets(organization_id, device_id);
alter table public.skylink_device_secrets enable row level security;
revoke all on public.skylink_device_secrets from public, anon, authenticated;
grant all on public.skylink_device_secrets to service_role;
revoke update (credential_ref) on public.skylink_network_devices from anon, authenticated;

create or replace function public.skylink_store_device_secret(
  p_organization_id uuid, p_device_id uuid, p_credential_ref uuid, p_vendor text,
  p_key_version text, p_ciphertext text, p_nonce text, p_auth_tag text, p_actor_user_id uuid
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_existing_ref uuid;
  v_rotated boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'device_secret_service_role_required' using errcode = '42501';
  end if;
  if p_organization_id is null or p_device_id is null or p_credential_ref is null
    or p_actor_user_id is null or p_vendor <> 'openwrt'
    or p_key_version is null or p_key_version !~ '^[A-Za-z0-9_-]{1,32}$'
    or p_ciphertext is null or length(p_ciphertext) not between 1 and 8192
    or p_nonce is null or p_nonce !~ '^[A-Za-z0-9+/]{16}$'
    or p_auth_tag is null or p_auth_tag !~ '^[A-Za-z0-9+/]{22}==$' then
    raise exception 'device_secret_invalid_input' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = p_organization_id and m.user_id = p_actor_user_id
      and m.role in ('owner','admin','operator')
  ) then raise exception 'device_secret_permission_denied' using errcode = '42501'; end if;

  select d.credential_ref into v_existing_ref
    from public.skylink_network_devices d
    where d.organization_id = p_organization_id and d.id = p_device_id and d.vendor = 'openwrt'
    for update;
  if not found then raise exception 'device_secret_device_not_found' using errcode = 'P0002'; end if;
  v_rotated := v_existing_ref is not null;

  insert into public.skylink_device_secrets (
    id, organization_id, device_id, vendor, key_version, ciphertext, nonce, auth_tag, created_by, rotated_at
  ) values (
    p_credential_ref, p_organization_id, p_device_id, p_vendor, p_key_version,
    p_ciphertext, p_nonce, p_auth_tag, p_actor_user_id, case when v_rotated then now() else null end
  )
  on conflict (organization_id, device_id) do update set
    id = excluded.id, vendor = excluded.vendor, key_version = excluded.key_version,
    ciphertext = excluded.ciphertext, nonce = excluded.nonce, auth_tag = excluded.auth_tag,
    created_by = excluded.created_by, updated_at = now(), rotated_at = now();

  update public.skylink_network_devices
    set credential_ref = p_credential_ref, updated_at = now()
    where organization_id = p_organization_id and id = p_device_id;

  insert into public.skylink_audit_log (
    organization_id, actor_user_id, actor_type, action, target_type, target_id, outcome, details
  ) values (
    p_organization_id, p_actor_user_id, 'user',
    case when v_rotated then 'network_device.credentials.rotate' else 'network_device.credentials.store' end,
    'network_device', p_device_id::text, 'success',
    jsonb_build_object('vendor', p_vendor, 'key_version', p_key_version)
  );
  return jsonb_build_object('credential_ref', p_credential_ref, 'rotated', v_rotated);
end;
$$;

revoke all on function public.skylink_store_device_secret(uuid, uuid, uuid, text, text, text, text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.skylink_store_device_secret(uuid, uuid, uuid, text, text, text, text, text, uuid)
  to service_role;
