
ALTER TABLE public.cms_pages
  ADD COLUMN IF NOT EXISTS og_title text,
  ADD COLUMN IF NOT EXISTS og_description text,
  ADD COLUMN IF NOT EXISTS og_type text DEFAULT 'website',
  ADD COLUMN IF NOT EXISTS twitter_card text DEFAULT 'summary_large_image',
  ADD COLUMN IF NOT EXISTS twitter_image_url text,
  ADD COLUMN IF NOT EXISTS robots_index boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS robots_follow boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS keywords text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS author text,
  ADD COLUMN IF NOT EXISTS jsonld_schemas jsonb NOT NULL DEFAULT '[]'::jsonb;
