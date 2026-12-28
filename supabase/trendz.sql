-- ============================================================
-- Leggigram — Trendz page backend
-- Run this ONCE in Supabase → SQL Editor → New Query.
-- Safe to re-run: the RPC is replaced, nothing else is touched.
-- ============================================================

-- ----------------------------------------------------------------
-- RPC: trending_posts
-- Ranks the platform's own posts by engagement velocity:
--   heat = (likes + 2*comments + 2*reactions) / (age_in_hours + 2)
-- Only posts newer than p_hours are considered, so the ranking
-- decays naturally and the page reflects "what's popping now".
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
      left(p.content, 220) as snippet,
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
