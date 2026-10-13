
CREATE TABLE public.web_vitals_events (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  route TEXT NOT NULL,
  metric TEXT NOT NULL,
  value DOUBLE PRECISION NOT NULL,
  rating TEXT NOT NULL,
  navigation_type TEXT,
  user_agent TEXT,
  device TEXT,
  connection TEXT,
  session_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX web_vitals_events_route_metric_idx ON public.web_vitals_events (route, metric, created_at DESC);
CREATE INDEX web_vitals_events_created_at_idx ON public.web_vitals_events (created_at DESC);
CREATE INDEX web_vitals_events_rating_idx ON public.web_vitals_events (rating, created_at DESC);

GRANT ALL ON public.web_vitals_events TO service_role;

ALTER TABLE public.web_vitals_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read vitals"
ON public.web_vitals_events
FOR SELECT
TO authenticated
USING (public.is_staff(auth.uid()));
