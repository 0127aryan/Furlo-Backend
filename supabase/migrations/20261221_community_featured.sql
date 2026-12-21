-- One featured pack for Discover Packs. Safe to re-run.
ALTER TABLE public.communities
  ADD COLUMN IF NOT EXISTS is_featured boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS communities_one_featured_idx
  ON public.communities (is_featured)
  WHERE is_featured = true;
