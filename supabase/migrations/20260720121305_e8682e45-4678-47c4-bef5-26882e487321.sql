
-- Health checks
CREATE TABLE public.health_checks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  target TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'endpoint',
  status TEXT NOT NULL,
  http_status INTEGER,
  latency_ms INTEGER,
  error TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_health_checks_target_created ON public.health_checks(target, created_at DESC);
CREATE INDEX idx_health_checks_created ON public.health_checks(created_at DESC);
GRANT SELECT ON public.health_checks TO authenticated;
GRANT ALL ON public.health_checks TO service_role;
ALTER TABLE public.health_checks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read health_checks" ON public.health_checks FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Synthetic checks
CREATE TABLE public.synthetic_checks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  route TEXT NOT NULL,
  status TEXT NOT NULL,
  http_status INTEGER,
  ttfb_ms INTEGER,
  total_ms INTEGER,
  bytes INTEGER,
  error TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_synthetic_checks_route_created ON public.synthetic_checks(route, created_at DESC);
CREATE INDEX idx_synthetic_checks_created ON public.synthetic_checks(created_at DESC);
GRANT SELECT ON public.synthetic_checks TO authenticated;
GRANT ALL ON public.synthetic_checks TO service_role;
ALTER TABLE public.synthetic_checks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read synthetic_checks" ON public.synthetic_checks FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Dependency status
CREATE TABLE public.dependency_status (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  dependency TEXT NOT NULL,
  status TEXT NOT NULL,
  latency_ms INTEGER,
  error TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_dependency_status_dep_created ON public.dependency_status(dependency, created_at DESC);
GRANT SELECT ON public.dependency_status TO authenticated;
GRANT ALL ON public.dependency_status TO service_role;
ALTER TABLE public.dependency_status ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read dependency_status" ON public.dependency_status FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Security events
CREATE TABLE public.security_events (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  ip TEXT,
  user_id UUID,
  route TEXT,
  message TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_security_events_type_created ON public.security_events(event_type, created_at DESC);
CREATE INDEX idx_security_events_ip ON public.security_events(ip, created_at DESC);
GRANT SELECT ON public.security_events TO authenticated;
GRANT ALL ON public.security_events TO service_role;
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read security_events" ON public.security_events FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Capacity snapshots
CREATE TABLE public.capacity_snapshots (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  metric TEXT NOT NULL,
  value NUMERIC NOT NULL,
  unit TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_capacity_snapshots_metric_created ON public.capacity_snapshots(metric, created_at DESC);
GRANT SELECT ON public.capacity_snapshots TO authenticated;
GRANT ALL ON public.capacity_snapshots TO service_role;
ALTER TABLE public.capacity_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read capacity_snapshots" ON public.capacity_snapshots FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Backup verifications
CREATE TABLE public.backup_verifications (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  backup_id TEXT,
  status TEXT NOT NULL,
  size_bytes BIGINT,
  duration_ms INTEGER,
  integrity_ok BOOLEAN,
  restore_ok BOOLEAN,
  error TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_backup_verifications_created ON public.backup_verifications(created_at DESC);
GRANT SELECT ON public.backup_verifications TO authenticated;
GRANT ALL ON public.backup_verifications TO service_role;
ALTER TABLE public.backup_verifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read backup_verifications" ON public.backup_verifications FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- Error groups (rollup of error_events by fingerprint)
CREATE OR REPLACE VIEW public.error_groups
WITH (security_invoker = on) AS
SELECT
  md5(coalesce(regexp_replace(message, '\d+', 'N', 'g'), '') || '::' || coalesce(source, '')) AS fingerprint,
  min(message) AS message,
  source,
  count(*)::bigint AS occurrences,
  min(created_at) AS first_seen,
  max(created_at) AS last_seen,
  array_agg(DISTINCT route) FILTER (WHERE route IS NOT NULL) AS routes,
  max(severity) AS max_severity
FROM public.error_events
GROUP BY fingerprint, source;
GRANT SELECT ON public.error_groups TO authenticated;
