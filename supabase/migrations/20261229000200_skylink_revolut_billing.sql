-- Revolut Merchant event storage. Additive migration; no live payment activation.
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

alter table public.skylink_revolut_events enable row level security;
revoke all on public.skylink_revolut_events from anon, authenticated;

alter table public.skylink_subscriptions
  drop constraint if exists skylink_subscriptions_provider_check;

alter table public.skylink_subscriptions
  alter column provider set default 'revolut';

alter table public.skylink_subscriptions
  add constraint skylink_subscriptions_provider_check
  check (provider in ('revolut'));

-- Billing payloads and webhook records remain server-side only.
