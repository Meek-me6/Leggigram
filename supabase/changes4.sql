-- ============================================================
-- Leggigram — Incremental changes 4 (retire the trendz post section)
-- Run this ONCE in Supabase → SQL Editor → New Query.
-- Safe to run after changes.sql / changes2.sql / changes3.sql.
-- ============================================================

-- ----------------------------------------------------------------
-- The Trendz page now ranks posts from ALL sections by engagement,
-- so posts no longer carry a "trendz" section value. Existing rows
-- are moved to Campus Gist, the closest general-purpose section.
--
-- The 'trendz' enum value itself is intentionally KEPT in the
-- live database: PostgreSQL cannot drop an enum value without
-- recreating the type, and leaving it harms nothing once no rows
-- use it. New installs simply create the enum without it.
-- ----------------------------------------------------------------
update posts set section = 'campus_gist' where section = 'trendz';
