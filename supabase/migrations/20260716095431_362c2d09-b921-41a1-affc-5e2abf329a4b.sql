
-- Phase G: link v2 collections to their v1 source + register the cutover feature flag.
ALTER TABLE public.collections_v2 ADD COLUMN IF NOT EXISTS v1_collection_id uuid;
CREATE INDEX IF NOT EXISTS idx_collections_v2_v1_id ON public.collections_v2 (v1_collection_id) WHERE v1_collection_id IS NOT NULL;

INSERT INTO public.feature_flags (key, label, description, category, enabled, config)
VALUES (
  'collections_v2_enabled',
  'Collections v2 storefront',
  'When enabled, /collections public routes render the v2 subsystem. Flip after running the v1→v2 migration.',
  'collections',
  false,
  '{}'::jsonb
)
ON CONFLICT (key) DO NOTHING;
