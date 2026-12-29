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
create type post_section as enum ('campus_gist', 'scoop', 'news');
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
-- SESSIONS  (server-side login tokens — see sign_in() RPC below)
-- RLS is enabled with no policies: anon clients cannot read or
-- forge session rows.
-- ----------------------------------------------------------------
create table sessions (
  token      uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

create index sessions_user_idx on sessions (user_id);

alter table sessions enable row level security;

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
-- NOTE: there is intentionally no update/delete policy on posts.
-- The client uses the anon key with no PostgREST session, so
-- current_setting()-based policies can never match. Deletion is
-- performed through the delete_post() RPC further below.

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
-- MESSAGES (chat between users)
-- ----------------------------------------------------------------
create table messages (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references profiles(id) on delete cascade,
  recipient_id uuid not null references profiles(id) on delete cascade,
  content      text not null,
  read_at      timestamptz,
  edited_at    timestamptz,
  created_at   timestamptz not null default now(),
  constraint messages_no_self_chat check (sender_id <> recipient_id)
);

create index messages_sender_idx on messages (sender_id, created_at desc);
create index messages_recipient_idx on messages (recipient_id, created_at desc);
create index messages_pair_idx on messages (sender_id, recipient_id, created_at desc);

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
-- RPC: leggi_session_user — resolve the caller from a session token.
-- (Not named session_user: that is a reserved PostgreSQL keyword.)
-- ----------------------------------------------------------------
create or replace function leggi_session_user(p_session uuid)
returns uuid
language sql
stable
security definer
as $$
  select user_id from sessions
  where token = p_session and expires_at > now();
$$;

-- ----------------------------------------------------------------
-- RPC: sign_in — verify the passkey and mint a session token.
-- ----------------------------------------------------------------
create or replace function sign_in(
  p_username text,
  p_passkey  text
)
returns uuid
language plpgsql
security definer
as $$
declare
  v_id   uuid;
  v_hash text;
  v_token uuid;
begin
  select id, passkey_hash into v_id, v_hash
  from profiles
  where username = lower(trim(p_username));

  if v_id is null or v_hash is null then
    return null;
  end if;

  if v_hash <> crypt(p_passkey, v_hash) then
    return null;
  end if;

  delete from sessions where user_id = v_id and expires_at <= now();

  insert into sessions (user_id) values (v_id)
  returning token into v_token;

  return v_token;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: sign_out — invalidate one session token.
-- ----------------------------------------------------------------
create or replace function sign_out(p_session uuid)
returns void
language sql
security definer
as $$
  delete from sessions where token = p_session;
$$;

-- ----------------------------------------------------------------
-- RPC: send_message — insert a chat message as the verified
-- caller. Also used for forwards (client sends the forwarded
-- text). Returns the new row.
-- ----------------------------------------------------------------
create or replace function send_message(
  p_session     uuid,
  p_recipient_id uuid,
  p_content     text
)
returns messages
language plpgsql
security definer
as $$
declare
  v_sender uuid;
  v_row    messages;
begin
  v_sender := leggi_session_user(p_session);
  if v_sender is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  if p_recipient_id is null or v_sender = p_recipient_id then
    raise exception 'Invalid recipient.';
  end if;

  if not exists (select 1 from profiles where id = p_recipient_id) then
    raise exception 'Recipient not found.';
  end if;

  if p_content is null or length(trim(p_content)) = 0 then
    raise exception 'Message cannot be empty.';
  end if;

  insert into messages (sender_id, recipient_id, content)
  values (v_sender, p_recipient_id, trim(p_content))
  returning * into v_row;

  return v_row;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: edit_message — sender-only, enforced 15-minute window.
-- ----------------------------------------------------------------
create or replace function edit_message(
  p_session    uuid,
  p_message_id uuid,
  p_content    text
)
returns messages
language plpgsql
security definer
as $$
declare
  v_sender uuid;
  v_row    messages;
begin
  v_sender := leggi_session_user(p_session);
  if v_sender is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  select * into v_row from messages where id = p_message_id;

  if v_row.id is null or v_row.sender_id <> v_sender then
    raise exception 'You can only edit your own messages.';
  end if;

  if now() - v_row.created_at > interval '15 minutes' then
    raise exception 'The 15-minute edit window has passed.';
  end if;

  if p_content is null or length(trim(p_content)) = 0 then
    raise exception 'Message cannot be empty.';
  end if;

  update messages
  set content = trim(p_content), edited_at = now()
  where id = p_message_id
  returning * into v_row;

  return v_row;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: delete_message — sender-only hard delete.
-- ----------------------------------------------------------------
create or replace function delete_message(
  p_session    uuid,
  p_message_id uuid
)
returns boolean
language plpgsql
security definer
as $$
declare
  v_sender uuid;
begin
  v_sender := leggi_session_user(p_session);
  if v_sender is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  delete from messages
  where id = p_message_id and sender_id = v_sender;

  return found;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: mark_thread_read — read receipts for the verified
-- recipient only.
-- ----------------------------------------------------------------
create or replace function mark_thread_read(
  p_session   uuid,
  p_partner_id uuid
)
returns integer
language plpgsql
security definer
as $$
declare
  v_me    uuid;
  v_count integer;
begin
  v_me := leggi_session_user(p_session);
  if v_me is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  update messages
  set read_at = now()
  where recipient_id = v_me
    and sender_id = p_partner_id
    and read_at is null;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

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
-- RPC: trending_posts
-- Engagement-velocity ranking used by the Trendz page:
--   heat = (likes + 2*comments + 2*reactions) / (age_in_hours + 2)
-- ----------------------------------------------------------------
create or replace function trending_posts(
  p_hours int default 24,
  p_limit int default 10
)
returns table (
  id              uuid,
  section         post_section,
  title           text,
  content         text,
  image_url       text,
  created_at      timestamptz,
  author_username text,
  author_display  text,
  likes_count     bigint,
  comments_count  bigint,
  reactions_count bigint,
  score           numeric
)
language sql
stable
security definer
as $$
  select * from (
    select
      p.id,
      p.section,
      p.title,
      left(p.content, 220) as content,
      p.image_url,
      p.created_at,
      a.username as author_username,
      coalesce(a.display_name, a.username) as author_display,
      coalesce(l.cnt, 0) as likes_count,
      coalesce(c.cnt, 0) as comments_count,
      coalesce(r.cnt, 0) as reactions_count,
      round(
        (coalesce(l.cnt, 0) + 2 * coalesce(c.cnt, 0) + 2 * coalesce(r.cnt, 0))::numeric
        / (extract(epoch from (now() - p.created_at)) / 3600 + 2),
        2
      ) as heat
    from posts p
    join profiles a on a.id = p.author_id
    left join (select post_id, count(*) as cnt from likes group by post_id) l on l.post_id = p.id
    left join (select post_id, count(*) as cnt from comments group by post_id) c on c.post_id = p.id
    left join (select post_id, count(*) as cnt from reactions group by post_id) r on r.post_id = p.id
    where p.created_at >= now() - make_interval(hours => coalesce(p_hours, 24))
  ) t
  order by t.heat desc, t.created_at desc
  limit greatest(coalesce(p_limit, 10), 1);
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

-- messages: readable by the anon-key client (needed for threads,
-- unread counts and notifications). ALL writes go through the
-- session-verified RPCs below — the old blanket insert/update/
-- delete policies let any anon client forge or remove messages.
alter table messages enable row level security;
create policy "messages_select" on messages for select using (true);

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
