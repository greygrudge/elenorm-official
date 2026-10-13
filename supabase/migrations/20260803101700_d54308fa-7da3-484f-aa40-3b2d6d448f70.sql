CREATE TABLE public.analytics_event_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  canonical_event text,
  meta_event text,
  custom_event boolean NOT NULL DEFAULT false,
  event_id text NOT NULL,
  source text NOT NULL DEFAULT 'browser',
  pixel_status text,
  capi_status text,
  capi_http_status integer,
  capi_skipped text,
  error text,
  value numeric,
  currency text,
  content_ids text[],
  num_items integer,
  transaction_id text,
  page_path text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX analytics_event_log_created_idx ON public.analytics_event_log (created_at DESC);
CREATE INDEX analytics_event_log_event_idx ON public.analytics_event_log (meta_event, created_at DESC);
CREATE INDEX analytics_event_log_event_id_idx ON public.analytics_event_log (event_id);

GRANT SELECT ON public.analytics_event_log TO authenticated;
GRANT ALL ON public.analytics_event_log TO service_role;

ALTER TABLE public.analytics_event_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read analytics event log"
ON public.analytics_event_log
FOR SELECT
TO authenticated
USING (public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.purge_analytics_event_log()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  removed integer;
BEGIN
  DELETE FROM public.analytics_event_log WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END;
$$;