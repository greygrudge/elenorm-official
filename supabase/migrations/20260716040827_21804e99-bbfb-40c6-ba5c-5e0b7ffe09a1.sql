-- ============================================================
-- CMS foundation: pages, blocks, versions
-- ============================================================

-- ---- 1. cms_pages ----
CREATE TABLE public.cms_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  seo_title text,
  seo_description text,
  og_image_url text,
  canonical_url text,
  custom_head text,
  publish_at timestamptz,
  unpublish_at timestamptz,
  published_at timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cms_pages_status_idx ON public.cms_pages(status);

GRANT SELECT ON public.cms_pages TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cms_pages TO authenticated;
GRANT ALL ON public.cms_pages TO service_role;

ALTER TABLE public.cms_pages ENABLE ROW LEVEL SECURITY;

-- Public read: only in-window published pages
CREATE POLICY "cms_pages public read published"
  ON public.cms_pages FOR SELECT
  TO anon, authenticated
  USING (
    status = 'published'
    AND (publish_at IS NULL OR publish_at <= now())
    AND (unpublish_at IS NULL OR unpublish_at > now())
  );

-- Staff read: everything
CREATE POLICY "cms_pages staff read all"
  ON public.cms_pages FOR SELECT
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'homepage', 'read'));

-- Staff write: full CRUD
CREATE POLICY "cms_pages staff insert"
  ON public.cms_pages FOR INSERT
  TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'homepage', 'write'));

CREATE POLICY "cms_pages staff update"
  ON public.cms_pages FOR UPDATE
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'homepage', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'homepage', 'write'));

CREATE POLICY "cms_pages staff delete"
  ON public.cms_pages FOR DELETE
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'homepage', 'write'));

-- ---- 2. cms_page_blocks ----
CREATE TABLE public.cms_page_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES public.cms_pages(id) ON DELETE CASCADE,
  kind text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order integer NOT NULL DEFAULT 0,
  hidden boolean NOT NULL DEFAULT false,
  visibility_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  responsive jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cms_page_blocks_page_id_idx ON public.cms_page_blocks(page_id, sort_order);

GRANT SELECT ON public.cms_page_blocks TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cms_page_blocks TO authenticated;
GRANT ALL ON public.cms_page_blocks TO service_role;

ALTER TABLE public.cms_page_blocks ENABLE ROW LEVEL SECURITY;

-- Public read: blocks belonging to publicly-visible pages, not hidden
CREATE POLICY "cms_page_blocks public read"
  ON public.cms_page_blocks FOR SELECT
  TO anon, authenticated
  USING (
    hidden = false
    AND EXISTS (
      SELECT 1 FROM public.cms_pages p
      WHERE p.id = cms_page_blocks.page_id
        AND p.status = 'published'
        AND (p.publish_at IS NULL OR p.publish_at <= now())
        AND (p.unpublish_at IS NULL OR p.unpublish_at > now())
    )
  );

-- Staff read: all blocks
CREATE POLICY "cms_page_blocks staff read all"
  ON public.cms_page_blocks FOR SELECT
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'homepage', 'read'));

CREATE POLICY "cms_page_blocks staff insert"
  ON public.cms_page_blocks FOR INSERT
  TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'homepage', 'write'));

CREATE POLICY "cms_page_blocks staff update"
  ON public.cms_page_blocks FOR UPDATE
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'homepage', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'homepage', 'write'));

CREATE POLICY "cms_page_blocks staff delete"
  ON public.cms_page_blocks FOR DELETE
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'homepage', 'write'));

-- ---- 3. cms_page_versions ----
CREATE TABLE public.cms_page_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  page_id uuid NOT NULL REFERENCES public.cms_pages(id) ON DELETE CASCADE,
  snapshot jsonb NOT NULL,
  note text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cms_page_versions_page_id_idx ON public.cms_page_versions(page_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.cms_page_versions TO authenticated;
GRANT ALL ON public.cms_page_versions TO service_role;

ALTER TABLE public.cms_page_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "cms_page_versions staff read"
  ON public.cms_page_versions FOR SELECT
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'homepage', 'read'));

CREATE POLICY "cms_page_versions staff insert"
  ON public.cms_page_versions FOR INSERT
  TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'homepage', 'write'));

CREATE POLICY "cms_page_versions staff delete"
  ON public.cms_page_versions FOR DELETE
  TO authenticated
  USING (public.has_area_access(auth.uid(), 'homepage', 'write'));

-- ---- updated_at triggers ----
CREATE TRIGGER cms_pages_touch_updated_at
  BEFORE UPDATE ON public.cms_pages
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER cms_page_blocks_touch_updated_at
  BEFORE UPDATE ON public.cms_page_blocks
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();