
-- Multi-provider image hosting: schema
ALTER TABLE public.product_images
  ADD COLUMN IF NOT EXISTS provider_id text,
  ADD COLUMN IF NOT EXISTS provider_meta jsonb;

ALTER TABLE public.migration_jobs
  ADD COLUMN IF NOT EXISTS source_host text,
  ADD COLUMN IF NOT EXISTS target_host text;

CREATE TABLE IF NOT EXISTS public.image_host_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id = true),
  primary_host text NOT NULL DEFAULT 'cloudinary',
  fallback_host text,
  auto_route_rule text NOT NULL DEFAULT 'always_primary',
  by_size_threshold_bytes integer NOT NULL DEFAULT 5242880,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

GRANT SELECT, INSERT, UPDATE ON public.image_host_settings TO authenticated;
GRANT ALL ON public.image_host_settings TO service_role;
ALTER TABLE public.image_host_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff can read image host settings" ON public.image_host_settings;
CREATE POLICY "Staff can read image host settings"
  ON public.image_host_settings FOR SELECT
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'image_hosts', 'read'));

DROP POLICY IF EXISTS "Admins can write image host settings" ON public.image_host_settings;
CREATE POLICY "Admins can write image host settings"
  ON public.image_host_settings FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP TRIGGER IF EXISTS image_host_settings_touch ON public.image_host_settings;
CREATE TRIGGER image_host_settings_touch
  BEFORE UPDATE ON public.image_host_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.image_host_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
