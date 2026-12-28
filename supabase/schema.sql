-- ============================================================
-- Leggigram — Supabase Schema
-- Run this in your Supabase project → SQL Editor → New Query
-- ============================================================

-- Enable pgcrypto for password hashing
create extension if not exists pgcrypto;

-- ----------------------------------------------------------------
-- ENUMS
-- ----------------------------------------------------------------
create type user_role as enum ('viewer', 'poster', 'admin');
create type post_section as enum ('campus_gist', 'scoop', 'trendz', 'news');
create type reaction_type as enum ('❤️', '😂', '😮', '😢', '🔥', '👏');

-- ----------------------------------------------------------------
-- PROFILES  (custom user table — no Supabase Auth dependency)
-- ----------------------------------------------------------------
create table profiles (
  id           uuid primary key default gen_random_uuid(),
  username     text unique not null,
  display_name text,
  avatar_url   text,
  role         user_role not null default 'viewer',
  passkey_hash text not null,
  created_at   timestamptz not null default now()
);

-- Index for fast username lookups
create unique index profiles_username_idx on profiles (lower(username));

-- ----------------------------------------------------------------
-- POSTS
-- ----------------------------------------------------------------
create table posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references profiles(id) on delete cascade,
  section    post_section not null,
  title      text,
  content    text not null,
  image_url  text,
  is_pinned  boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index posts_section_idx on posts (section, created_at desc);

-- Auto-update updated_at
create or replace function update_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger posts_updated_at
  before update on posts
  for each row execute function update_updated_at();

-- ----------------------------------------------------------------
-- LIKES
-- ----------------------------------------------------------------
create table likes (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references posts(id) on delete cascade,
  user_id    uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (post_id, user_id)
);

-- ----------------------------------------------------------------
-- COMMENTS
-- ----------------------------------------------------------------
create table comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references posts(id) on delete cascade,
  author_id  uuid not null references profiles(id) on delete cascade,
  content    text not null,
  created_at timestamptz not null default now()
);

create index comments_post_idx on comments (post_id, created_at asc);

-- ----------------------------------------------------------------
-- REACTIONS
-- ----------------------------------------------------------------
create table reactions (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references posts(id) on delete cascade,
  user_id    uuid not null references profiles(id) on delete cascade,
  emoji      reaction_type not null,
  created_at timestamptz not null default now(),
  unique (post_id, user_id)
);

-- ----------------------------------------------------------------
-- TRENDZ ITEMS  (curated links added by posters)
-- ----------------------------------------------------------------
create table trendz_items (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null references profiles(id) on delete cascade,
  title       text not null,
  description text,
  embed_url   text,
  source      text,
  created_at  timestamptz not null default now()
);

-- ----------------------------------------------------------------
-- RPC: create_user
-- Creates a profile with a hashed passkey. Returns the new user id.
-- ----------------------------------------------------------------
create or replace function create_user(
  p_username     text,
  p_passkey      text,
  p_display_name text default null
)
returns uuid
language plpgsql
security definer
as $$
declare
  new_id uuid;
begin
  insert into profiles (username, display_name, passkey_hash)
  values (
    lower(trim(p_username)),
    p_display_name,
    crypt(p_passkey, gen_salt('bf'))
  )
  returning id into new_id;

  return new_id;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: verify_passkey
-- Returns true if the passkey matches the stored hash.
-- ----------------------------------------------------------------
create or replace function verify_passkey(
  p_user_id uuid,
  p_passkey  text
)
returns boolean
language plpgsql
security definer
as $$
declare
  stored_hash text;
begin
  select passkey_hash into stored_hash
  from profiles
  where id = p_user_id;

  if stored_hash is null then
    return false;
  end if;

  return stored_hash = crypt(p_passkey, stored_hash);
end;
$$;

-- ----------------------------------------------------------------
-- ROW LEVEL SECURITY
-- ----------------------------------------------------------------

-- profiles: readable by all, writable only by RPC
alter table profiles enable row level security;
create policy "profiles_select" on profiles for select using (true);
-- Insert/update done only via security-definer RPCs

-- posts: readable by all, insertable by posters/admins
alter table posts enable row level security;
create policy "posts_select" on posts for select using (true);
create policy "posts_insert" on posts for insert
  with check (
    exists (
      select 1 from profiles
      where id = author_id and role in ('poster', 'admin')
    )
  );
create policy "posts_update" on posts for update
  using (author_id = current_setting('app.current_user_id', true)::uuid);
create policy "posts_delete" on posts for delete
  using (author_id = current_setting('app.current_user_id', true)::uuid);

-- likes: readable by all, managed by authenticated users
alter table likes enable row level security;
create policy "likes_select" on likes for select using (true);
create policy "likes_insert" on likes for insert with check (true);
create policy "likes_delete" on likes for delete using (true);

-- comments: readable by all, insertable by any user
alter table comments enable row level security;
create policy "comments_select" on comments for select using (true);
create policy "comments_insert" on comments for insert with check (true);
create policy "comments_delete" on comments for delete
  using (author_id = current_setting('app.current_user_id', true)::uuid);

-- reactions: readable by all, managed by any user
alter table reactions enable row level security;
create policy "reactions_select" on reactions for select using (true);
create policy "reactions_insert" on reactions for insert with check (true);
create policy "reactions_delete" on reactions for delete using (true);
create policy "reactions_upsert" on reactions for update using (true);

-- trendz_items: readable by all, insertable by posters/admins
alter table trendz_items enable row level security;
create policy "trendz_select" on trendz_items for select using (true);
create policy "trendz_insert" on trendz_items for insert
  with check (
    exists (
      select 1 from profiles
      where id = author_id and role in ('poster', 'admin')
    )
  );

-- ----------------------------------------------------------------
-- STORAGE BUCKET for post images
-- ----------------------------------------------------------------
-- Run this in Supabase → Storage → Create bucket named "post-images"
-- Or run via SQL:
-- insert into storage.buckets (id, name, public) values ('post-images', 'post-images', true);
