-- Phase 4: Microsoft Clarity Data Export API response & daily quota cache.
-- Clarity limits Data Export requests to 10 API calls/day per project (UTC day).
-- Only staff can read this table via authenticated session; writes go through
-- supabaseAdmin (service_role) inside src/lib/clarity-export.server.ts.

CREATE TABLE IF NOT EXISTS public.clarity_export_cache (
  id TEXT PRIMARY KEY DEFAULT 'default',
  day_utc DATE NOT NULL DEFAULT (now() AT TIME ZONE 'utc')::date,
  calls_used_today INTEGER NOT NULL DEFAULT 0 CHECK (calls_used_today >= 0),
  last_fetched_at TIMESTAMPTZ,
  num_of_days INTEGER NOT NULL DEFAULT 3 CHECK (num_of_days BETWEEN 1 AND 3),
  by_url JSONB NOT NULL DEFAULT '[]'::jsonb,
  by_device JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.clarity_export_cache (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.clarity_export_cache ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.clarity_export_cache FROM anon, authenticated;
GRANT SELECT ON public.clarity_export_cache TO authenticated;

DROP POLICY IF EXISTS "Staff can read clarity export cache" ON public.clarity_export_cache;
CREATE POLICY "Staff can read clarity export cache"
  ON public.clarity_export_cache
  FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));
