
-- ============================================================================
-- security_events: extend with geo/device/session/UTM/risk fields
-- ============================================================================
ALTER TABLE public.security_events
  ADD COLUMN IF NOT EXISTS session_id text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS region text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS timezone text,
  ADD COLUMN IF NOT EXISTS browser text,
  ADD COLUMN IF NOT EXISTS browser_version text,
  ADD COLUMN IF NOT EXISTS os text,
  ADD COLUMN IF NOT EXISTS device_type text,
  ADD COLUMN IF NOT EXISTS screen_resolution text,
  ADD COLUMN IF NOT EXISTS language text,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS referrer text,
  ADD COLUMN IF NOT EXISTS requested_url text,
  ADD COLUMN IF NOT EXISTS utm_source text,
  ADD COLUMN IF NOT EXISTS utm_medium text,
  ADD COLUMN IF NOT EXISTS utm_campaign text,
  ADD COLUMN IF NOT EXISTS risk_level text,
  ADD COLUMN IF NOT EXISTS event_category text;

CREATE INDEX IF NOT EXISTS idx_security_events_user_created
  ON public.security_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_security_events_session_created
  ON public.security_events (session_id, created_at DESC)
  WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_security_events_category_created
  ON public.security_events (event_category, created_at DESC)
  WHERE event_category IS NOT NULL;

-- ============================================================================
-- api_request_events: extend with page-view context
-- ============================================================================
ALTER TABLE public.api_request_events
  ADD COLUMN IF NOT EXISTS session_id text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS region text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS browser text,
  ADD COLUMN IF NOT EXISTS os text,
  ADD COLUMN IF NOT EXISTS device_type text,
  ADD COLUMN IF NOT EXISTS referrer text,
  ADD COLUMN IF NOT EXISTS requested_url text,
  ADD COLUMN IF NOT EXISTS utm_source text,
  ADD COLUMN IF NOT EXISTS utm_medium text,
  ADD COLUMN IF NOT EXISTS utm_campaign text,
  ADD COLUMN IF NOT EXISTS language text,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS event_type text NOT NULL DEFAULT 'api';

CREATE INDEX IF NOT EXISTS idx_api_events_session_created
  ON public.api_request_events (session_id, created_at DESC)
  WHERE session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_api_events_user_created
  ON public.api_request_events (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_api_events_event_type_created
  ON public.api_request_events (event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_events_country_created
  ON public.api_request_events (country, created_at DESC)
  WHERE country IS NOT NULL;

-- ============================================================================
-- admin_activity_log: extend with device/session
-- ============================================================================
ALTER TABLE public.admin_activity_log
  ADD COLUMN IF NOT EXISTS region text,
  ADD COLUMN IF NOT EXISTS timezone text,
  ADD COLUMN IF NOT EXISTS browser text,
  ADD COLUMN IF NOT EXISTS os text,
  ADD COLUMN IF NOT EXISTS device_type text,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS session_id text,
  ADD COLUMN IF NOT EXISTS referrer text;

CREATE INDEX IF NOT EXISTS idx_admin_activity_user_created
  ON public.admin_activity_log (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_admin_activity_action_created
  ON public.admin_activity_log (action, created_at DESC);

-- ============================================================================
-- orders: capture IP/device at checkout (nullable, non-breaking)
-- ============================================================================
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS ip_address text,
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS region text,
  ADD COLUMN IF NOT EXISTS city text,
  ADD COLUMN IF NOT EXISTS timezone text,
  ADD COLUMN IF NOT EXISTS browser text,
  ADD COLUMN IF NOT EXISTS os text,
  ADD COLUMN IF NOT EXISTS device_type text,
  ADD COLUMN IF NOT EXISTS user_agent text,
  ADD COLUMN IF NOT EXISTS session_id text;

CREATE INDEX IF NOT EXISTS idx_orders_ip_created
  ON public.orders (ip_address, created_at DESC)
  WHERE ip_address IS NOT NULL;

-- ============================================================================
-- geo_ip_cache: cache ip-api lookups
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.geo_ip_cache (
  ip text PRIMARY KEY,
  country text,
  region text,
  city text,
  timezone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.geo_ip_cache TO authenticated;
GRANT ALL ON public.geo_ip_cache TO service_role;

ALTER TABLE public.geo_ip_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff read geo_ip_cache" ON public.geo_ip_cache;
CREATE POLICY "staff read geo_ip_cache" ON public.geo_ip_cache
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

-- ============================================================================
-- trusted_devices: per-user known devices
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.trusted_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  fingerprint text NOT NULL,
  label text,
  user_agent text,
  last_ip text,
  last_country text,
  last_city text,
  trusted boolean NOT NULL DEFAULT false,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, fingerprint)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.trusted_devices TO authenticated;
GRANT ALL ON public.trusted_devices TO service_role;

ALTER TABLE public.trusted_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users manage own trusted devices" ON public.trusted_devices;
CREATE POLICY "users manage own trusted devices" ON public.trusted_devices
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "staff read all trusted devices" ON public.trusted_devices;
CREATE POLICY "staff read all trusted devices" ON public.trusted_devices
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE INDEX IF NOT EXISTS idx_trusted_devices_user_last_seen
  ON public.trusted_devices (user_id, last_seen DESC);

CREATE TRIGGER trusted_devices_touch_updated_at
  BEFORE UPDATE ON public.trusted_devices
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ============================================================================
-- audit_settings: retention config (singleton)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.audit_settings (
  id boolean PRIMARY KEY DEFAULT true,
  retention_days jsonb NOT NULL DEFAULT '{
    "page_view": 30,
    "security_event": 180,
    "admin_activity": 365,
    "geo_ip_cache": 90
  }'::jsonb,
  fraud_thresholds jsonb NOT NULL DEFAULT '{
    "same_ip_accounts_24h": 5,
    "failed_logins_15m": 5,
    "rapid_signup_ip_1h": 3,
    "orders_per_ip_1h": 3
  }'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_settings_singleton CHECK (id = true)
);

INSERT INTO public.audit_settings (id) VALUES (true)
  ON CONFLICT (id) DO NOTHING;

GRANT SELECT ON public.audit_settings TO authenticated;
GRANT ALL ON public.audit_settings TO service_role;

ALTER TABLE public.audit_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "staff read audit settings" ON public.audit_settings;
CREATE POLICY "staff read audit settings" ON public.audit_settings
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

DROP POLICY IF EXISTS "admins update audit settings" ON public.audit_settings;
CREATE POLICY "admins update audit settings" ON public.audit_settings
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER audit_settings_touch_updated_at
  BEFORE UPDATE ON public.audit_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ============================================================================
-- Extend run_data_retention to also purge geo_ip_cache
-- ============================================================================
CREATE OR REPLACE FUNCTION public.run_data_retention()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  d_rate int := 0; d_search int := 0; d_err_r int := 0; d_err_u int := 0;
  d_admin int := 0; d_email int := 0; d_notif int := 0; d_geo int := 0;
  d_pageview int := 0; d_secevent int := 0;
  ret jsonb;
  retention_pageview int := 30;
  retention_secevent int := 180;
  retention_geo int := 90;
BEGIN
  BEGIN
    SELECT retention_days INTO ret FROM public.audit_settings WHERE id = true;
    IF ret IS NOT NULL THEN
      retention_pageview := COALESCE((ret->>'page_view')::int, 30);
      retention_secevent := COALESCE((ret->>'security_event')::int, 180);
      retention_geo      := COALESCE((ret->>'geo_ip_cache')::int, 90);
    END IF;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  DELETE FROM public.rate_limits WHERE created_at < now() - interval '7 days';
  GET DIAGNOSTICS d_rate = ROW_COUNT;

  BEGIN
    DELETE FROM public.search_query_log WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS d_search = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.error_events
    WHERE created_at < now() - interval '30 days' AND resolved_at IS NOT NULL;
    GET DIAGNOSTICS d_err_r = ROW_COUNT;
    DELETE FROM public.error_events WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS d_err_u = ROW_COUNT;
  EXCEPTION WHEN undefined_column OR undefined_table THEN
    BEGIN
      DELETE FROM public.error_events WHERE created_at < now() - interval '90 days';
      GET DIAGNOSTICS d_err_u = ROW_COUNT;
    EXCEPTION WHEN undefined_table THEN NULL; END;
  END;

  BEGIN
    DELETE FROM public.admin_activity_log WHERE created_at < now() - interval '365 days';
    GET DIAGNOSTICS d_admin = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.email_send_log WHERE created_at < now() - interval '180 days';
    GET DIAGNOSTICS d_email = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.notification_debounce WHERE created_at < now() - interval '30 days';
    GET DIAGNOSTICS d_notif = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.api_request_events
    WHERE event_type = 'page_view'
      AND created_at < now() - make_interval(days => retention_pageview);
    GET DIAGNOSTICS d_pageview = ROW_COUNT;
  EXCEPTION WHEN undefined_column OR undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.security_events
    WHERE created_at < now() - make_interval(days => retention_secevent);
    GET DIAGNOSTICS d_secevent = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.geo_ip_cache
    WHERE updated_at < now() - make_interval(days => retention_geo);
    GET DIAGNOSTICS d_geo = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  RETURN jsonb_build_object(
    'ran_at', now(),
    'rate_limits', d_rate,
    'search_query_log', d_search,
    'error_events_resolved', d_err_r,
    'error_events_unresolved', d_err_u,
    'admin_activity_log', d_admin,
    'email_send_log', d_email,
    'notification_debounce', d_notif,
    'page_views', d_pageview,
    'security_events', d_secevent,
    'geo_ip_cache', d_geo
  );
END;
$function$;
