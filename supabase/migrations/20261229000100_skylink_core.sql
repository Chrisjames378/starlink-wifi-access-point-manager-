-- SkyLink Command foundation schema.
-- Apply only to the dedicated SkyLink Supabase project after owner confirms its project ref.
-- This migration is intentionally committed to GitHub but is NOT applied to any database here.

create extension if not exists pgcrypto;

create table if not exists public.skylink_organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.skylink_org_members (
  organization_id uuid not null references public.skylink_organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','operator','viewer','billing')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index if not exists skylink_org_members_user_idx
  on public.skylink_org_members(user_id, organization_id);

create table if not exists public.skylink_sites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.skylink_organizations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  timezone text not null default 'Pacific/Auckland',
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);

create table if not exists public.skylink_network_devices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.skylink_organizations(id) on delete cascade,
  site_id uuid not null,
  vendor text not null check (vendor in ('starlink','openwrt','mikrotik','unifi','omada','cisco','aruba','ruckus','cambium','grandstream','glinet','pfsense','opnsense','other')),
  model text,
  display_name text not null,
  management_mode text not null default 'read_only' check (management_mode in ('read_only','approved_control','disabled')),
  connection_state text not null default 'unconfigured' check (connection_state in ('unconfigured','online','offline','degraded','error')),
  capabilities jsonb not null default '[]'::jsonb check (jsonb_typeof(capabilities) = 'array'),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, site_id) references public.skylink_sites(organization_id, id) on delete cascade
);

create index if not exists skylink_network_devices_org_site_idx
  on public.skylink_network_devices(organization_id, site_id);

create table if not exists public.skylink_telemetry (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.skylink_organizations(id) on delete cascade,
  site_id uuid not null,
  device_id uuid references public.skylink_network_devices(id) on delete set null,
  metric_name text not null check (length(metric_name) between 1 and 80),
  metric_value double precision,
  unit text,
  data_source text not null check (data_source in ('live','cached','estimated','simulated')),
  observed_at timestamptz not null,
  received_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  check (metric_value is null or metric_value between -1e12 and 1e12),
  foreign key (organization_id, site_id) references public.skylink_sites(organization_id, id) on delete cascade
);

create index if not exists skylink_telemetry_org_site_time_idx
  on public.skylink_telemetry(organization_id, site_id, observed_at desc);

create table if not exists public.skylink_network_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.skylink_organizations(id) on delete cascade,
  site_id uuid references public.skylink_sites(id) on delete set null,
  device_id uuid references public.skylink_network_devices(id) on delete set null,
  severity text not null check (severity in ('info','warning','critical')),
  event_type text not null,
  summary text not null check (length(summary) <= 2000),
  source text not null default 'system',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists skylink_network_events_org_created_idx
  on public.skylink_network_events(organization_id, created_at desc);

create table if not exists public.skylink_vouchers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.skylink_organizations(id) on delete cascade,
  site_id uuid references public.skylink_sites(id) on delete set null,
  code_hash text not null,
  status text not null default 'pending' check (status in ('pending','active','redeemed','expired','revoked')),
  duration_seconds integer not null check (duration_seconds between 60 and 31536000),
  amount_minor integer check (amount_minor is null or amount_minor >= 0),
  currency char(3) not null default 'NZD',
  expires_at timestamptz,
  redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (organization_id, code_hash)
);

create table if not exists public.skylink_revolut_events (
  id uuid primary key default gen_random_uuid(),
  provider_event_id text not null unique,
  event_type text not null,
  resource_id text,
  verification_status text not null check (verification_status in ('verified','rejected')),
  processing_status text not null default 'received' check (processing_status in ('received','processed','ignored','failed')),
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create table if not exists public.skylink_subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.skylink_organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  provider text not null default 'revolut' check (provider in ('revolut')),
  provider_subscription_id text not null unique,
  plan_code text not null,
  status text not null check (status in ('pending','active','suspended','cancelled','expired','past_due')),
  currency char(3) not null default 'NZD',
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.skylink_audit_log (
  id bigint generated always as identity primary key,
  organization_id uuid references public.skylink_organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_type text not null default 'user' check (actor_type in ('user','service','agent')),
  action text not null,
  target_type text,
  target_id text,
  outcome text not null check (outcome in ('success','denied','failed','preview')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Tenant-membership predicate is expressed inline in policies to avoid SECURITY DEFINER helpers.
alter table public.skylink_organizations enable row level security;
alter table public.skylink_org_members enable row level security;
alter table public.skylink_sites enable row level security;
alter table public.skylink_network_devices enable row level security;
alter table public.skylink_telemetry enable row level security;
alter table public.skylink_network_events enable row level security;
alter table public.skylink_vouchers enable row level security;
alter table public.skylink_revolut_events enable row level security;
alter table public.skylink_subscriptions enable row level security;
alter table public.skylink_audit_log enable row level security;

-- Membership rows are visible only to the member themselves. Membership administration
-- is performed by a trusted server-side service, not by browser-side table writes.
create policy "Members can read their own memberships"
  on public.skylink_org_members for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Members can read their organizations"
  on public.skylink_organizations for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = id and m.user_id = (select auth.uid())
  ));

create policy "Members can read their sites"
  on public.skylink_sites for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = skylink_sites.organization_id
      and m.user_id = (select auth.uid())
  ));

create policy "Members can read their network devices"
  on public.skylink_network_devices for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = skylink_network_devices.organization_id
      and m.user_id = (select auth.uid())
  ));

create policy "Members can read their telemetry"
  on public.skylink_telemetry for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = skylink_telemetry.organization_id
      and m.user_id = (select auth.uid())
  ));

create policy "Members can read their network events"
  on public.skylink_network_events for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = skylink_network_events.organization_id
      and m.user_id = (select auth.uid())
  ));

create policy "Members can read their vouchers"
  on public.skylink_vouchers for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = skylink_vouchers.organization_id
      and m.user_id = (select auth.uid())
  ));

create policy "Members can read their subscriptions"
  on public.skylink_subscriptions for select to authenticated
  using (exists (
    select 1 from public.skylink_org_members m
    where m.organization_id = skylink_subscriptions.organization_id
      and m.user_id = (select auth.uid())
  ));

-- Payment provider payloads and audit records are server-side only.
-- No anon/authenticated policies are created for skylink_revolut_events or skylink_audit_log.
revoke all on public.skylink_revolut_events from anon, authenticated;
revoke all on public.skylink_audit_log from anon, authenticated;

-- Do not grant browser writes to operational or billing tables. Trusted backend services
-- use a server-only secret/service credential after authenticating and authorizing requests.
revoke insert, update, delete on
  public.skylink_organizations,
  public.skylink_org_members,
  public.skylink_sites,
  public.skylink_network_devices,
  public.skylink_telemetry,
  public.skylink_network_events,
  public.skylink_vouchers,
  public.skylink_subscriptions
from anon, authenticated;

grant select on
  public.skylink_organizations,
  public.skylink_org_members,
  public.skylink_sites,
  public.skylink_network_devices,
  public.skylink_telemetry,
  public.skylink_network_events,
  public.skylink_vouchers,
  public.skylink_subscriptions
to authenticated;
