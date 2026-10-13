
-- ============================================================
-- Phase 3E.2 — Product Recommendations + Overrides
-- ============================================================

-- 1) product_recommendations -----------------------------------
CREATE TABLE public.product_recommendations (
  source_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  target_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('co_purchase','co_view','similar','semantic','upsell','cross_sell')),
  score numeric(10,4) NOT NULL DEFAULT 0,
  sources jsonb NOT NULL DEFAULT '{}'::jsonb,
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_product_id, target_product_id, kind),
  CHECK (source_product_id <> target_product_id)
);
CREATE INDEX product_recommendations_source_kind_score_idx
  ON public.product_recommendations (source_product_id, kind, score DESC);
CREATE INDEX product_recommendations_target_idx
  ON public.product_recommendations (target_product_id);

GRANT SELECT ON public.product_recommendations TO anon, authenticated;
GRANT ALL   ON public.product_recommendations TO service_role;

ALTER TABLE public.product_recommendations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read product recommendations"
  ON public.product_recommendations FOR SELECT
  USING (true);

-- 2) recommendation_overrides ---------------------------------
CREATE TABLE public.recommendation_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  target_product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('co_purchase','co_view','similar','semantic','upsell','cross_sell','manual')),
  weight numeric(10,4) NOT NULL DEFAULT 1,
  active boolean NOT NULL DEFAULT true,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_product_id, target_product_id, kind),
  CHECK (source_product_id <> target_product_id)
);
CREATE INDEX recommendation_overrides_source_idx
  ON public.recommendation_overrides (source_product_id, kind) WHERE active;

GRANT SELECT ON public.recommendation_overrides TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.recommendation_overrides TO authenticated;
GRANT ALL ON public.recommendation_overrides TO service_role;

ALTER TABLE public.recommendation_overrides ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read active overrides"
  ON public.recommendation_overrides FOR SELECT
  USING (active = true OR public.is_staff(auth.uid()));

CREATE POLICY "Staff with merchandising write can insert overrides"
  ON public.recommendation_overrides FOR INSERT TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "Staff with merchandising write can update overrides"
  ON public.recommendation_overrides FOR UPDATE TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "Staff with merchandising write can delete overrides"
  ON public.recommendation_overrides FOR DELETE TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE TRIGGER recommendation_overrides_touch
  BEFORE UPDATE ON public.recommendation_overrides
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 3) refresh_product_recommendations() ------------------------
CREATE OR REPLACE FUNCTION public.refresh_product_recommendations()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _now timestamptz := now();
BEGIN
  -- Co-purchase: pairs of products appearing together in the same paid order
  DELETE FROM public.product_recommendations WHERE kind = 'co_purchase';

  INSERT INTO public.product_recommendations (source_product_id, target_product_id, kind, score, sources, refreshed_at)
  SELECT
    a.product_id AS source_product_id,
    b.product_id AS target_product_id,
    'co_purchase',
    COUNT(*)::numeric,
    jsonb_build_object('window','90d','pairs',COUNT(*)),
    _now
  FROM public.order_items a
  JOIN public.order_items b
    ON a.order_id = b.order_id
   AND a.product_id <> b.product_id
   AND a.product_id IS NOT NULL
   AND b.product_id IS NOT NULL
  JOIN public.orders o ON o.id = a.order_id
  WHERE o.created_at >= _now - interval '90 days'
    AND o.status IN ('paid','delivered','shipped','processing','completed')
  GROUP BY a.product_id, b.product_id;

  -- Co-view: pairs of products viewed in the same session within 30 days
  DELETE FROM public.product_recommendations WHERE kind = 'co_view';

  INSERT INTO public.product_recommendations (source_product_id, target_product_id, kind, score, sources, refreshed_at)
  SELECT
    a.product_id AS source_product_id,
    b.product_id AS target_product_id,
    'co_view',
    COUNT(DISTINCT a.session_id)::numeric,
    jsonb_build_object('window','30d','sessions',COUNT(DISTINCT a.session_id)),
    _now
  FROM public.collection_events a
  JOIN public.collection_events b
    ON a.session_id = b.session_id
   AND a.product_id <> b.product_id
   AND a.product_id IS NOT NULL
   AND b.product_id IS NOT NULL
   AND a.session_id IS NOT NULL
  WHERE a.event_type IN ('product_click','view','impression')
    AND b.event_type IN ('product_click','view','impression')
    AND a.created_at >= _now - interval '30 days'
    AND b.created_at >= _now - interval '30 days'
  GROUP BY a.product_id, b.product_id
  HAVING COUNT(DISTINCT a.session_id) >= 2;
END;
$$;

GRANT EXECUTE ON FUNCTION public.refresh_product_recommendations() TO service_role;
