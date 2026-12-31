-- ============================================================
-- Leggigram — Supabase Schema (consolidated, final)
--
-- FRESH PROJECTS: run this whole file once in Supabase → SQL
-- Editor → New Query. It already includes every security change
-- from changes.sql … changes6.sql.
--
-- EXISTING PROJECTS that ran the older files: do NOT re-run this.
-- Run supabase/changes6.sql instead.
-- ============================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------
-- ENUMS
-- ----------------------------------------------------------------
create type user_role as enum ('viewer', 'poster', 'admin');
create type post_section as enum ('campus_gist', 'scoop', 'news');
create type reaction_type as enum ('❤️', '😂', '😮', '😢', '🔥', '👏');

-- ----------------------------------------------------------------
-- PROFILES (custom users — no Supabase Auth dependency)
-- passkey_hash is bcrypt via pgcrypto and is NOT exposed through
-- the API; see the column-level grants below the table.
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

-- ----------------------------------------------------------------
-- SESSIONS (server-side login tokens minted by sign_in()).
-- RLS is enabled with no policies: anon clients can neither read
-- nor forge session rows. Every write RPC resolves its caller from
-- one of these tokens, which is the only accepted proof of
-- identity — the app has no Supabase Auth session.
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
-- image_path is the bucket-relative storage path (posts/<user>/<ts>.jpg);
-- image_url is the public CDN URL. delete_post() uses the path to
-- remove the stored file when the post is deleted.
-- ----------------------------------------------------------------
create table posts (
  id         uuid primary key default gen_random_uuid(),
  author_id  uuid not null references profiles(id) on delete cascade,
  section    post_section not null,
  title      text,
  content    text not null,
  image_url  text,
  image_path text,
  is_pinned  boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index posts_section_idx on posts (section, created_at desc);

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
-- REACTIONS (one emoji per user per post)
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
-- No SELECT policy: private threads are readable only through the
-- session-verified read RPCs further below. All writes likewise go
-- through session-verified RPCs.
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
-- TRENDZ ITEMS (curated links added by posters)
-- ----------------------------------------------------------------
create table trendz_items (
  id          uuid primary key default gen_random_uuid(),
  author_id    uuid not null references profiles(id) on delete cascade,
  title       text not null,
  description text,
  embed_url   text,
  source      text,
  created_at  timestamptz not null default now()
);

-- ================================================================
-- RPCs — all identity comes from a session token
-- ================================================================

-- Resolve the caller from a session token.
-- (Not named session_user: that is a reserved PostgreSQL keyword.)
create or replace function leggi_session_user(p_session uuid)
returns uuid
language sql
stable
security definer
as $$
  select user_id from sessions
  where token = p_session and expires_at > now();
$$;

-- Verify the passkey and mint a session token.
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

-- Invalidate one token and reap every expired session.
create or replace function sign_out(p_session uuid)
returns void
language sql
security definer
as $$
  delete from sessions where token = p_session or expires_at <= now();
$$;

-- Re-verify a stored token on app boot. Returns the safe profile
-- columns only; lets role changes propagate and drops stale tokens.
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

-- Create a profile with a hashed passkey, with full validation.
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

-- Verify the current passkey, store a new hash, and sign out every
-- device (all sessions are invalidated).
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

-- Insert a post as the verified caller. Scoop is admin-only;
-- other sections require the poster role.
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
  v_me   uuid;
  v_role user_role;
  v_id   uuid;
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

-- Delete a post if the verified caller is its author or an admin.
-- Also removes the stored image so the bucket stays clean.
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

-- Pin/unpin a post. Admin-only.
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

-- Toggle the caller's like on a post; returns the truth.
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

-- Set (or clear, with null) the caller's reaction on a post.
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
  v_me        uuid;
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

-- Add a comment as the verified caller; returns it with its author.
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
  v_me      uuid;
  v_id      uuid;
  v_created timestamptz;
  v_username text;
  v_display  text;
  v_avatar   text;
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

-- Delete one of the caller's own comments.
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

-- Add a curated trend item as the verified caller.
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
  v_me   uuid;
  v_role user_role;
  v_id   uuid;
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

-- Admin-only role management; admins cannot change their own role.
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
    return false;
  end if;

  update profiles set role = p_role where id = p_user_id;
  return true;
end;
$$;

-- ----------------------------------------------------------------
-- Chat write/read RPCs (session-verified)
-- ----------------------------------------------------------------
create or replace function send_message(
  p_session      uuid,
  p_recipient_id uuid,
  p_content      text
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

create or replace function mark_thread_read(
  p_session    uuid,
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

-- Unread messages addressed to the caller (badge counts + notifications).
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

-- Recent messages in either direction for the caller (conversation list).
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

-- One thread between the caller and a partner.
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
-- Trending posts RPC (Trendz leaderboard)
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

-- ================================================================
-- ROW LEVEL SECURITY
--
-- Read policies exist only where the whole school may read:
-- profiles (public columns), posts, likes, comments, reactions and
-- trendz_items. messages and sessions have RLS enabled with NO
-- policies, so private data is reachable only through RPCs.
-- ALL writes everywhere go through session-verified RPCs.
-- ================================================================

alter table profiles enable row level security;
create policy "profiles_select" on profiles for select using (true);

alter table posts enable row level security;
create policy "posts_select" on posts for select using (true);

alter table likes enable row level security;
create policy "likes_select" on likes for select using (true);

alter table comments enable row level security;
create policy "comments_select" on comments for select using (true);

alter table reactions enable row level security;
create policy "reactions_select" on reactions for select using (true);

alter table messages enable row level security;

alter table trendz_items enable row level security;
create policy "trendz_select" on trendz_items for select using (true);

-- ================================================================
-- API COLUMN GRANTS
--
-- PostgREST exposes every column the role can SELECT. Revoking the
-- table grant and granting per-column SELECT keeps profiles
-- readable while making passkey_hash invisible to the API.
-- ================================================================

revoke select on table public.profiles from anon, authenticated;
grant select (id, username, display_name, avatar_url, role, created_at)
  on table public.profiles to anon, authenticated;

-- ================================================================
-- STORAGE — post images
--
-- The bucket is public for READS. Uploads are allowed only under
-- the posts/ prefix; deletions happen inside delete_post(), which
-- runs as the definer and bypasses storage RLS.
-- ================================================================

insert into storage.buckets (id, name, public)
values ('post-images', 'post-images', true)
on conflict (id) do nothing;

create policy "post_images_upload"
  on storage.objects for insert
  to anon, authenticated
  with check (
    bucket_id = 'post-images'
    and (storage.foldername(name))[1] = 'posts'
  );
