-- ============================================================
-- Leggigram — Incremental changes 6 (verified writes everywhere)
-- Run this ONCE in Supabase → SQL Editor → New Query.
-- Safe to run after changes.sql … changes5.sql (and trendz.sql).
--
-- Why: the app talks to Supabase with the anon key and has no
-- Supabase Auth session. changes5.sql fixed chat writes by
-- routing them through session-verified RPCs. This change applies
-- the same treatment to everything else:
--
--   1. hides profiles.passkey_hash from the API via column grants
--      (the open profiles SELECT policy was returning bcrypt
--      hashes to anyone holding the anon key),
--   2. makes delete_post() and set_user_role() session-verified
--      instead of trusting client-supplied ids (anyone could
--      delete any post or promote themselves to admin),
--   3. adds session-verified write RPCs for posts, likes,
--      reactions, comments and trendz items, and drops the old
--      blanket write policies that let any anon client forge or
--      destroy engagement under anyone's identity,
--   4. restricts message READS to session-verified RPCs and drops
--      the world-readable messages SELECT policy,
--   5. creates the post-images bucket and its upload policy
--      (fresh projects had no storage policy, so uploads failed),
--   6. validates usernames/passkeys server-side in create_user(),
--      and turns duplicate usernames into a friendly error,
--   7. captures the storage path on posts so post deletion also
--      removes the uploaded image (no more orphaned files),
--   8. adds admin-only post pinning (the column existed but could
--      never be set), and invalidates sessions on passkey reset.
-- ============================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------
-- DROP PROLOGUE — required on databases that ran the older
-- migrations. Several RPCs below rename their first parameter
-- (p_user_id / p_admin_id → p_session) or gain a parameter
-- (create_post gains p_image_path). PostgreSQL refuses CREATE OR
-- REPLACE when argument types match but parameter names differ, and
-- quietly creates a duplicate overload when the parameter count
-- changes — so the old versions are dropped first. Everything
-- dropped here is recreated by this same file. Note: sign_in(),
-- send_message(), edit_message(), delete_message() and
-- mark_thread_read() are NOT dropped — this file does not recreate
-- them (they already exist from changes5.sql).
-- ----------------------------------------------------------------
drop function if exists public.leggi_session_user(uuid);
drop function if exists public.sign_out(uuid);
drop function if exists public.current_profile(uuid);
drop function if exists public.create_user(text, text, text);
drop function if exists public.reset_passkey(text, text, text);
drop function if exists public.create_post(uuid, post_section, text, text, text);        -- legacy 5-arg overload
drop function if exists public.create_post(uuid, post_section, text, text, text, text);
drop function if exists public.delete_post(uuid, uuid);
drop function if exists public.pin_post(uuid, uuid, boolean);
drop function if exists public.toggle_like(uuid, uuid);
drop function if exists public.set_reaction(uuid, uuid, reaction_type);
drop function if exists public.add_comment(uuid, uuid, text);
drop function if exists public.delete_comment(uuid, uuid);
drop function if exists public.add_trend_item(uuid, text, text, text, text);
drop function if exists public.set_user_role(uuid, uuid, user_role);
drop function if exists public.list_unread(uuid);
drop function if exists public.list_my_messages(uuid);
drop function if exists public.get_thread(uuid, uuid);

-- ----------------------------------------------------------------
-- PROFILES: hide passkey_hash from the API.
-- PostgREST exposes every column the role has SELECT on; revoking
-- the table-level grant and granting column-level SELECT keeps the
-- profile readable while making the hash unreachable.
-- ----------------------------------------------------------------
revoke select on table public.profiles from anon, authenticated;
grant select (id, username, display_name, avatar_url, role, created_at)
  on table public.profiles to anon, authenticated;

-- usernames are always stored lowercase, so the expression index
-- duplicates the plain unique constraint on (username)
drop index if exists profiles_username_idx;

-- ----------------------------------------------------------------
-- POSTS: capture the storage path alongside the public URL so the
-- delete RPC can also remove the uploaded image.
-- ----------------------------------------------------------------
alter table posts add column if not exists image_path text;

update posts
set image_path = nullif(split_part(image_url, '/post-images/', 2), '')
where image_path is null
  and image_url like '%/post-images/%';

-- ----------------------------------------------------------------
-- SESSION helper: resolve the caller from a token (unchanged from
-- changes5, repeated here so a database that only ran schema.sql
-- still has it before the RPCs below are created).
-- ----------------------------------------------------------------
create table if not exists sessions (
  token      uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index if not exists sessions_user_idx on sessions (user_id);
alter table sessions enable row level security;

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
-- RPC: sign_out — invalidate one token, and opportunistically reap
-- every expired session (users who never return would otherwise
-- accumulate rows forever).
-- ----------------------------------------------------------------
create or replace function sign_out(p_session uuid)
returns void
language sql
security definer
as $$
  delete from sessions where token = p_session or expires_at <= now();
$$;

-- ----------------------------------------------------------------
-- RPC: current_profile — lets the client re-verify a stored token
-- on boot. Returns the safe profile columns only (never the hash),
-- so role changes propagate and stolen/expired tokens are dropped.
-- ----------------------------------------------------------------
create or replace function current_profile(p_session uuid)
returns table (
  id          uuid,
  username    text,
  display_name text,
  avatar_url  text,
  role        user_role,
  created_at  timestamptz
)
language sql
stable
security definer
as $$
  select p.id, p.username, p.display_name, p.avatar_url, p.role, p.created_at
  from profiles p
  join sessions s on s.user_id = p.id
  where s.token = p_session and s.expires_at > now();
$$;

-- ----------------------------------------------------------------
-- RPC: create_user — validation added. The old version accepted any
-- username text and any passkey length; duplicates surfaced as a
-- raw unique-constraint error in the UI.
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
  v_id       uuid;
  v_username text := lower(trim(p_username));
begin
  if v_username !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'Usernames must be 3–24 characters: letters, numbers or underscores.';
  end if;

  if p_passkey is null or length(p_passkey) < 4 then
    raise exception 'Passkey must be at least 4 characters.';
  end if;

  if p_display_name is not null and length(trim(p_display_name)) > 60 then
    raise exception 'Display name must be at most 60 characters.';
  end if;

  begin
    insert into profiles (username, display_name, passkey_hash)
    values (
      v_username,
      nullif(trim(p_display_name), ''),
      crypt(p_passkey, gen_salt('bf'))
    )
    returning id into v_id;
  exception when unique_violation then
    raise exception 'That username is already taken.';
  end;

  return v_id;
end;
$$;

-- The standalone verify_passkey() RPC was never called by the app
-- and duplicates sign_in(); drop it to shrink the attack surface.
drop function if exists verify_passkey(uuid, text);

-- ----------------------------------------------------------------
-- RPC: reset_passkey — now also kills the user's sessions so a
-- reset passkey signs out every device holding an old token.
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

  if p_new_passkey is null or length(p_new_passkey) < 4 then
    return false;
  end if;

  update profiles
  set passkey_hash = crypt(p_new_passkey, gen_salt('bf'))
  where id = v_id;

  delete from sessions where user_id = v_id;
  return true;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: create_post — session-verified insert. Replaces the direct
-- table insert (whose policy only proved that *some* poster existed,
-- never who was calling). Scoop posts are admin-only; every other
-- section requires poster or admin.
-- ----------------------------------------------------------------
create or replace function create_post(
  p_session    uuid,
  p_section    post_section,
  p_title      text,
  p_content    text,
  p_image_url  text default null,
  p_image_path text default null
)
returns uuid
language plpgsql
security definer
as $$
declare
  v_me  uuid;
  v_role user_role;
  v_id  uuid;
begin
  v_me := leggi_session_user(p_session);
  if v_me is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  select role into v_role from profiles where id = v_me;

  if p_section = 'scoop' then
    if v_role <> 'admin' then
      raise exception 'Only admins can post in The Scoop.';
    end if;
  else
    if v_role not in ('poster', 'admin') then
      raise exception 'You need the poster role to create posts.';
    end if;
  end if;

  if p_content is null or length(trim(p_content)) = 0 then
    raise exception 'Post content cannot be empty.';
  end if;
  if length(trim(p_content)) > 5000 then
    raise exception 'Post content is too long (max 5000 characters).';
  end if;
  if p_title is not null and length(p_title) > 120 then
    raise exception 'Post title is too long (max 120 characters).';
  end if;

  insert into posts (author_id, section, title, content, image_url, image_path, is_pinned)
  values (
    v_me,
    p_section,
    nullif(trim(coalesce(p_title, '')), ''),
    trim(p_content),
    p_image_url,
    p_image_path
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: delete_post — now session-verified. The old signature took a
-- client-supplied p_user_id, so anyone could delete any post by
-- passing its author id (or any admin id). Also removes the stored
-- image so the bucket does not accumulate orphans.
-- ----------------------------------------------------------------
create or replace function delete_post(
  p_session uuid,
  p_post_id uuid
)
returns boolean
language plpgsql
security definer
as $$
declare
  v_me   uuid;
  v_post posts;
  v_path text;
begin
  v_me := leggi_session_user(p_session);
  if v_me is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  select * into v_post from posts where id = p_post_id;

  if v_post.id is null then
    return false;
  end if;

  if not exists (
    select 1 from profiles
    where id = v_me
      and (id = v_post.author_id or role = 'admin')
  ) then
    return false;
  end if;

  -- Best-effort image cleanup; works off the stored path, falling
  -- back to parsing the legacy public URL for pre-migration rows.
  v_path := coalesce(
    v_post.image_path,
    nullif(split_part(v_post.image_url, '/post-images/', 2), '')
  );
  if v_path is not null and v_path <> '' then
    delete from storage.objects
    where bucket_id = 'post-images' and name = v_path;
  end if;

  delete from posts where id = p_post_id;
  return true;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: pin_post — admin-only. is_pinned existed in the schema and
-- the UI sorted/rendered it, but nothing could ever set it.
-- ----------------------------------------------------------------
create or replace function pin_post(
  p_session uuid,
  p_post_id uuid,
  p_pinned  boolean
)
returns boolean
language plpgsql
security definer
as $$
declare
  v_me uuid;
begin
  v_me := leggi_session_user(p_session);
  if v_me is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  if not exists (select 1 from profiles where id = v_me and role = 'admin') then
    return false;
  end if;

  update posts set is_pinned = p_pinned where id = p_post_id;
  return found;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: toggle_like — session-verified like/unlike with the
-- authoritative count returned so the UI never drifts.
-- ----------------------------------------------------------------
create or replace function toggle_like(
  p_session uuid,
  p_post_id uuid
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_me    uuid;
  v_liked boolean;
  v_count bigint;
begin
  v_me := leggi_session_user(p_session);
  if v_me is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  if not exists (select 1 from posts where id = p_post_id) then
    raise exception 'Post not found.';
  end if;

  if exists (select 1 from likes where post_id = p_post_id and user_id = v_me) then
    delete from likes where post_id = p_post_id and user_id = v_me;
    v_liked := false;
  else
    insert into likes (post_id, user_id) values (p_post_id, v_me);
    v_liked := true;
  end if;

  select count(*) into v_count from likes where post_id = p_post_id;

  return jsonb_build_object('liked', v_liked, 'likes_count', v_count);
end;
$$;

-- ----------------------------------------------------------------
-- RPC: set_reaction — one reaction per user per post. Passing a
-- null emoji clears the user's reaction.
-- ----------------------------------------------------------------
create or replace function set_reaction(
  p_session uuid,
  p_post_id uuid,
  p_emoji   reaction_type default null
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_me       uuid;
  v_reactions jsonb;
begin
  v_me := leggi_session_user(p_session);
  if v_me is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  if not exists (select 1 from posts where id = p_post_id) then
    raise exception 'Post not found.';
  end if;

  delete from reactions where post_id = p_post_id and user_id = v_me;

  if p_emoji is not null then
    insert into reactions (post_id, user_id, emoji) values (p_post_id, v_me, p_emoji);
  end if;

  select coalesce(
           jsonb_agg(jsonb_build_object('emoji', t.emoji, 'count', t.c) order by t.c desc),
           '[]'::jsonb
         )
  into v_reactions
  from (select emoji, count(*) as c from reactions where post_id = p_post_id group by emoji) t;

  return jsonb_build_object('emoji', p_emoji, 'reactions', v_reactions);
end;
$$;

-- ----------------------------------------------------------------
-- RPC: add_comment — session-verified insert, returned with its
-- author so the drawer can append without a second query.
-- ----------------------------------------------------------------
create or replace function add_comment(
  p_session uuid,
  p_post_id uuid,
  p_content text
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_me uuid;
  v_id uuid;
  v_created timestamptz;
  v_username text;
  v_display text;
  v_avatar text;
begin
  v_me := leggi_session_user(p_session);
  if v_me is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  if not exists (select 1 from posts where id = p_post_id) then
    raise exception 'Post not found.';
  end if;

  if p_content is null or length(trim(p_content)) = 0 then
    raise exception 'Comment cannot be empty.';
  end if;
  if length(p_content) > 1000 then
    raise exception 'Comment is too long (max 1000 characters).';
  end if;

  insert into comments (post_id, author_id, content)
  values (p_post_id, v_me, trim(p_content))
  returning id, created_at into v_id, v_created;

  select username, display_name, avatar_url
  into v_username, v_display, v_avatar
  from profiles where id = v_me;

  return jsonb_build_object(
    'id', v_id,
    'post_id', p_post_id,
    'author_id', v_me,
    'content', trim(p_content),
    'created_at', v_created,
    'author', jsonb_build_object(
      'id', v_me,
      'username', v_username,
      'display_name', v_display,
      'avatar_url', v_avatar
    )
  );
end;
$$;

-- ----------------------------------------------------------------
-- RPC: delete_comment — author-only. The old comments_delete policy
-- keyed off app.current_user_id, a setting the app never sends, so
-- it could never match.
-- ----------------------------------------------------------------
create or replace function delete_comment(
  p_session    uuid,
  p_comment_id uuid
)
returns boolean
language plpgsql
security definer
as $$
declare
  v_me uuid;
begin
  v_me := leggi_session_user(p_session);
  if v_me is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  delete from comments where id = p_comment_id and author_id = v_me;
  return found;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: add_trend_item — session-verified, poster/admin only.
-- ----------------------------------------------------------------
create or replace function add_trend_item(
  p_session     uuid,
  p_title       text,
  p_description text default null,
  p_embed_url   text default null,
  p_source      text default null
)
returns uuid
language plpgsql
security definer
as $$
declare
  v_me uuid;
  v_role user_role;
  v_id uuid;
begin
  v_me := leggi_session_user(p_session);
  if v_me is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  select role into v_role from profiles where id = v_me;
  if v_role not in ('poster', 'admin') then
    raise exception 'You need the poster role to add trends.';
  end if;

  if p_title is null or length(trim(p_title)) = 0 then
    raise exception 'Title cannot be empty.';
  end if;
  if length(p_title) > 140 then
    raise exception 'Title is too long (max 140 characters).';
  end if;
  if p_embed_url is not null and p_embed_url !~ '^https?://.+' then
    raise exception 'Link must start with http:// or https://';
  end if;

  insert into trendz_items (author_id, title, description, embed_url, source)
  values (
    v_me,
    trim(p_title),
    nullif(trim(coalesce(p_description, '')), ''),
    nullif(trim(coalesce(p_embed_url, '')), ''),
    p_source
  )
  returning id into v_id;

  return v_id;
end;
$$;

-- ----------------------------------------------------------------
-- RPC: set_user_role — now session-verified. The old signature took
-- p_admin_id as an argument, which meant anyone holding the anon
-- key could promote their own account to admin.
-- ----------------------------------------------------------------
create or replace function set_user_role(
  p_session uuid,
  p_user_id  uuid,
  p_role    user_role
)
returns boolean
language plpgsql
security definer
as $$
declare
  v_admin uuid;
begin
  v_admin := leggi_session_user(p_session);
  if v_admin is null then
    raise exception 'Session expired — please sign in again.';
  end if;

  if not exists (select 1 from profiles where id = v_admin and role = 'admin') then
    return false;
  end if;

  if v_admin = p_user_id then
    return false; -- admins cannot change their own role
  end if;

  update profiles set role = p_role where id = p_user_id;
  return true;
end;
$$;

-- ----------------------------------------------------------------
-- Message READ RPCs. The open messages SELECT policy made every
-- private conversation enumerable with the anon key; reads now go
-- through the session-verified functions below and the policy is
-- dropped, leaving no direct table access at all.
-- ----------------------------------------------------------------
create or replace function list_unread(p_session uuid)
returns setof messages
language sql
stable
security definer
as $$
  select m.*
  from messages m
  join sessions s
    on s.user_id = m.recipient_id
   and s.token = p_session
   and s.expires_at > now()
  where m.read_at is null
  order by m.created_at desc
  limit 100;
$$;

create or replace function list_my_messages(p_session uuid)
returns setof messages
language sql
stable
security definer
as $$
  select m.*
  from messages m
  join sessions s
    on (s.user_id = m.sender_id or s.user_id = m.recipient_id)
   and s.token = p_session
   and s.expires_at > now()
  order by m.created_at desc
  limit 400;
$$;

create or replace function get_thread(p_session uuid, p_partner_id uuid)
returns setof messages
language sql
stable
security definer
as $$
  select m.*
  from messages m
  join sessions s
    on s.token = p_session
   and s.expires_at > now()
   and s.user_id in (m.sender_id, m.recipient_id)
  where (m.sender_id = p_partner_id or m.recipient_id = p_partner_id)
  order by m.created_at asc
  limit 600;
$$;

-- ----------------------------------------------------------------
-- STORAGE: create the bucket if missing and allow anon uploads
-- under the posts/ prefix only. A public bucket grants public
-- READS, not writes — without this policy every image upload
-- failed with a row-level-security error on a fresh project.
-- Deletion of stored images happens inside delete_post(), which
-- runs as the definer and therefore bypasses storage RLS.
-- ----------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('post-images', 'post-images', true)
on conflict (id) do nothing;

drop policy if exists "post_images_upload" on storage.objects;
create policy "post_images_upload"
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'post-images'
    and (storage.foldername(name))[1] = 'posts'
  );

-- ----------------------------------------------------------------
-- POLICY CLEANUP: remove every blanket write policy. After this,
-- all writes to posts, likes, comments, reactions, trendz_items
-- and messages happen exclusively through the session-verified
-- RPCs above.
-- ----------------------------------------------------------------
drop policy if exists "posts_insert" on posts;

drop policy if exists "likes_insert" on likes;
drop policy if exists "likes_delete" on likes;

drop policy if exists "comments_insert" on comments;
drop policy if exists "comments_delete" on comments;

drop policy if exists "reactions_insert" on reactions;
drop policy if exists "reactions_delete" on reactions;
drop policy if exists "reactions_upsert" on reactions;

drop policy if exists "trendz_insert" on trendz_items;

drop policy if exists "messages_select" on messages;

-- ----------------------------------------------------------------
-- TRENDZ: trending_posts RPC. Copy of supabase/trendz.sql so an
-- existing project never needs to run trendz.sql separately —
-- TrendzPage calls this RPC directly.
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
