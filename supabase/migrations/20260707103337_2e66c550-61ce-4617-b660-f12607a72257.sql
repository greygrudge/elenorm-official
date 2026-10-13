
-- 1) AI CONFIG (single-row keyed table)
CREATE TABLE public.ai_config (
  id text PRIMARY KEY DEFAULT 'singleton' CHECK (id = 'singleton'),
  enabled boolean NOT NULL DEFAULT true,
  active_provider text NOT NULL DEFAULT 'gemini',
  active_model text NOT NULL DEFAULT 'gemini-2.5-flash',
  temperature numeric NOT NULL DEFAULT 0.7,
  max_tokens integer NOT NULL DEFAULT 2048,
  rate_limit_per_minute integer NOT NULL DEFAULT 30,
  fallback_provider text,
  fallback_model text,
  logging_enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.ai_config TO authenticated;
GRANT ALL ON public.ai_config TO service_role;
ALTER TABLE public.ai_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read ai_config" ON public.ai_config FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));
CREATE POLICY "manager write ai_config" ON public.ai_config FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));
CREATE TRIGGER trg_ai_config_updated BEFORE UPDATE ON public.ai_config
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.ai_config (id) VALUES ('singleton') ON CONFLICT DO NOTHING;

-- 2) AI PROMPTS (library)
CREATE TABLE public.ai_prompts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  category text NOT NULL DEFAULT 'general',
  content text NOT NULL,
  system_prompt text,
  favorite boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_prompts TO authenticated;
GRANT ALL ON public.ai_prompts TO service_role;
ALTER TABLE public.ai_prompts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read prompts" ON public.ai_prompts FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));
CREATE POLICY "manager write prompts" ON public.ai_prompts FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));
CREATE TRIGGER trg_ai_prompts_updated BEFORE UPDATE ON public.ai_prompts
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
CREATE INDEX ai_prompts_category_idx ON public.ai_prompts (category);
CREATE INDEX ai_prompts_favorite_idx ON public.ai_prompts (favorite) WHERE favorite = true;

-- 3) AI HISTORY (call log)
CREATE TABLE public.ai_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  feature text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  prompt text NOT NULL,
  response text,
  tokens_input integer,
  tokens_output integer,
  cost_estimate_usd numeric,
  duration_ms integer,
  status text NOT NULL DEFAULT 'ok',
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.ai_history TO authenticated;
GRANT ALL ON public.ai_history TO service_role;
ALTER TABLE public.ai_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff read own history" ON public.ai_history FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()) AND (user_id = auth.uid() OR public.has_role(auth.uid(), 'admin'::app_role)));
CREATE POLICY "staff insert own history" ON public.ai_history FOR INSERT TO authenticated
  WITH CHECK (public.is_staff(auth.uid()) AND user_id = auth.uid());
CREATE INDEX ai_history_created_idx ON public.ai_history (created_at DESC);
CREATE INDEX ai_history_user_idx ON public.ai_history (user_id, created_at DESC);
CREATE INDEX ai_history_feature_idx ON public.ai_history (feature, created_at DESC);
