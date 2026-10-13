
-- error_events
CREATE TABLE public.error_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  severity text NOT NULL DEFAULT 'error' CHECK (severity IN ('info','warning','error','critical')),
  source text NOT NULL DEFAULT 'server' CHECK (source IN ('client','server','ai','webhook','other')),
  route text,
  user_id uuid,
  message text NOT NULL,
  stack text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved boolean NOT NULL DEFAULT false,
  resolved_at timestamptz,
  resolved_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_error_events_created_at ON public.error_events (created_at DESC);
CREATE INDEX idx_error_events_severity ON public.error_events (severity);
CREATE INDEX idx_error_events_source ON public.error_events (source);
CREATE INDEX idx_error_events_resolved ON public.error_events (resolved);

GRANT SELECT, UPDATE ON public.error_events TO authenticated;
GRANT ALL ON public.error_events TO service_role;

ALTER TABLE public.error_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff read errors" ON public.error_events
  FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "Admins update errors" ON public.error_events
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ai_insights
CREATE TABLE public.ai_insights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL DEFAULT 'analytics',
  period_start timestamptz,
  period_end timestamptz,
  summary text NOT NULL,
  metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  model text,
  provider text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_insights_created_at ON public.ai_insights (created_at DESC);

GRANT SELECT, INSERT, DELETE ON public.ai_insights TO authenticated;
GRANT ALL ON public.ai_insights TO service_role;

ALTER TABLE public.ai_insights ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff read insights" ON public.ai_insights
  FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "Admins insert insights" ON public.ai_insights
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins delete insights" ON public.ai_insights
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
