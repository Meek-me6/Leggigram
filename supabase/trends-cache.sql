-- ============================================================
-- Leggigram — shared trends cache for the `trends` edge function
-- Run this ONCE in Supabase → SQL Editor → New Query.
-- Safe to re-run.
-- ============================================================

create table if not exists public.trends_cache (
  key        text primary key,
  payload    jsonb not null,
  fetched_at timestamptz not null default now()
);

alter table public.trends_cache enable row level security;

-- Every signed-in student may read the blended trend payload.
drop policy if exists "trends cache is readable" on public.trends_cache;
create policy "trends cache is readable"
  on public.trends_cache
  for select
  using (true);

-- No insert/update policies: writes happen only through the edge
-- function's service-role key, so students can never tamper with
-- what the band shows.
