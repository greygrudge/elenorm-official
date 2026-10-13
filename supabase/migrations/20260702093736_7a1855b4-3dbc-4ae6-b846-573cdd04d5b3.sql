
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', r.tablename);
  END LOOP;
END $$;

GRANT SELECT ON public.products          TO anon, authenticated;
GRANT SELECT ON public.product_variants  TO anon, authenticated;
GRANT SELECT ON public.product_images    TO anon, authenticated;
GRANT SELECT ON public.homepage_blocks   TO anon, authenticated;
GRANT SELECT ON public.shipping_zones    TO anon, authenticated;
GRANT SELECT ON public.site_settings     TO anon, authenticated;

GRANT SELECT ON public.user_roles TO authenticated;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname='public' LOOP
    EXECUTE format('GRANT ALL ON public.%I TO service_role', r.tablename);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "public read approved reviews (no email)" ON public.reviews;

DROP VIEW IF EXISTS public.reviews_public;
CREATE VIEW public.reviews_public
  WITH (security_invoker = false, security_barrier = true)
AS
SELECT id, product_id, rating, body, images, status, admin_reply, pinned, created_at
FROM public.reviews
WHERE status = 'approved';

GRANT SELECT ON public.reviews_public TO anon, authenticated;

CREATE TABLE IF NOT EXISTS public.rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rate_limits_key_created_at_idx
  ON public.rate_limits (key, created_at DESC);

GRANT ALL ON public.rate_limits TO service_role;
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  _key text, _max integer, _window_seconds integer
) RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _since timestamptz := now() - make_interval(secs => _window_seconds);
  _count integer;
BEGIN
  DELETE FROM public.rate_limits WHERE created_at < now() - interval '1 day';
  SELECT count(*) INTO _count
    FROM public.rate_limits
    WHERE key = _key AND created_at >= _since;
  IF _count >= _max THEN
    RETURN false;
  END IF;
  INSERT INTO public.rate_limits (key) VALUES (_key);
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO service_role;
