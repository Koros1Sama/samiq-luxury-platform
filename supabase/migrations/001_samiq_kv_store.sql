-- SAMIQ Platform Durable KV State Table for Vercel Serverless Persistence
-- Run once in Supabase SQL Editor when enabling SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY.

create table if not exists public.samiq_kv_store (
  key text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.samiq_kv_store enable row level security;

-- Deny direct public/anon access; server-side API routes use SUPABASE_SERVICE_ROLE_KEY
drop policy if exists "deny_anon_all" on public.samiq_kv_store;
create policy "deny_anon_all" on public.samiq_kv_store
  for all
  using (false)
  with check (false);
