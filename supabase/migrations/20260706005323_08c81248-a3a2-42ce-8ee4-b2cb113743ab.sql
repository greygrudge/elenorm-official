
CREATE TABLE public.trust_badges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon_name TEXT NOT NULL DEFAULT 'ShieldCheck',
  link_url TEXT,
  locations TEXT[] NOT NULL DEFAULT ARRAY['homepage']::TEXT[],
  display_order INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.trust_badges TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trust_badges TO authenticated;
GRANT ALL ON public.trust_badges TO service_role;

ALTER TABLE public.trust_badges ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view enabled trust badges (anon)"
  ON public.trust_badges FOR SELECT TO anon
  USING (enabled = true);

CREATE POLICY "Authenticated can view all trust badges"
  ON public.trust_badges FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "Staff with settings write can insert trust badges"
  ON public.trust_badges FOR INSERT TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE POLICY "Staff with settings write can update trust badges"
  ON public.trust_badges FOR UPDATE TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE POLICY "Staff with settings write can delete trust badges"
  ON public.trust_badges FOR DELETE TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE TRIGGER trust_badges_updated_at
  BEFORE UPDATE ON public.trust_badges
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE INDEX trust_badges_display_order_idx ON public.trust_badges (display_order);
CREATE INDEX trust_badges_enabled_idx ON public.trust_badges (enabled);
