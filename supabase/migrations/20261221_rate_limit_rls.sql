-- Rate-limit RPCs must keep working after RLS is enabled on rate_limit_buckets.
-- SECURITY DEFINER runs as owner postgres (bypasses RLS). Client roles cannot
-- call the functions or touch the table. Safe to re-run.

ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;

ALTER FUNCTION public.consume_rate_limit_bucket(
  text,
  numeric,
  bigint,
  numeric,
  numeric,
  numeric,
  numeric,
  bigint,
  uuid
) SECURITY DEFINER SET search_path = public, pg_temp;

ALTER FUNCTION public.reset_rate_limit_strikes(text)
  SECURITY DEFINER SET search_path = public, pg_temp;

REVOKE ALL ON TABLE public.rate_limit_buckets FROM anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.consume_rate_limit_bucket(
  text,
  numeric,
  bigint,
  numeric,
  numeric,
  numeric,
  numeric,
  bigint,
  uuid
) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.reset_rate_limit_strikes(text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.consume_rate_limit_bucket(
  text,
  numeric,
  bigint,
  numeric,
  numeric,
  numeric,
  numeric,
  bigint,
  uuid
) TO service_role;

GRANT EXECUTE ON FUNCTION public.reset_rate_limit_strikes(text) TO service_role;
