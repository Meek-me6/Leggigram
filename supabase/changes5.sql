-- ============================================================
-- Leggigram — Incremental changes 5 (verified chat writes)
-- Run this ONCE in Supabase → SQL Editor → New Query.
-- Safe to run after changes.sql … changes4.sql.
--
-- Why: the app talks to Supabase with the anon key and has no
-- Supabase Auth session, so RLS policies cannot identify the
-- caller. The old messages write policies (insert/update/delete
-- for anyone) let any anon client edit, delete or forge chat
-- messages. This change:
--   1. adds a server-side `sessions` table with one-time tokens,
--   2. verifies the passkey server-side in sign_in(),
--   3. routes all message writes through RPCs that resolve the
--      caller from the token and enforce ownership rules,
--   4. drops the open write policies on messages.
-- Reads stay open (needed by the anon-key client); writes are
-- now impossible without a valid session token.
-- ============================================================

-- ----------------------------------------------------------------
-- Sessions: opaque token → user, expiring after 7 days.
-- RLS is enabled with no policies, so anon clients can neither
-- read nor forge rows.
-- ----------------------------------------------------------------
create table if not exists sessions (
  token      uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);

create index if not exists sessions_user_idx on sessions (user_id);

alter table sessions enable row level security;

-- ----------------------------------------------------------------
-- RPC: leggi_session_user — resolve the caller from a token.
-- Internal helper used by the chat RPCs below.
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
-- RPC: sign_in — verify the passkey against the stored hash and
-- mint a session token. Returns null on any failure.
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

  -- Housekeeping: drop this user's expired tokens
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
-- RPC: send_message — insert a message as the verified caller.
-- Forwarding uses this too (the client sends the forwarded text).
-- Returns the new row so the UI can append it.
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
-- RPC: edit_message — sender-only, within 15 minutes of sending.
-- The server enforces the same window the UI shows.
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
-- RPC: mark_thread_read — read receipts for the verified recipient
-- only. A sender can no longer forge read receipts on messages
-- sent to them by third parties.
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
-- Remove the open write policies on messages. Only SELECT remains;
-- all writes go through the RPCs above.
-- ----------------------------------------------------------------
drop policy if exists "messages_insert" on messages;
drop policy if exists "messages_update" on messages;
drop policy if exists "messages_delete" on messages;
