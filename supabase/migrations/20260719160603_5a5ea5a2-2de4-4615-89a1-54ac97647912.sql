
-- Additive columns for future-ready manifest features (disabled unless set)
ALTER TABLE public.pwa_settings
  ADD COLUMN IF NOT EXISTS file_handlers jsonb,
  ADD COLUMN IF NOT EXISTS share_target jsonb,
  ADD COLUMN IF NOT EXISTS protocol_handlers jsonb;

-- Draft settings (mirror shape via jsonb for forward-compat with additive columns)
CREATE TABLE IF NOT EXISTS public.pwa_settings_draft (
  id text PRIMARY KEY DEFAULT 'singleton',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pwa_settings_draft TO authenticated;
GRANT SELECT ON public.pwa_settings_draft TO anon;
GRANT ALL ON public.pwa_settings_draft TO service_role;
ALTER TABLE public.pwa_settings_draft ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pwa_draft public read" ON public.pwa_settings_draft FOR SELECT USING (true);
CREATE POLICY "pwa_draft staff write" ON public.pwa_settings_draft FOR ALL
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));
CREATE TRIGGER pwa_draft_touch BEFORE UPDATE ON public.pwa_settings_draft
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Publish history snapshots
CREATE TABLE IF NOT EXISTS public.pwa_settings_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot jsonb NOT NULL,
  note text,
  published_by uuid,
  published_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pwa_history_published_at_idx
  ON public.pwa_settings_history (published_at DESC);
GRANT SELECT, INSERT, DELETE ON public.pwa_settings_history TO authenticated;
GRANT ALL ON public.pwa_settings_history TO service_role;
ALTER TABLE public.pwa_settings_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pwa_history staff read" ON public.pwa_settings_history FOR SELECT
  USING (public.is_staff(auth.uid()));
CREATE POLICY "pwa_history staff write" ON public.pwa_settings_history FOR ALL
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

-- Manifest shortcuts
CREATE TABLE IF NOT EXISTS public.pwa_shortcuts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  short_label text,
  url text NOT NULL,
  description text,
  icon_url text,
  sort_order integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pwa_shortcuts_sort_idx ON public.pwa_shortcuts (sort_order ASC);
GRANT SELECT ON public.pwa_shortcuts TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pwa_shortcuts TO authenticated;
GRANT ALL ON public.pwa_shortcuts TO service_role;
ALTER TABLE public.pwa_shortcuts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pwa_shortcuts public read" ON public.pwa_shortcuts FOR SELECT USING (true);
CREATE POLICY "pwa_shortcuts staff write" ON public.pwa_shortcuts FOR ALL
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));
CREATE TRIGGER pwa_shortcuts_touch BEFORE UPDATE ON public.pwa_shortcuts
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Manifest screenshots
CREATE TABLE IF NOT EXISTS public.pwa_screenshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  url text NOT NULL,
  form_factor text NOT NULL DEFAULT 'mobile',
  orientation text NOT NULL DEFAULT 'portrait',
  label text,
  width integer,
  height integer,
  sort_order integer NOT NULL DEFAULT 0,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pwa_screenshots_form_factor_chk CHECK (form_factor IN ('mobile','desktop','wide','narrow')),
  CONSTRAINT pwa_screenshots_orientation_chk CHECK (orientation IN ('portrait','landscape','any'))
);
CREATE INDEX IF NOT EXISTS pwa_screenshots_sort_idx ON public.pwa_screenshots (sort_order ASC);
GRANT SELECT ON public.pwa_screenshots TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pwa_screenshots TO authenticated;
GRANT ALL ON public.pwa_screenshots TO service_role;
ALTER TABLE public.pwa_screenshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pwa_screenshots public read" ON public.pwa_screenshots FOR SELECT USING (true);
CREATE POLICY "pwa_screenshots staff write" ON public.pwa_screenshots FOR ALL
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));
CREATE TRIGGER pwa_screenshots_touch BEFORE UPDATE ON public.pwa_screenshots
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Install analytics
CREATE TABLE IF NOT EXISTS public.pwa_install_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event text NOT NULL,
  ua text,
  user_id uuid,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pwa_install_event_chk CHECK (event IN ('shown','dismissed','accepted','installed','uninstalled'))
);
CREATE INDEX IF NOT EXISTS pwa_install_events_created_idx ON public.pwa_install_events (created_at DESC);
CREATE INDEX IF NOT EXISTS pwa_install_events_event_idx ON public.pwa_install_events (event, created_at DESC);
GRANT INSERT ON public.pwa_install_events TO anon, authenticated;
GRANT SELECT, DELETE ON public.pwa_install_events TO authenticated;
GRANT ALL ON public.pwa_install_events TO service_role;
ALTER TABLE public.pwa_install_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pwa_install anon insert" ON public.pwa_install_events FOR INSERT
  TO anon WITH CHECK (true);
CREATE POLICY "pwa_install auth insert" ON public.pwa_install_events FOR INSERT
  TO authenticated WITH CHECK (true);
CREATE POLICY "pwa_install staff read" ON public.pwa_install_events FOR SELECT
  USING (public.is_staff(auth.uid()));
CREATE POLICY "pwa_install staff delete" ON public.pwa_install_events FOR DELETE
  USING (public.has_area_access(auth.uid(), 'settings', 'write'));

-- Push analytics
CREATE TABLE IF NOT EXISTS public.pwa_push_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event text NOT NULL,
  user_id uuid,
  meta jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pwa_push_event_chk CHECK (event IN ('permission_granted','permission_denied','subscribed','unsubscribed','failed','sent','opened','dismissed'))
);
CREATE INDEX IF NOT EXISTS pwa_push_events_created_idx ON public.pwa_push_events (created_at DESC);
CREATE INDEX IF NOT EXISTS pwa_push_events_event_idx ON public.pwa_push_events (event, created_at DESC);
GRANT INSERT ON public.pwa_push_events TO anon, authenticated;
GRANT SELECT, DELETE ON public.pwa_push_events TO authenticated;
GRANT ALL ON public.pwa_push_events TO service_role;
ALTER TABLE public.pwa_push_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pwa_push anon insert" ON public.pwa_push_events FOR INSERT
  TO anon WITH CHECK (true);
CREATE POLICY "pwa_push auth insert" ON public.pwa_push_events FOR INSERT
  TO authenticated WITH CHECK (true);
CREATE POLICY "pwa_push staff read" ON public.pwa_push_events FOR SELECT
  USING (public.is_staff(auth.uid()));
CREATE POLICY "pwa_push staff delete" ON public.pwa_push_events FOR DELETE
  USING (public.has_area_access(auth.uid(), 'settings', 'write'));

-- Seed singleton draft mirroring current live settings
INSERT INTO public.pwa_settings_draft (id, data)
SELECT 'singleton', to_jsonb(s) FROM public.pwa_settings s WHERE s.id = 'singleton'
ON CONFLICT (id) DO NOTHING;
