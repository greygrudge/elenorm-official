
-- Additive columns (backward-compatible; existing `enabled` remains authoritative kill-switch)
ALTER TABLE public.feature_flags
  ADD COLUMN IF NOT EXISTS rollout_percentage smallint NOT NULL DEFAULT 100
    CHECK (rollout_percentage >= 0 AND rollout_percentage <= 100),
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'all'
    CHECK (audience IN ('all','anon','authenticated','staff','admin')),
  ADD COLUMN IF NOT EXISTS enable_at timestamptz,
  ADD COLUMN IF NOT EXISTS disable_at timestamptz,
  ADD COLUMN IF NOT EXISTS owner text,
  ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_by uuid;

-- History table
CREATE TABLE IF NOT EXISTS public.feature_flag_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flag_key text NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid,
  before jsonb,
  after jsonb,
  diff jsonb
);
CREATE INDEX IF NOT EXISTS feature_flag_history_key_idx
  ON public.feature_flag_history (flag_key, changed_at DESC);

GRANT SELECT, INSERT ON public.feature_flag_history TO authenticated;
GRANT ALL ON public.feature_flag_history TO service_role;
ALTER TABLE public.feature_flag_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ffh_admin_read" ON public.feature_flag_history;
CREATE POLICY "ffh_admin_read" ON public.feature_flag_history
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Trigger that logs updates
CREATE OR REPLACE FUNCTION public.feature_flags_log_history()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before jsonb;
  v_after  jsonb;
  v_diff   jsonb := '{}'::jsonb;
  v_key text;
BEGIN
  v_before := to_jsonb(OLD) - 'created_at' - 'updated_at';
  v_after  := to_jsonb(NEW) - 'created_at' - 'updated_at';
  FOR v_key IN SELECT jsonb_object_keys(v_after) LOOP
    IF v_before->v_key IS DISTINCT FROM v_after->v_key THEN
      v_diff := v_diff || jsonb_build_object(v_key, jsonb_build_object('from', v_before->v_key, 'to', v_after->v_key));
    END IF;
  END LOOP;
  IF v_diff <> '{}'::jsonb THEN
    INSERT INTO public.feature_flag_history (flag_key, changed_by, before, after, diff)
    VALUES (NEW.key, NEW.updated_by, v_before, v_after, v_diff);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS feature_flags_history_trg ON public.feature_flags;
CREATE TRIGGER feature_flags_history_trg
  AFTER UPDATE ON public.feature_flags
  FOR EACH ROW EXECUTE FUNCTION public.feature_flags_log_history();

-- Evaluation helper: single source of truth for "is this flag on for this user right now?"
CREATE OR REPLACE FUNCTION public.evaluate_feature_flag(_key text, _user_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  f public.feature_flags%ROWTYPE;
  bucket int;
BEGIN
  SELECT * INTO f FROM public.feature_flags WHERE key = _key;
  IF NOT FOUND THEN RETURN true; END IF; -- unknown flags default on (matches existing hook)
  IF f.archived THEN RETURN false; END IF;
  IF NOT f.enabled THEN RETURN false; END IF;
  IF f.enable_at IS NOT NULL AND now() < f.enable_at THEN RETURN false; END IF;
  IF f.disable_at IS NOT NULL AND now() >= f.disable_at THEN RETURN false; END IF;

  -- Audience gate
  IF f.audience = 'anon' AND _user_id IS NOT NULL THEN RETURN false; END IF;
  IF f.audience = 'authenticated' AND _user_id IS NULL THEN RETURN false; END IF;
  IF f.audience = 'staff' THEN
    IF _user_id IS NULL OR NOT public.is_staff(_user_id) THEN RETURN false; END IF;
  END IF;
  IF f.audience = 'admin' THEN
    IF _user_id IS NULL OR NOT public.has_role(_user_id, 'admin'::public.app_role) THEN RETURN false; END IF;
  END IF;

  -- Rollout %: deterministic per (key,user). Anons hash on key only.
  IF f.rollout_percentage >= 100 THEN RETURN true; END IF;
  IF f.rollout_percentage <= 0 THEN RETURN false; END IF;
  bucket := (abs(hashtext(f.key || ':' || COALESCE(_user_id::text, 'anon'))) % 100);
  RETURN bucket < f.rollout_percentage;
END;
$$;

GRANT EXECUTE ON FUNCTION public.evaluate_feature_flag(text, uuid) TO anon, authenticated;
