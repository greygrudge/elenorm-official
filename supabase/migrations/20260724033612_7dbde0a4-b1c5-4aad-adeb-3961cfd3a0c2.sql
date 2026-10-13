
CREATE TABLE IF NOT EXISTS public.cms_media (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  url TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'r2',
  kind TEXT NOT NULL CHECK (kind IN ('image','video','other')),
  mime_type TEXT, bytes BIGINT, width INTEGER, height INTEGER,
  alt_text TEXT, folder TEXT,
  tags TEXT[] NOT NULL DEFAULT '{}',
  usage_count INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cms_media_folder_idx ON public.cms_media(folder);
CREATE INDEX IF NOT EXISTS cms_media_tags_idx ON public.cms_media USING GIN(tags);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cms_media TO authenticated;
GRANT ALL ON public.cms_media TO service_role;
ALTER TABLE public.cms_media ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cms_media staff read"  ON public.cms_media FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "cms_media staff write" ON public.cms_media FOR ALL    TO authenticated USING (public.has_area_access(auth.uid(),'homepage','write')) WITH CHECK (public.has_area_access(auth.uid(),'homepage','write'));
CREATE TRIGGER cms_media_touch BEFORE UPDATE ON public.cms_media FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.cms_experiments (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','running','paused','completed')),
  traffic_percent INTEGER NOT NULL DEFAULT 100 CHECK (traffic_percent BETWEEN 0 AND 100),
  audience JSONB NOT NULL DEFAULT '{}'::jsonb,
  success_metric TEXT,
  starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ,
  winner_variant_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.cms_experiment_variants (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  experiment_id UUID NOT NULL REFERENCES public.cms_experiments(id) ON DELETE CASCADE,
  key TEXT NOT NULL, label TEXT NOT NULL,
  weight INTEGER NOT NULL DEFAULT 50 CHECK (weight >= 0),
  block_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(experiment_id, key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cms_experiments, public.cms_experiment_variants TO authenticated;
GRANT ALL ON public.cms_experiments, public.cms_experiment_variants TO service_role;
GRANT SELECT ON public.cms_experiments, public.cms_experiment_variants TO anon;
ALTER TABLE public.cms_experiments        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cms_experiment_variants ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cms_experiments public read running" ON public.cms_experiments FOR SELECT TO anon, authenticated USING (status = 'running');
CREATE POLICY "cms_experiments staff all"           ON public.cms_experiments FOR ALL    TO authenticated USING (public.has_area_access(auth.uid(),'homepage','write')) WITH CHECK (public.has_area_access(auth.uid(),'homepage','write'));
CREATE POLICY "cms_variants public read"            ON public.cms_experiment_variants FOR SELECT TO anon, authenticated USING (EXISTS (SELECT 1 FROM public.cms_experiments e WHERE e.id = experiment_id AND e.status = 'running'));
CREATE POLICY "cms_variants staff all"              ON public.cms_experiment_variants FOR ALL    TO authenticated USING (public.has_area_access(auth.uid(),'homepage','write')) WITH CHECK (public.has_area_access(auth.uid(),'homepage','write'));
CREATE TRIGGER cms_experiments_touch BEFORE UPDATE ON public.cms_experiments FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.cms_events (
  id BIGSERIAL PRIMARY KEY,
  page_slug TEXT, block_id UUID, block_kind TEXT,
  event_type TEXT NOT NULL,
  product_id UUID, variant_id UUID,
  experiment_key TEXT, session_id TEXT, user_id UUID,
  device TEXT, meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cms_events_time_idx  ON public.cms_events(created_at DESC);
CREATE INDEX IF NOT EXISTS cms_events_block_idx ON public.cms_events(block_id, event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS cms_events_slug_idx  ON public.cms_events(page_slug, event_type, created_at DESC);
GRANT SELECT, INSERT ON public.cms_events TO authenticated;
GRANT INSERT ON public.cms_events TO anon;
GRANT USAGE ON SEQUENCE public.cms_events_id_seq TO anon, authenticated;
GRANT ALL ON public.cms_events TO service_role;
GRANT ALL ON SEQUENCE public.cms_events_id_seq TO service_role;
ALTER TABLE public.cms_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cms_events public insert" ON public.cms_events FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "cms_events staff read"    ON public.cms_events FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.purge_cms_events() RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _n INTEGER;
BEGIN
  WITH del AS (DELETE FROM public.cms_events WHERE created_at < now() - interval '30 days' RETURNING id)
  SELECT count(*) INTO _n FROM del; RETURN COALESCE(_n, 0);
END $$;

CREATE TABLE IF NOT EXISTS public.cms_experience_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
  container_max_width INTEGER NOT NULL DEFAULT 1280,
  section_spacing TEXT NOT NULL DEFAULT 'md',
  typography_scale TEXT NOT NULL DEFAULT 'md',
  animation_intensity TEXT NOT NULL DEFAULT 'soft',
  transition_speed_ms INTEGER NOT NULL DEFAULT 200,
  scroll_behaviour TEXT NOT NULL DEFAULT 'smooth',
  default_card_variant TEXT NOT NULL DEFAULT 'standard',
  default_image_aspect TEXT NOT NULL DEFAULT '4/5',
  skeleton_style TEXT NOT NULL DEFAULT 'shimmer',
  performance_mode TEXT NOT NULL DEFAULT 'balanced',
  reduced_motion_respect BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL
);
GRANT SELECT ON public.cms_experience_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON public.cms_experience_settings TO authenticated;
GRANT ALL ON public.cms_experience_settings TO service_role;
ALTER TABLE public.cms_experience_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cxp settings public read" ON public.cms_experience_settings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "cxp settings staff write" ON public.cms_experience_settings FOR ALL TO authenticated USING (public.has_area_access(auth.uid(),'homepage','write')) WITH CHECK (public.has_area_access(auth.uid(),'homepage','write'));
INSERT INTO public.cms_experience_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.cms_pages (slug, title, status)
VALUES ('home', 'Home', 'draft')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.feature_flags (key, label, description, enabled)
VALUES ('cms_home_v2_enabled', 'CXP Home v2', 'Render / from the CXP-driven home page instead of the legacy homepage.', false)
ON CONFLICT (key) DO NOTHING;
