-- =========================================================
-- Trending Hashtags Trigger, Indexes & Active Post Backfill
-- Date: 2026-12-02
-- =========================================================

-- 1. Trigger function to keep public.hashtags.usage_count in sync
CREATE OR REPLACE FUNCTION public.handle_hashtag_usage_count()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.hashtags
    SET usage_count = usage_count + 1
    WHERE id = new.hashtag_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE public.hashtags
    SET usage_count = GREATEST(0, usage_count - 1)
    WHERE id = old.hashtag_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS sync_hashtag_usage_count ON public.post_hashtags;
CREATE TRIGGER sync_hashtag_usage_count
  AFTER INSERT OR DELETE ON public.post_hashtags
  FOR EACH ROW EXECUTE FUNCTION public.handle_hashtag_usage_count();

-- 2. Indexes for fast trending lookup and ?hashtag= feed filtering
CREATE INDEX IF NOT EXISTS hashtags_usage_count_desc_idx
  ON public.hashtags (usage_count DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS post_hashtags_hashtag_id_post_id_idx
  ON public.post_hashtags (hashtag_id, post_id);

-- 3. Backfill hashtags & post_hashtags from existing active posts
WITH extracted AS (
  SELECT DISTINCT
    p.id AS post_id,
    lower((regexp_matches(p.caption, '(?:^|[^a-zA-Z0-9_])(#[a-zA-Z0-9_]{1,50})', 'g'))[1]) AS tag_name
  FROM public.posts p
  WHERE p.status = 'active'
    AND p.caption IS NOT NULL
    AND p.caption ~ '#[a-zA-Z0-9_]'
),
inserted_tags AS (
  INSERT INTO public.hashtags (name, usage_count)
  SELECT DISTINCT tag_name, 0
  FROM extracted
  WHERE tag_name ~* '^#[a-zA-Z0-9_]+$'
  ON CONFLICT (name) DO NOTHING
  RETURNING id, name
)
INSERT INTO public.post_hashtags (post_id, hashtag_id)
SELECT DISTINCT e.post_id, h.id
FROM extracted e
JOIN public.hashtags h ON h.name = e.tag_name
ON CONFLICT (post_id, hashtag_id) DO NOTHING;

-- 4. Reconcile exact usage_count from active posts
UPDATE public.hashtags h
SET usage_count = COALESCE(sub.active_count, 0)
FROM (
  SELECT
    h2.id AS hashtag_id,
    COUNT(p.id)::integer AS active_count
  FROM public.hashtags h2
  LEFT JOIN public.post_hashtags ph ON ph.hashtag_id = h2.id
  LEFT JOIN public.posts p ON p.id = ph.post_id AND p.status = 'active'
  GROUP BY h2.id
) sub
WHERE h.id = sub.hashtag_id;
