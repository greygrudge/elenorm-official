
-- ============ deployments =============
CREATE TABLE public.deployments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version TEXT NOT NULL,
  commit_sha TEXT,
  branch TEXT,
  environment TEXT NOT NULL DEFAULT 'production',
  build_ms INTEGER,
  deployer TEXT,
  notes TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  deployed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_deployments_deployed_at ON public.deployments (deployed_at DESC);
CREATE INDEX idx_deployments_env ON public.deployments (environment, deployed_at DESC);

GRANT SELECT ON public.deployments TO authenticated;
GRANT ALL ON public.deployments TO service_role;
ALTER TABLE public.deployments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "staff read deployments" ON public.deployments
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "admin insert deployments" ON public.deployments
  FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(),'admin'));
CREATE POLICY "admin update deployments" ON public.deployments
  FOR UPDATE TO authenticated USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

-- ============ api_request_events =============
CREATE TABLE public.api_request_events (
  id BIGSERIAL PRIMARY KEY,
  route TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'POST',
  status INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  user_id UUID,
  ip TEXT,
  error TEXT,
  payload_bytes INTEGER,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_api_events_created_at ON public.api_request_events (created_at DESC);
CREATE INDEX idx_api_events_route ON public.api_request_events (route, created_at DESC);
CREATE INDEX idx_api_events_status ON public.api_request_events (status) WHERE status >= 400;

GRANT SELECT ON public.api_request_events TO authenticated;
GRANT ALL ON public.api_request_events TO service_role;
ALTER TABLE public.api_request_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "staff read api events" ON public.api_request_events
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- ============ observability_alerts =============
CREATE TABLE public.observability_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  cause TEXT,
  confidence NUMERIC(4,3),
  suggested_fix TEXT,
  affected_routes TEXT[],
  affected_users INTEGER,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT observability_alerts_severity_check CHECK (severity IN ('info','warning','critical'))
);
CREATE INDEX idx_alerts_detected_at ON public.observability_alerts (detected_at DESC);
CREATE INDEX idx_alerts_open ON public.observability_alerts (category, severity) WHERE resolved_at IS NULL;

GRANT SELECT ON public.observability_alerts TO authenticated;
GRANT ALL ON public.observability_alerts TO service_role;
ALTER TABLE public.observability_alerts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "staff read alerts" ON public.observability_alerts
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "admin write alerts" ON public.observability_alerts
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin'))
  WITH CHECK (public.has_role(auth.uid(),'admin'));

CREATE TRIGGER touch_observability_alerts BEFORE UPDATE ON public.observability_alerts
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ============ retention helper for api_request_events =============
CREATE OR REPLACE FUNCTION public.purge_api_request_events()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE _n INTEGER;
BEGIN
  WITH del AS (
    DELETE FROM public.api_request_events WHERE created_at < now() - interval '7 days' RETURNING id
  ) SELECT count(*) INTO _n FROM del;
  RETURN COALESCE(_n, 0);
END $$;
REVOKE ALL ON FUNCTION public.purge_api_request_events() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purge_api_request_events() TO service_role;
