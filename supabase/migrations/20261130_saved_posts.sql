-- =========================================================
-- Phase 11: Saved Posts (Saved Barks / Bookmarks)
-- Date: 2026-11-30
-- =========================================================

CREATE TABLE IF NOT EXISTS public.saved_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, post_id)
);

CREATE INDEX IF NOT EXISTS saved_posts_user_created_desc_idx
  ON public.saved_posts (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS saved_posts_post_id_idx
  ON public.saved_posts (post_id);

ALTER TABLE public.saved_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own saved posts" ON public.saved_posts;

CREATE POLICY "Users can manage own saved posts"
  ON public.saved_posts
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
