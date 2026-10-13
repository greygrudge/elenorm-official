
CREATE TABLE IF NOT EXISTS public.pathao_reliability_cache (
  phone text PRIMARY KEY,
  payload jsonb NOT NULL,
  ok boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  hit_count integer NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS pathao_reliability_cache_expires_at_idx
  ON public.pathao_reliability_cache (expires_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.pathao_reliability_cache TO authenticated;
GRANT ALL ON public.pathao_reliability_cache TO service_role;

ALTER TABLE public.pathao_reliability_cache ENABLE ROW LEVEL SECURITY;

-- Only staff with pathao read access can look at raw cache rows.
CREATE POLICY "staff_read_reliability_cache" ON public.pathao_reliability_cache
  FOR SELECT TO authenticated
  USING (public.has_area_access(auth.uid(), 'pathao', 'read'));

CREATE POLICY "staff_write_reliability_cache" ON public.pathao_reliability_cache
  FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'pathao', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'pathao', 'write'));
