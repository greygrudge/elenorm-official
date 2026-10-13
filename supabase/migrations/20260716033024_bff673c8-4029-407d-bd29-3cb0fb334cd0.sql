
-- =============================================================
-- Phase 3C.1 — Localization foundation
-- =============================================================

-- ---------- Languages table ----------
CREATE TABLE public.languages (
  code            text PRIMARY KEY,           -- e.g. 'en', 'bn'
  native_name     text NOT NULL,              -- e.g. 'বাংলা'
  english_name    text NOT NULL,              -- e.g. 'Bangla'
  locale          text NOT NULL,              -- e.g. 'en-US', 'bn-BD'
  currency_code   text NOT NULL DEFAULT 'BDT',
  direction       text NOT NULL DEFAULT 'ltr' CHECK (direction IN ('ltr','rtl')),
  flag_emoji      text,
  sort_order      integer NOT NULL DEFAULT 0,
  enabled         boolean NOT NULL DEFAULT true,
  published       boolean NOT NULL DEFAULT true,
  is_default      boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Ensure exactly one default
CREATE UNIQUE INDEX languages_only_one_default
  ON public.languages ((is_default)) WHERE is_default = true;

GRANT SELECT ON public.languages TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.languages TO authenticated;
GRANT ALL ON public.languages TO service_role;

ALTER TABLE public.languages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read published enabled languages"
  ON public.languages FOR SELECT
  USING (enabled = true AND published = true);

CREATE POLICY "Staff read all languages"
  ON public.languages FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "Staff manage languages"
  ON public.languages FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE TRIGGER touch_languages BEFORE UPDATE ON public.languages
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Seed English (default) + Bangla
INSERT INTO public.languages (code, native_name, english_name, locale, currency_code, direction, flag_emoji, sort_order, enabled, published, is_default)
VALUES
  ('en', 'English', 'English', 'en-US', 'BDT', 'ltr', '🇬🇧', 0, true, true, true),
  ('bn', 'বাংলা',   'Bangla',  'bn-BD', 'BDT', 'ltr', '🇧🇩', 1, true, true, false);

-- ---------- collection_translations ----------
CREATE TABLE public.collection_translations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id      uuid NOT NULL REFERENCES public.collections(id) ON DELETE CASCADE,
  locale             text NOT NULL REFERENCES public.languages(code) ON UPDATE CASCADE,
  name               text,
  subtitle           text,
  slug               text,
  description        text,
  short_description  text,
  seo_title          text,
  seo_description    text,
  og_title           text,
  og_description     text,
  og_image_url       text,
  search_keywords    text[] NOT NULL DEFAULT '{}',
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (collection_id, locale)
);
CREATE INDEX idx_collection_translations_locale ON public.collection_translations (locale);
CREATE INDEX idx_collection_translations_slug   ON public.collection_translations (locale, slug);

GRANT SELECT ON public.collection_translations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_translations TO authenticated;
GRANT ALL ON public.collection_translations TO service_role;
ALTER TABLE public.collection_translations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read translations of published collections"
  ON public.collection_translations FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.collections c
    WHERE c.id = collection_translations.collection_id
      AND c.active = true AND c.status = 'published'
  ) OR public.is_staff(auth.uid()));

CREATE POLICY "Staff write collection translations"
  ON public.collection_translations FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'collections', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'collections', 'write'));

CREATE TRIGGER touch_collection_translations BEFORE UPDATE ON public.collection_translations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------- homepage_block_translations ----------
CREATE TABLE public.homepage_block_translations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  block_id           uuid NOT NULL REFERENCES public.homepage_blocks(id) ON DELETE CASCADE,
  locale             text NOT NULL REFERENCES public.languages(code) ON UPDATE CASCADE,
  config             jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (block_id, locale)
);
CREATE INDEX idx_homepage_block_translations_locale ON public.homepage_block_translations (locale);

GRANT SELECT ON public.homepage_block_translations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.homepage_block_translations TO authenticated;
GRANT ALL ON public.homepage_block_translations TO service_role;
ALTER TABLE public.homepage_block_translations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read homepage block translations"
  ON public.homepage_block_translations FOR SELECT
  USING (EXISTS (
    SELECT 1 FROM public.homepage_blocks b
    WHERE b.id = homepage_block_translations.block_id AND b.enabled = true
  ) OR public.is_staff(auth.uid()));

CREATE POLICY "Staff write homepage block translations"
  ON public.homepage_block_translations FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'homepage', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'homepage', 'write'));

CREATE TRIGGER touch_homepage_block_translations BEFORE UPDATE ON public.homepage_block_translations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------- email_template_translations ----------
-- Keyed by template_key (text) since there is no FK-able base table (email_template_overrides.key is PK).
CREATE TABLE public.email_template_translations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_key       text NOT NULL,
  locale             text NOT NULL REFERENCES public.languages(code) ON UPDATE CASCADE,
  subject            text NOT NULL,
  body_md            text NOT NULL,
  enabled            boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (template_key, locale)
);
CREATE INDEX idx_email_template_translations_locale ON public.email_template_translations (locale);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.email_template_translations TO authenticated;
GRANT ALL ON public.email_template_translations TO service_role;
ALTER TABLE public.email_template_translations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff read email template translations"
  ON public.email_template_translations FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "Staff write email template translations"
  ON public.email_template_translations FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE TRIGGER touch_email_template_translations BEFORE UPDATE ON public.email_template_translations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------- category_translations ----------
-- Keyed by category slug text (categories live as a text column on products).
CREATE TABLE public.category_translations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_slug      text NOT NULL,
  locale             text NOT NULL REFERENCES public.languages(code) ON UPDATE CASCADE,
  name               text NOT NULL,
  description        text,
  seo_title          text,
  seo_description    text,
  og_image_url       text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (category_slug, locale)
);
CREATE INDEX idx_category_translations_locale ON public.category_translations (locale);

GRANT SELECT ON public.category_translations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.category_translations TO authenticated;
GRANT ALL ON public.category_translations TO service_role;
ALTER TABLE public.category_translations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read category translations"
  ON public.category_translations FOR SELECT
  USING (true);

CREATE POLICY "Staff write category translations"
  ON public.category_translations FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'products', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'products', 'write'));

CREATE TRIGGER touch_category_translations BEFORE UPDATE ON public.category_translations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------- nav_translations ----------
CREATE TABLE public.nav_translations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nav_key            text NOT NULL,
  locale             text NOT NULL REFERENCES public.languages(code) ON UPDATE CASCADE,
  label              text NOT NULL,
  href_override      text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (nav_key, locale)
);
CREATE INDEX idx_nav_translations_locale ON public.nav_translations (locale);

GRANT SELECT ON public.nav_translations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nav_translations TO authenticated;
GRANT ALL ON public.nav_translations TO service_role;
ALTER TABLE public.nav_translations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public read nav translations"
  ON public.nav_translations FOR SELECT
  USING (true);

CREATE POLICY "Staff write nav translations"
  ON public.nav_translations FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE TRIGGER touch_nav_translations BEFORE UPDATE ON public.nav_translations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------- product_translations backfill for FK integrity ----------
-- product_translations already exists but predates the languages table.
-- Add the FK now so language deletes/renames stay consistent.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'product_translations_locale_fkey'
  ) THEN
    -- Ensure every existing locale value has a matching language row
    INSERT INTO public.languages (code, native_name, english_name, locale, currency_code)
    SELECT DISTINCT pt.locale, pt.locale, pt.locale, pt.locale, 'BDT'
      FROM public.product_translations pt
     WHERE pt.locale NOT IN (SELECT code FROM public.languages)
    ON CONFLICT DO NOTHING;

    ALTER TABLE public.product_translations
      ADD CONSTRAINT product_translations_locale_fkey
      FOREIGN KEY (locale) REFERENCES public.languages(code) ON UPDATE CASCADE;
  END IF;
END $$;
