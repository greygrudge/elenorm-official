-- Phase 2: Database & Supabase RLS / SECURITY DEFINER RPC Fortress
-- Zero-downtime prerequisite: server callers of reviews_public, feature_flags_public,
-- increment_flag_impression, evaluate_feature_flag*, get_bestselling_product_ids,
-- trending_searches, and unified_search must already use supabaseAdmin before applying.

-- ============================================================================
-- 1. Tighten public.site_settings staff RLS (exclude sensitive server keys)
-- ============================================================================
DROP POLICY IF EXISTS "Staff can view all site settings" ON public.site_settings;
CREATE POLICY "Staff can view all site settings"
  ON public.site_settings
  FOR SELECT
  TO authenticated
  USING (
    public.is_staff(auth.uid())
    AND key NOT IN ('pathao', 'pathao_token', 'alerting')
  );

-- ============================================================================
-- 2. Split/scope TO public staff policies so anon never evaluates is_staff()
-- ============================================================================
DROP POLICY IF EXISTS "Public can view images of active products" ON public.product_images;
CREATE POLICY "Public can view images of active products"
  ON public.product_images
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_images.product_id AND p.active = true
    )
  );

DROP POLICY IF EXISTS "Staff can view all product images" ON public.product_images;
CREATE POLICY "Staff can view all product images"
  ON public.product_images
  FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

DROP POLICY IF EXISTS "Public can view variants of active products" ON public.product_variants;
CREATE POLICY "Public can view variants of active products"
  ON public.product_variants
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_variants.product_id AND p.active = true
    )
  );

DROP POLICY IF EXISTS "Staff can view all product variants" ON public.product_variants;
CREATE POLICY "Staff can view all product variants"
  ON public.product_variants
  FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

DROP POLICY IF EXISTS "Staff can read automation rules" ON public.automation_rules;
CREATE POLICY "Staff can read automation rules"
  ON public.automation_rules FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

DROP POLICY IF EXISTS "Admins can insert automation rules" ON public.automation_rules;
CREATE POLICY "Admins can insert automation rules"
  ON public.automation_rules FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admins can update automation rules" ON public.automation_rules;
CREATE POLICY "Admins can update automation rules"
  ON public.automation_rules FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Admins can delete automation rules" ON public.automation_rules;
CREATE POLICY "Admins can delete automation rules"
  ON public.automation_rules FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "pwa_install staff read" ON public.pwa_install_events;
CREATE POLICY "pwa_install staff read"
  ON public.pwa_install_events FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

DROP POLICY IF EXISTS "pwa_install staff delete" ON public.pwa_install_events;
CREATE POLICY "pwa_install staff delete"
  ON public.pwa_install_events FOR DELETE TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings'::text, 'write'::text));

DROP POLICY IF EXISTS "pwa_push staff read" ON public.pwa_push_events;
CREATE POLICY "pwa_push staff read"
  ON public.pwa_push_events FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

DROP POLICY IF EXISTS "pwa_push staff delete" ON public.pwa_push_events;
CREATE POLICY "pwa_push staff delete"
  ON public.pwa_push_events FOR DELETE TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings'::text, 'write'::text));

DROP POLICY IF EXISTS "pwa_history staff read" ON public.pwa_settings_history;
CREATE POLICY "pwa_history staff read"
  ON public.pwa_settings_history FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

DROP POLICY IF EXISTS "pwa_history staff write" ON public.pwa_settings_history;
CREATE POLICY "pwa_history staff write"
  ON public.pwa_settings_history FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings'::text, 'write'::text))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings'::text, 'write'::text));

-- ============================================================================
-- 3. Convert SECURITY DEFINER views to security_invoker = on (schema unchanged)
-- ============================================================================
ALTER VIEW public.reviews_public SET (security_invoker = on);
ALTER VIEW public.feature_flags_public SET (security_invoker = on);

REVOKE ALL ON public.reviews_public, public.feature_flags_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.reviews_public, public.feature_flags_public TO service_role;

-- ============================================================================
-- 4. Harden SECURITY DEFINER functions (guards, advisory lock, search_path)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.staff_can_write_orders(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
  SELECT _user_id IS NOT NULL
     AND _user_id = auth.uid()
     AND EXISTS (
       SELECT 1 FROM public.user_roles
       WHERE user_id = _user_id
         AND role::text IN ('owner', 'admin', 'manager', 'employee')
     );
$$;

CREATE OR REPLACE FUNCTION public.support_claim(
  _conversation_id uuid,
  _release boolean DEFAULT false,
  _force boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _can_write boolean := false;
  _prev uuid;
  _prev_at timestamptz;
  _stale boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _uid
      AND role::text IN ('owner', 'admin', 'manager', 'employee')
  ) INTO _can_write;

  IF _uid IS NULL OR NOT _can_write THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  SELECT assigned_to, assigned_at INTO _prev, _prev_at
    FROM public.support_conversations
   WHERE id = _conversation_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation not found';
  END IF;

  _stale := _prev_at IS NULL OR _prev_at < now() - interval '10 minutes';

  IF _release THEN
    IF _prev IS NOT NULL AND _prev <> _uid AND NOT _force THEN
      RAISE EXCEPTION 'Attended by another team member';
    END IF;
    UPDATE public.support_conversations
       SET assigned_to = NULL, assigned_at = NULL
     WHERE id = _conversation_id;
    RETURN jsonb_build_object('ok', true, 'assigned_to', NULL, 'previous', _prev);
  END IF;

  IF _prev IS NOT NULL AND _prev <> _uid AND NOT _stale AND NOT _force THEN
    RAISE EXCEPTION 'Already attended by another team member';
  END IF;

  UPDATE public.support_conversations
     SET assigned_to = _uid, assigned_at = now()
   WHERE id = _conversation_id;

  RETURN jsonb_build_object('ok', true, 'assigned_to', _uid, 'previous', _prev);
END;
$$;

CREATE OR REPLACE FUNCTION public.evaluate_feature_flag_v2(
  _key text,
  _user_id uuid DEFAULT NULL::uuid,
  _email text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
DECLARE
  f record;
  now_ts timestamptz := now();
  bucket int;
  is_staff_u boolean := false;
  is_admin_u boolean := false;
  prereq text;
  prereq_on boolean;
  chosen text;
  variant_arr jsonb;
  cum int;
  target int;
  v jsonb;
  email_norm text := lower(coalesce(_email, ''));
BEGIN
  SELECT * INTO f FROM public.feature_flags WHERE key = _key;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'not_found');
  END IF;

  IF f.archived THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'archived');
  END IF;

  IF f.kill_switch THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'kill_switch');
  END IF;

  IF _user_id IS NOT NULL AND _user_id = ANY(f.blocklist_user_ids) THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'blocklist_user');
  END IF;
  IF email_norm <> '' AND email_norm = ANY(f.blocklist_emails) THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'blocklist_email');
  END IF;

  IF _user_id IS NOT NULL AND _user_id = ANY(f.allowlist_user_ids) THEN
    RETURN jsonb_build_object('enabled', true, 'variant', f.default_variant, 'reason', 'allowlist_user');
  END IF;
  IF email_norm <> '' AND email_norm = ANY(f.allowlist_emails) THEN
    RETURN jsonb_build_object('enabled', true, 'variant', f.default_variant, 'reason', 'allowlist_email');
  END IF;

  IF NOT f.enabled THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'disabled');
  END IF;

  IF f.enable_at IS NOT NULL AND now_ts < f.enable_at THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'schedule_not_started');
  END IF;
  IF f.disable_at IS NOT NULL AND now_ts >= f.disable_at THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'schedule_ended');
  END IF;

  IF f.audience = 'anon' AND _user_id IS NOT NULL THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'audience_anon_only');
  END IF;
  IF f.audience = 'authenticated' AND _user_id IS NULL THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'audience_auth_required');
  END IF;
  IF f.audience IN ('staff', 'admin') THEN
    IF _user_id IS NULL THEN
      RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'audience_auth_required');
    END IF;
    IF f.audience = 'staff' THEN
      SELECT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = _user_id
          AND role::text IN ('owner', 'admin', 'manager', 'employee', 'viewer')
      ) INTO is_staff_u;
      IF NOT is_staff_u THEN
        RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'audience_staff_only');
      END IF;
    ELSE
      SELECT EXISTS (
        SELECT 1 FROM public.user_roles
        WHERE user_id = _user_id
          AND role::text IN ('owner', 'admin')
      ) INTO is_admin_u;
      IF NOT is_admin_u THEN
        RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'audience_admin_only');
      END IF;
    END IF;
  END IF;

  IF f.prerequisites IS NOT NULL AND array_length(f.prerequisites, 1) IS NOT NULL THEN
    FOREACH prereq IN ARRAY f.prerequisites LOOP
      SELECT (public.evaluate_feature_flag_v2(prereq, _user_id, _email) ->> 'enabled')::boolean
        INTO prereq_on;
      IF NOT coalesce(prereq_on, false) THEN
        RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'prerequisite_' || prereq);
      END IF;
    END LOOP;
  END IF;

  IF f.rollout_percentage < 100 THEN
    IF _user_id IS NULL THEN
      bucket := (abs(hashtext(f.key || ':anon:' || coalesce(email_norm, ''))) % 100);
    ELSE
      bucket := (abs(hashtext(f.key || ':' || _user_id::text)) % 100);
    END IF;
    IF bucket >= f.rollout_percentage THEN
      RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'rollout_excluded');
    END IF;
  END IF;

  chosen := f.default_variant;
  variant_arr := f.variants;
  IF jsonb_typeof(variant_arr) = 'array' AND jsonb_array_length(variant_arr) > 0 THEN
    target := (abs(hashtext(f.key || ':variant:' || coalesce(_user_id::text, email_norm, 'anon'))) % 100);
    cum := 0;
    FOR v IN SELECT * FROM jsonb_array_elements(variant_arr) LOOP
      cum := cum + coalesce((v->>'weight')::int, 0);
      IF target < cum THEN
        chosen := v->>'name';
        EXIT;
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('enabled', true, 'variant', chosen, 'reason', 'match');
END;
$$;

CREATE OR REPLACE FUNCTION public.check_rate_limit(
  _key text,
  _max integer,
  _window_seconds integer
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
DECLARE
  _win integer := GREATEST(coalesce(_window_seconds, 60), 1);
  _since timestamptz := now() - make_interval(secs => _win);
  _purge_before timestamptz := now() - make_interval(secs => GREATEST(_win, 86400));
  _count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(_key));

  DELETE FROM public.rate_limits
   WHERE key = _key AND created_at < _purge_before;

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

-- ============================================================================
-- 5. Least-privilege EXECUTE grants on SECURITY DEFINER functions
-- ============================================================================

-- 5a. Service-role ONLY (20 functions: admin/internal RPCs, server-gated reads, triggers)
REVOKE ALL ON FUNCTION
  public.clone_feature_flag(text, text, text),
  public.resolve_username_to_email(text),
  public.is_username_available(text),
  public.get_rls_posture(),
  public.purge_analytics_event_log(),
  public.purge_api_request_events(),
  public.purge_cms_events(),
  public.increment_flag_impression(text),
  public.evaluate_feature_flag(text, uuid),
  public.evaluate_feature_flag_v2(text, uuid, text),
  public.get_bestselling_product_ids(integer, integer, integer),
  public.trending_searches(timestamptz, integer),
  public.is_search_blocked(text),
  public.admin_customers_summary(),
  public.admin_shared_ip_peers(text[], text),
  public.increment_review_helpful(uuid),
  public.customer_profiles_restrict_self_update(),
  public.feature_flags_log_history(),
  public.rls_auto_enable(),
  public.support_messages_sync_conversation()
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.clone_feature_flag(text, text, text),
  public.resolve_username_to_email(text),
  public.is_username_available(text),
  public.get_rls_posture(),
  public.purge_analytics_event_log(),
  public.purge_api_request_events(),
  public.purge_cms_events(),
  public.increment_flag_impression(text),
  public.evaluate_feature_flag(text, uuid),
  public.evaluate_feature_flag_v2(text, uuid, text),
  public.get_bestselling_product_ids(integer, integer, integer),
  public.trending_searches(timestamptz, integer),
  public.is_search_blocked(text),
  public.admin_customers_summary(),
  public.admin_shared_ip_peers(text[], text),
  public.increment_review_helpful(uuid),
  public.customer_profiles_restrict_self_update(),
  public.feature_flags_log_history(),
  public.rls_auto_enable(),
  public.support_messages_sync_conversation()
TO service_role;

-- 5b. Authenticated + service_role ONLY (15 functions: internal auth.uid()/is_staff checks)
REVOKE ALL ON FUNCTION
  public.bootstrap_owner(),
  public.is_staff(uuid),
  public.staff_can_write_orders(uuid),
  public.security_compute_order_risk(uuid),
  public.security_customer_insights(uuid),
  public.security_customer_score(uuid),
  public.security_customer_timeline(uuid, integer),
  public.security_dashboard_widgets(),
  public.security_global_search(text),
  public.security_ip_intelligence(text),
  public.security_order_verification(uuid),
  public.support_agent_leaderboard(timestamptz),
  public.support_claim(uuid, boolean, boolean),
  public.support_queue(text, text, boolean, text, integer, integer),
  public.support_queue_stats()
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.bootstrap_owner(),
  public.is_staff(uuid),
  public.staff_can_write_orders(uuid),
  public.security_compute_order_risk(uuid),
  public.security_customer_insights(uuid),
  public.security_customer_score(uuid),
  public.security_customer_timeline(uuid, integer),
  public.security_dashboard_widgets(),
  public.security_global_search(text),
  public.security_ip_intelligence(text),
  public.security_order_verification(uuid),
  public.support_agent_leaderboard(timestamptz),
  public.support_claim(uuid, boolean, boolean),
  public.support_queue(text, text, boolean, text, integer, integer),
  public.support_queue_stats()
TO authenticated, service_role;

-- ============================================================================
-- 6. Webhook idempotency table (Phase 5 foundation, forced RLS, service_role only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  event_key text NOT NULL,
  payload_hash text,
  processed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_key)
);

CREATE INDEX IF NOT EXISTS webhook_events_processed_at_idx
  ON public.webhook_events (processed_at);

ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_events FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.webhook_events TO service_role;
