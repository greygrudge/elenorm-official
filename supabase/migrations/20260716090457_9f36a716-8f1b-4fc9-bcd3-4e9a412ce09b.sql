
-- =====================================================================
-- COLLECTION SYSTEM v2 — SCHEMA FOUNDATION (Phase A)
-- Non-destructive. v1 tables remain untouched.
-- =====================================================================

-- ---------- Enums --------------------------------------------------------

DO $$ BEGIN
  CREATE TYPE public.collection_v2_status AS ENUM ('draft','published','archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.collection_v2_image_role AS ENUM ('cover','banner','thumbnail','og','gallery');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.collection_v2_rule_op AS ENUM ('AND','OR','NOT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.collection_v2_sort_strategy AS ENUM (
    'manual','newest','oldest','price_asc','price_desc',
    'best_selling','trending','most_viewed','alpha_asc','alpha_desc'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------- Shared updated_at trigger (reuse existing if present) --------

CREATE OR REPLACE FUNCTION public.touch_updated_at_v2()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at = now();
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL THEN
    NEW.updated_by = auth.uid();
  END IF;
  RETURN NEW;
END;
$$;

-- =====================================================================
-- 1. collections_v2 (core entity)
-- =====================================================================

CREATE TABLE public.collections_v2 (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  subtitle TEXT,
  description TEXT NOT NULL DEFAULT '',
  status public.collection_v2_status NOT NULL DEFAULT 'draft',
  active BOOLEAN NOT NULL DEFAULT true,
  featured BOOLEAN NOT NULL DEFAULT false,
  icon TEXT,
  theme TEXT,
  sort_strategy public.collection_v2_sort_strategy NOT NULL DEFAULT 'manual',
  segment_id UUID,
  display_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  published_at TIMESTAMPTZ,
  archived_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.collections_v2 TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.collections_v2 TO authenticated;
GRANT ALL ON public.collections_v2 TO service_role;

ALTER TABLE public.collections_v2 ENABLE ROW LEVEL SECURITY;

CREATE POLICY "collections_v2_public_read"
  ON public.collections_v2 FOR SELECT
  USING (
    status = 'published'
    AND active = true
    AND deleted_at IS NULL
  );

CREATE POLICY "collections_v2_staff_read_all"
  ON public.collections_v2 FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "collections_v2_staff_write"
  ON public.collections_v2 FOR INSERT
  TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "collections_v2_staff_update"
  ON public.collections_v2 FOR UPDATE
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "collections_v2_admin_delete"
  ON public.collections_v2 FOR DELETE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE INDEX idx_collections_v2_status ON public.collections_v2(status);
CREATE INDEX idx_collections_v2_slug ON public.collections_v2(slug);
CREATE INDEX idx_collections_v2_featured ON public.collections_v2(featured) WHERE featured = true;
CREATE INDEX idx_collections_v2_published_at ON public.collections_v2(published_at DESC NULLS LAST);
CREATE INDEX idx_collections_v2_deleted ON public.collections_v2(deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX idx_collections_v2_display_order ON public.collections_v2(display_order);

CREATE TRIGGER trg_collections_v2_touch
  BEFORE UPDATE ON public.collections_v2
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_v2();

CREATE OR REPLACE FUNCTION public.collections_v2_bump_version()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.version = OLD.version THEN
    NEW.version = OLD.version + 1;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_collections_v2_version
  BEFORE UPDATE ON public.collections_v2
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_bump_version();

-- =====================================================================
-- 2. collection_v2_products
-- =====================================================================

CREATE TABLE public.collection_v2_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES public.collections_v2(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  pinned BOOLEAN NOT NULL DEFAULT false,
  boost NUMERIC NOT NULL DEFAULT 0,
  hidden BOOLEAN NOT NULL DEFAULT false,
  featured BOOLEAN NOT NULL DEFAULT false,
  source TEXT NOT NULL DEFAULT 'manual', -- manual | rule
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (collection_id, product_id)
);

GRANT SELECT ON public.collection_v2_products TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_v2_products TO authenticated;
GRANT ALL ON public.collection_v2_products TO service_role;

ALTER TABLE public.collection_v2_products ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_products_public_read"
  ON public.collection_v2_products FOR SELECT
  USING (
    hidden = false
    AND EXISTS (
      SELECT 1 FROM public.collections_v2 c
      WHERE c.id = collection_id
        AND c.status = 'published'
        AND c.active = true
        AND c.deleted_at IS NULL
    )
  );

CREATE POLICY "cv2_products_staff_read"
  ON public.collection_v2_products FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_products_staff_write"
  ON public.collection_v2_products FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE INDEX idx_cv2_products_collection ON public.collection_v2_products(collection_id, sort_order);
CREATE INDEX idx_cv2_products_product ON public.collection_v2_products(product_id);
CREATE INDEX idx_cv2_products_pinned ON public.collection_v2_products(collection_id) WHERE pinned = true;

CREATE TRIGGER trg_cv2_products_touch
  BEFORE UPDATE ON public.collection_v2_products
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_v2();

-- =====================================================================
-- 3. collection_v2_rule_groups + conditions
-- =====================================================================

CREATE TABLE public.collection_v2_rule_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES public.collections_v2(id) ON DELETE CASCADE,
  parent_group_id UUID REFERENCES public.collection_v2_rule_groups(id) ON DELETE CASCADE,
  operator public.collection_v2_rule_op NOT NULL DEFAULT 'AND',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_v2_rule_groups TO authenticated;
GRANT ALL ON public.collection_v2_rule_groups TO service_role;

ALTER TABLE public.collection_v2_rule_groups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_rule_groups_staff_read"
  ON public.collection_v2_rule_groups FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_rule_groups_staff_write"
  ON public.collection_v2_rule_groups FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE INDEX idx_cv2_rule_groups_collection ON public.collection_v2_rule_groups(collection_id);
CREATE INDEX idx_cv2_rule_groups_parent ON public.collection_v2_rule_groups(parent_group_id);

CREATE TRIGGER trg_cv2_rule_groups_touch
  BEFORE UPDATE ON public.collection_v2_rule_groups
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_v2();

CREATE TABLE public.collection_v2_rule_conditions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.collection_v2_rule_groups(id) ON DELETE CASCADE,
  attribute TEXT NOT NULL,       -- e.g. 'price_bdt','category','tag','brand','inventory','views_7d'
  operator TEXT NOT NULL,        -- eq,neq,gt,gte,lt,lte,in,nin,contains,ncontains,between,exists,nexists
  value JSONB,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_v2_rule_conditions TO authenticated;
GRANT ALL ON public.collection_v2_rule_conditions TO service_role;

ALTER TABLE public.collection_v2_rule_conditions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_rule_conditions_staff_read"
  ON public.collection_v2_rule_conditions FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_rule_conditions_staff_write"
  ON public.collection_v2_rule_conditions FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE INDEX idx_cv2_rule_conditions_group ON public.collection_v2_rule_conditions(group_id);

CREATE TRIGGER trg_cv2_rule_conditions_touch
  BEFORE UPDATE ON public.collection_v2_rule_conditions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_v2();

-- =====================================================================
-- 4. collection_v2_images
-- =====================================================================

CREATE TABLE public.collection_v2_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES public.collections_v2(id) ON DELETE CASCADE,
  role public.collection_v2_image_role NOT NULL DEFAULT 'gallery',
  url TEXT NOT NULL,
  alt TEXT,
  width INTEGER,
  height INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  storage_key TEXT,                       -- R2 object key for lifecycle management
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.collection_v2_images TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_v2_images TO authenticated;
GRANT ALL ON public.collection_v2_images TO service_role;

ALTER TABLE public.collection_v2_images ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_images_public_read"
  ON public.collection_v2_images FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.collections_v2 c
      WHERE c.id = collection_id
        AND c.status = 'published'
        AND c.active = true
        AND c.deleted_at IS NULL
    )
  );

CREATE POLICY "cv2_images_staff_read"
  ON public.collection_v2_images FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_images_staff_write"
  ON public.collection_v2_images FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE INDEX idx_cv2_images_collection ON public.collection_v2_images(collection_id, sort_order);
CREATE INDEX idx_cv2_images_role ON public.collection_v2_images(collection_id, role);

CREATE TRIGGER trg_cv2_images_touch
  BEFORE UPDATE ON public.collection_v2_images
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_v2();

-- =====================================================================
-- 5. collection_v2_translations
-- =====================================================================

CREATE TABLE public.collection_v2_translations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES public.collections_v2(id) ON DELETE CASCADE,
  language_code TEXT NOT NULL,
  name TEXT,
  subtitle TEXT,
  description TEXT,
  seo_title TEXT,
  seo_description TEXT,
  published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (collection_id, language_code)
);

GRANT SELECT ON public.collection_v2_translations TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_v2_translations TO authenticated;
GRANT ALL ON public.collection_v2_translations TO service_role;

ALTER TABLE public.collection_v2_translations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_translations_public_read"
  ON public.collection_v2_translations FOR SELECT
  USING (
    published = true
    AND EXISTS (
      SELECT 1 FROM public.collections_v2 c
      WHERE c.id = collection_id
        AND c.status = 'published'
        AND c.active = true
        AND c.deleted_at IS NULL
    )
  );

CREATE POLICY "cv2_translations_staff_read"
  ON public.collection_v2_translations FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_translations_staff_write"
  ON public.collection_v2_translations FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE INDEX idx_cv2_translations_collection ON public.collection_v2_translations(collection_id);
CREATE INDEX idx_cv2_translations_lang ON public.collection_v2_translations(language_code);

CREATE TRIGGER trg_cv2_translations_touch
  BEFORE UPDATE ON public.collection_v2_translations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_v2();

-- =====================================================================
-- 6. collection_v2_seo
-- =====================================================================

CREATE TABLE public.collection_v2_seo (
  collection_id UUID PRIMARY KEY REFERENCES public.collections_v2(id) ON DELETE CASCADE,
  canonical_url TEXT,
  meta_title TEXT,
  meta_description TEXT,
  og_title TEXT,
  og_description TEXT,
  og_image_url TEXT,
  twitter_card TEXT DEFAULT 'summary_large_image',
  robots TEXT DEFAULT 'index,follow',
  jsonld_overrides JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.collection_v2_seo TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_v2_seo TO authenticated;
GRANT ALL ON public.collection_v2_seo TO service_role;

ALTER TABLE public.collection_v2_seo ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_seo_public_read"
  ON public.collection_v2_seo FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.collections_v2 c
      WHERE c.id = collection_id
        AND c.status = 'published'
        AND c.active = true
        AND c.deleted_at IS NULL
    )
  );

CREATE POLICY "cv2_seo_staff_read"
  ON public.collection_v2_seo FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_seo_staff_write"
  ON public.collection_v2_seo FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE TRIGGER trg_cv2_seo_touch
  BEFORE UPDATE ON public.collection_v2_seo
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_v2();

-- =====================================================================
-- 7. collection_v2_redirects (slug history)
-- =====================================================================

CREATE TABLE public.collection_v2_redirects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES public.collections_v2(id) ON DELETE CASCADE,
  old_slug TEXT NOT NULL UNIQUE,
  http_status INTEGER NOT NULL DEFAULT 301,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.collection_v2_redirects TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_v2_redirects TO authenticated;
GRANT ALL ON public.collection_v2_redirects TO service_role;

ALTER TABLE public.collection_v2_redirects ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_redirects_public_read"
  ON public.collection_v2_redirects FOR SELECT
  USING (true);

CREATE POLICY "cv2_redirects_staff_write"
  ON public.collection_v2_redirects FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE INDEX idx_cv2_redirects_collection ON public.collection_v2_redirects(collection_id);

-- Auto-capture slug changes into redirects
CREATE OR REPLACE FUNCTION public.collections_v2_capture_slug_redirect()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.slug IS DISTINCT FROM NEW.slug AND OLD.slug IS NOT NULL THEN
    INSERT INTO public.collection_v2_redirects (collection_id, old_slug)
    VALUES (NEW.id, OLD.slug)
    ON CONFLICT (old_slug) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_collections_v2_slug_redirect
  AFTER UPDATE ON public.collections_v2
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_capture_slug_redirect();

-- =====================================================================
-- 8. collection_v2_schedule
-- =====================================================================

CREATE TABLE public.collection_v2_schedule (
  collection_id UUID PRIMARY KEY REFERENCES public.collections_v2(id) ON DELETE CASCADE,
  publish_at TIMESTAMPTZ,
  unpublish_at TIMESTAMPTZ,
  timezone TEXT NOT NULL DEFAULT 'Asia/Dhaka',
  recurrence_rule TEXT,          -- RFC 5545 RRULE, optional
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_v2_schedule TO authenticated;
GRANT ALL ON public.collection_v2_schedule TO service_role;

ALTER TABLE public.collection_v2_schedule ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_schedule_staff_read"
  ON public.collection_v2_schedule FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_schedule_staff_write"
  ON public.collection_v2_schedule FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE INDEX idx_cv2_schedule_publish_at ON public.collection_v2_schedule(publish_at);
CREATE INDEX idx_cv2_schedule_unpublish_at ON public.collection_v2_schedule(unpublish_at);

CREATE TRIGGER trg_cv2_schedule_touch
  BEFORE UPDATE ON public.collection_v2_schedule
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at_v2();

-- =====================================================================
-- 9. collection_v2_segments (personalization targeting)
-- =====================================================================

CREATE TABLE public.collection_v2_segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES public.collections_v2(id) ON DELETE CASCADE,
  segment_id UUID NOT NULL REFERENCES public.personalization_segments(id) ON DELETE CASCADE,
  weight NUMERIC NOT NULL DEFAULT 1.0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (collection_id, segment_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_v2_segments TO authenticated;
GRANT ALL ON public.collection_v2_segments TO service_role;

ALTER TABLE public.collection_v2_segments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_segments_staff_read"
  ON public.collection_v2_segments FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_segments_staff_write"
  ON public.collection_v2_segments FOR ALL
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE INDEX idx_cv2_segments_collection ON public.collection_v2_segments(collection_id);
CREATE INDEX idx_cv2_segments_segment ON public.collection_v2_segments(segment_id);

-- =====================================================================
-- 10. collection_v2_audit
-- =====================================================================

CREATE TABLE public.collection_v2_audit (
  id BIGSERIAL PRIMARY KEY,
  collection_id UUID,
  table_name TEXT NOT NULL,
  action TEXT NOT NULL,           -- INSERT | UPDATE | DELETE
  actor_id UUID,
  before JSONB,
  after JSONB,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.collection_v2_audit TO authenticated;
GRANT ALL ON public.collection_v2_audit TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.collection_v2_audit_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.collection_v2_audit_id_seq TO service_role;

ALTER TABLE public.collection_v2_audit ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_audit_staff_read"
  ON public.collection_v2_audit FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_audit_insert_any_staff"
  ON public.collection_v2_audit FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff(auth.uid()));

CREATE INDEX idx_cv2_audit_collection ON public.collection_v2_audit(collection_id);
CREATE INDEX idx_cv2_audit_changed_at ON public.collection_v2_audit(changed_at DESC);

-- Generic audit trigger for v2 tables
CREATE OR REPLACE FUNCTION public.collections_v2_audit_trigger()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _cid UUID;
  _before JSONB;
  _after JSONB;
BEGIN
  IF TG_OP = 'DELETE' THEN
    _before := to_jsonb(OLD);
    _after := NULL;
    _cid := CASE WHEN TG_TABLE_NAME = 'collections_v2' THEN OLD.id
                 ELSE (to_jsonb(OLD) ->> 'collection_id')::uuid END;
  ELSIF TG_OP = 'UPDATE' THEN
    _before := to_jsonb(OLD);
    _after := to_jsonb(NEW);
    _cid := CASE WHEN TG_TABLE_NAME = 'collections_v2' THEN NEW.id
                 ELSE (to_jsonb(NEW) ->> 'collection_id')::uuid END;
  ELSE
    _before := NULL;
    _after := to_jsonb(NEW);
    _cid := CASE WHEN TG_TABLE_NAME = 'collections_v2' THEN NEW.id
                 ELSE (to_jsonb(NEW) ->> 'collection_id')::uuid END;
  END IF;

  INSERT INTO public.collection_v2_audit
    (collection_id, table_name, action, actor_id, before, after)
  VALUES
    (_cid, TG_TABLE_NAME, TG_OP, auth.uid(), _before, _after);

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_audit_collections_v2
  AFTER INSERT OR UPDATE OR DELETE ON public.collections_v2
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_audit_trigger();

CREATE TRIGGER trg_audit_cv2_products
  AFTER INSERT OR UPDATE OR DELETE ON public.collection_v2_products
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_audit_trigger();

CREATE TRIGGER trg_audit_cv2_rule_groups
  AFTER INSERT OR UPDATE OR DELETE ON public.collection_v2_rule_groups
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_audit_trigger();

CREATE TRIGGER trg_audit_cv2_rule_conditions
  AFTER INSERT OR UPDATE OR DELETE ON public.collection_v2_rule_conditions
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_audit_trigger();

CREATE TRIGGER trg_audit_cv2_images
  AFTER INSERT OR UPDATE OR DELETE ON public.collection_v2_images
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_audit_trigger();

CREATE TRIGGER trg_audit_cv2_seo
  AFTER INSERT OR UPDATE OR DELETE ON public.collection_v2_seo
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_audit_trigger();

CREATE TRIGGER trg_audit_cv2_schedule
  AFTER INSERT OR UPDATE OR DELETE ON public.collection_v2_schedule
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_audit_trigger();

CREATE TRIGGER trg_audit_cv2_translations
  AFTER INSERT OR UPDATE OR DELETE ON public.collection_v2_translations
  FOR EACH ROW EXECUTE FUNCTION public.collections_v2_audit_trigger();

-- =====================================================================
-- 11. collection_v2_versions (snapshot for undo/redo)
-- =====================================================================

CREATE TABLE public.collection_v2_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES public.collections_v2(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  snapshot JSONB NOT NULL,          -- full serialized state
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (collection_id, version)
);

GRANT SELECT, INSERT ON public.collection_v2_versions TO authenticated;
GRANT ALL ON public.collection_v2_versions TO service_role;

ALTER TABLE public.collection_v2_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cv2_versions_staff_read"
  ON public.collection_v2_versions FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE POLICY "cv2_versions_staff_write"
  ON public.collection_v2_versions FOR INSERT
  TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE INDEX idx_cv2_versions_collection ON public.collection_v2_versions(collection_id, version DESC);
