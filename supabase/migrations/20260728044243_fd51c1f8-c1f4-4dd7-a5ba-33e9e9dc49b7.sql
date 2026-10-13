
ALTER TABLE public.feature_flags
  ADD COLUMN IF NOT EXISTS variants jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS default_variant text,
  ADD COLUMN IF NOT EXISTS allowlist_user_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS blocklist_user_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS allowlist_emails text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS blocklist_emails text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS prerequisites text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS kill_switch boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS kill_reason text,
  ADD COLUMN IF NOT EXISTS impressions bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_evaluated_at timestamptz;

CREATE INDEX IF NOT EXISTS feature_flags_tags_idx ON public.feature_flags USING gin (tags);

-- Rich evaluator: returns { enabled, variant, reason }
CREATE OR REPLACE FUNCTION public.evaluate_feature_flag_v2(
  _key text,
  _user_id uuid DEFAULT NULL,
  _email text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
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

  -- Blocklist wins over allowlist
  IF _user_id IS NOT NULL AND _user_id = ANY(f.blocklist_user_ids) THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'blocklist_user');
  END IF;
  IF email_norm <> '' AND email_norm = ANY(f.blocklist_emails) THEN
    RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'blocklist_email');
  END IF;

  -- Allowlist bypasses everything else (except block/kill/archive)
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

  -- Audience gating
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
      SELECT public.is_staff(_user_id) INTO is_staff_u;
      IF NOT is_staff_u THEN
        RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'audience_staff_only');
      END IF;
    ELSE
      SELECT public.has_role(_user_id, 'admin') INTO is_admin_u;
      IF NOT is_admin_u THEN
        RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'audience_admin_only');
      END IF;
    END IF;
  END IF;

  -- Prerequisites: every listed flag must evaluate enabled for this user
  IF f.prerequisites IS NOT NULL AND array_length(f.prerequisites, 1) IS NOT NULL THEN
    FOREACH prereq IN ARRAY f.prerequisites LOOP
      SELECT (public.evaluate_feature_flag_v2(prereq, _user_id, _email) ->> 'enabled')::boolean
        INTO prereq_on;
      IF NOT coalesce(prereq_on, false) THEN
        RETURN jsonb_build_object('enabled', false, 'variant', null, 'reason', 'prerequisite_' || prereq);
      END IF;
    END LOOP;
  END IF;

  -- Rollout percentage with deterministic bucket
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

  -- Variant selection (if variants defined)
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

REVOKE ALL ON FUNCTION public.evaluate_feature_flag_v2(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.evaluate_feature_flag_v2(text, uuid, text) TO anon, authenticated;

-- Keep old boolean evaluator wrapping v2 for back-compat
CREATE OR REPLACE FUNCTION public.evaluate_feature_flag(_key text, _user_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((public.evaluate_feature_flag_v2(_key, _user_id, NULL) ->> 'enabled')::boolean, false);
$$;

-- Impression bump (fire-and-forget from server code)
CREATE OR REPLACE FUNCTION public.increment_flag_impression(_key text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.feature_flags
  SET impressions = impressions + 1, last_evaluated_at = now()
  WHERE key = _key;
$$;

REVOKE ALL ON FUNCTION public.increment_flag_impression(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_flag_impression(text) TO anon, authenticated;

-- Clone a flag definition
CREATE OR REPLACE FUNCTION public.clone_feature_flag(_src text, _new_key text, _new_label text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.feature_flags (
    key, label, description, category, enabled, config,
    rollout_percentage, audience, enable_at, disable_at, owner,
    variants, default_variant, allowlist_user_ids, blocklist_user_ids,
    allowlist_emails, blocklist_emails, prerequisites, tags
  )
  SELECT _new_key, _new_label, description, category, false, config,
         rollout_percentage, audience, NULL, NULL, owner,
         variants, default_variant, allowlist_user_ids, blocklist_user_ids,
         allowlist_emails, blocklist_emails, prerequisites, tags
  FROM public.feature_flags WHERE key = _src;
END;
$$;

REVOKE ALL ON FUNCTION public.clone_feature_flag(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.clone_feature_flag(text, text, text) TO authenticated;
