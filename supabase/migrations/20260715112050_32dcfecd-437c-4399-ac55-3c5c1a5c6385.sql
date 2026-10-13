
-- === Extend collections ===
ALTER TABLE public.collections
  ADD COLUMN IF NOT EXISTS subtitle text,
  ADD COLUMN IF NOT EXISTS banner_image_url text,
  ADD COLUMN IF NOT EXISTS thumbnail_image_url text,
  ADD COLUMN IF NOT EXISTS seo_title text,
  ADD COLUMN IF NOT EXISTS seo_description text,
  ADD COLUMN IF NOT EXISTS og_image_url text,
  ADD COLUMN IF NOT EXISTS featured boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS publish_at timestamptz,
  ADD COLUMN IF NOT EXISTS unpublish_at timestamptz,
  ADD COLUMN IF NOT EXISTS auto_update boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS icon text,
  ADD COLUMN IF NOT EXISTS theme text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Constraint on status values
DO $$ BEGIN
  ALTER TABLE public.collections
    ADD CONSTRAINT collections_status_chk CHECK (status IN ('draft','published','archived'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS collections_active_order_idx ON public.collections(active, display_order);
CREATE INDEX IF NOT EXISTS collections_featured_order_idx ON public.collections(featured, display_order) WHERE featured = true;
CREATE INDEX IF NOT EXISTS collections_status_idx ON public.collections(status);
CREATE INDEX IF NOT EXISTS collections_publish_at_idx ON public.collections(publish_at) WHERE publish_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS collections_unpublish_at_idx ON public.collections(unpublish_at) WHERE unpublish_at IS NOT NULL;

-- updated_at trigger (uses existing helper touch_updated_at)
DROP TRIGGER IF EXISTS trg_collections_touch ON public.collections;
CREATE TRIGGER trg_collections_touch BEFORE UPDATE ON public.collections
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Refresh public read policy: only truly-visible rows
DROP POLICY IF EXISTS "Public read active collections" ON public.collections;
CREATE POLICY "Public read active collections" ON public.collections
FOR SELECT USING (
  (
    active = true
    AND status = 'published'
    AND (publish_at IS NULL OR publish_at <= now())
    AND (unpublish_at IS NULL OR unpublish_at > now())
  )
  OR has_area_access(auth.uid(), 'products', 'read')
);

-- === collection_rules ===
CREATE TABLE IF NOT EXISTS public.collection_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id uuid NOT NULL REFERENCES public.collections(id) ON DELETE CASCADE,
  field text NOT NULL,          -- category | tag | price | stock | brand | color | size | name | active | featured
  operator text NOT NULL,       -- eq | neq | contains | not_contains | gt | gte | lt | lte | in | not_in
  value_text text,
  value_number numeric,
  group_index integer NOT NULL DEFAULT 0,
  logic text NOT NULL DEFAULT 'AND', -- AND | OR (within group)
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT collection_rules_logic_chk CHECK (logic IN ('AND','OR'))
);

CREATE INDEX IF NOT EXISTS collection_rules_col_idx ON public.collection_rules(collection_id, group_index, position);

GRANT SELECT ON public.collection_rules TO authenticated;
GRANT ALL ON public.collection_rules TO service_role;

ALTER TABLE public.collection_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff read collection rules" ON public.collection_rules
FOR SELECT USING (has_area_access(auth.uid(), 'products', 'read'));

CREATE POLICY "Staff manage collection rules" ON public.collection_rules
FOR ALL USING (has_area_access(auth.uid(), 'products', 'write'))
WITH CHECK (has_area_access(auth.uid(), 'products', 'write'));

-- === Scheduler: publish/unpublish + auto-collection recompute ===
CREATE OR REPLACE FUNCTION public.tick_collection_schedule()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Auto-publish drafts whose publish_at has passed
  UPDATE public.collections
     SET status = 'published'
   WHERE status = 'draft'
     AND publish_at IS NOT NULL
     AND publish_at <= now();

  -- Auto-unpublish published collections whose unpublish_at has passed
  UPDATE public.collections
     SET status = 'archived'
   WHERE status = 'published'
     AND unpublish_at IS NOT NULL
     AND unpublish_at <= now();
END;
$$;

GRANT EXECUTE ON FUNCTION public.tick_collection_schedule() TO authenticated, anon, service_role;
