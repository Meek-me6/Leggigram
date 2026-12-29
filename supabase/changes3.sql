-- ============================================================
-- Leggigram — Incremental changes 3 (chat message actions)
-- Run this ONCE in Supabase → SQL Editor → New Query.
-- Safe to run after changes.sql and changes2.sql have been applied.
-- ============================================================

-- ----------------------------------------------------------------
-- Track message edits so both users can see "(edited)" markers.
-- ----------------------------------------------------------------
alter table messages add column if not exists edited_at timestamptz;

-- ----------------------------------------------------------------
-- Allow message deletion. A deleted row disappears for BOTH users
-- (likes/comments-style tombstones are intentionally not used).
-- The edit window itself is enforced in the app UI: a message can
-- only be edited within 15 minutes of being sent.
-- ----------------------------------------------------------------
drop policy if exists "messages_delete" on messages;
create policy "messages_delete" on messages for delete using (true);
