-- ============================================================
-- Leggigram — Incremental changes
-- Run this ONCE in Supabase → SQL Editor → New Query.
-- Safe to run on a project that already has schema.sql applied.
-- ============================================================

-- ----------------------------------------------------------------
-- MESSAGES (chat between users, addressed by profile ids; the app
-- resolves usernames to profiles client-side)
-- ----------------------------------------------------------------
create table if not exists messages (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references profiles(id) on delete cascade,
  recipient_id uuid not null references profiles(id) on delete cascade,
  content      text not null,
  read_at      timestamptz,
  created_at   timestamptz not null default now(),
  constraint messages_no_self_chat check (sender_id <> recipient_id)
);

create index if not exists messages_sender_idx on messages (sender_id, created_at desc);
create index if not exists messages_recipient_idx on messages (recipient_id, created_at desc);
create index if not exists messages_pair_idx on messages (sender_id, recipient_id, created_at desc);

alter table messages enable row level security;
drop policy if exists "messages_select" on messages;
drop policy if exists "messages_insert" on messages;
drop policy if exists "messages_update" on messages;
create policy "messages_select" on messages for select using (true);
create policy "messages_insert" on messages for insert with check (true);
create policy "messages_update" on messages for update using (true) with check (true);

-- Optional live updates: uncomment to push new messages to clients.
-- alter publication supabase_realtime add table messages;

-- ----------------------------------------------------------------
-- RPC: delete_post
-- Lets a post's author (or any admin) delete one of their posts.
-- Likes, comments and reactions cascade automatically.
-- ----------------------------------------------------------------
create or replace function delete_post(
  p_user_id uuid,
  p_post_id uuid
)
returns boolean
language plpgsql
security definer
as $$
declare
  v_post posts;
begin
  select * into v_post from posts where id = p_post_id;

  if v_post.id is null then
    return false;
  end if;

  if not exists (
    select 1 from profiles
    where id = p_user_id
      and (id = v_post.author_id or role = 'admin')
  ) then
    return false;
  end if;

  delete from posts where id = p_post_id;
  return true;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: reset_passkey
-- Verifies the current passkey, then stores a new hash.
-- ----------------------------------------------------------------
create or replace function reset_passkey(
  p_username          text,
  p_current_passkey   text,
  p_new_passkey       text
)
returns boolean
language plpgsql
security definer
as $$
declare
  v_id   uuid;
  v_hash text;
begin
  select id, passkey_hash into v_id, v_hash
  from profiles
  where username = lower(trim(p_username));

  if v_id is null or v_hash is null then
    return false;
  end if;

  if v_hash <> crypt(p_current_passkey, v_hash) then
    return false;
  end if;

  if length(trim(p_new_passkey)) < 4 then
    return false;
  end if;

  update profiles
  set passkey_hash = crypt(p_new_passkey, gen_salt('bf'))
  where id = v_id;

  return true;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: set_user_role
-- Admin-only role management (direct table updates are blocked by
-- RLS, which is why the admin panel needs this).
-- ----------------------------------------------------------------
create or replace function set_user_role(
  p_admin_id uuid,
  p_user_id  uuid,
  p_role     user_role
)
returns boolean
language plpgsql
security definer
as $$
begin
  if not exists (
    select 1 from profiles
    where id = p_admin_id and role = 'admin'
  ) then
    return false;
  end if;

  if p_admin_id = p_user_id then
    return false; -- admins cannot change their own role
  end if;

  update profiles set role = p_role where id = p_user_id;
  return true;
end;
$$;

-- ----------------------------------------------------------------
-- Fix dead RLS policies on posts: the app never sets
-- app.current_user_id, so these policies can never match.
-- Deletion now goes through delete_post(); updates are unused by
-- the UI, so the policies are dropped rather than left broken.
-- ----------------------------------------------------------------
drop policy if exists "posts_update" on posts;
drop policy if exists "posts_delete" on posts;
