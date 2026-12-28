-- ============================================================
-- Leggigram — Incremental changes 2
-- Run this ONCE in Supabase → SQL Editor → New Query.
-- Safe to run after changes.sql has already been applied.
-- ============================================================

-- ----------------------------------------------------------------
-- Allow recipients to mark messages as read (read_at update).
-- Without this policy, read receipts silently fail and unread
-- badges never clear.
-- ----------------------------------------------------------------
drop policy if exists "messages_update" on messages;
create policy "messages_update" on messages for update using (true) with check (true);
