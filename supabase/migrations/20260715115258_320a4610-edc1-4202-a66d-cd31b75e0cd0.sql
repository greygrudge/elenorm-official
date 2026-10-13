-- ============================================================
-- Phase 3A: Collection Analytics Events Foundation
-- ============================================================

-- 1) collection_events -----------------------------------------
CREATE TABLE IF NOT EXISTS public.collection_events (
  id BIGSERIAL PRIMARY KEY,
  collection_id UUID REFERENCES public.collections(id) ON DELETE SET NULL,
  collection_slug TEXT,
  collection_name TEXT,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'impression','click','view','filter','sort','paginate',
    'product_click','add_to_cart','wishlist_add','purchase',
    'search_impression','search_click'
  )),
  surface TEXT,
  session_id TEXT,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  revenue_bdt INTEGER,
  device TEXT,
  country TEXT,
  referrer TEXT,
  meta JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.collection_events TO authenticated;
GRANT ALL ON public.collection_events TO service_role;

ALTER TABLE public.collection_events ENABLE ROW LEVEL SECURITY;

-- Staff can read analytics
CREATE POLICY "collection_events staff read"
  ON public.collection_events
  FOR SELECT
  TO authenticated
  USING (public.is_staff(auth.uid()));

-- All writes go through service_role (server functions). No direct INSERT from client.

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_collection_events_collection_created
  ON public.collection_events (collection_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_collection_events_type_created
  ON public.collection_events (event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_collection_events_session
  ON public.collection_events (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_collection_events_user
  ON public.collection_events (user_id, created_at DESC) WHERE user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_collection_events_order
  ON public.collection_events (order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_collection_events_surface_created
  ON public.collection_events (surface, created_at DESC);

-- 2) collection_recently_viewed --------------------------------
CREATE TABLE IF NOT EXISTS public.collection_recently_viewed (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  collection_id UUID NOT NULL REFERENCES public.collections(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  view_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, collection_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_recently_viewed TO authenticated;
GRANT ALL ON public.collection_recently_viewed TO service_role;

ALTER TABLE public.collection_recently_viewed ENABLE ROW LEVEL SECURITY;

CREATE POLICY "recently_viewed owner all"
  ON public.collection_recently_viewed
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_collection_recently_viewed_user
  ON public.collection_recently_viewed (user_id, viewed_at DESC);

-- 3) Aggregate helper (staff-only, security definer) ---------
-- Returns per-collection counts for a date window. Foundation for the
-- Phase 3E admin dashboard; safe to call now for verification.
CREATE OR REPLACE FUNCTION public.collection_analytics_summary(
  _from TIMESTAMPTZ,
  _to   TIMESTAMPTZ
) RETURNS TABLE(
  collection_id UUID,
  collection_slug TEXT,
  collection_name TEXT,
  impressions BIGINT,
  clicks BIGINT,
  views BIGINT,
  product_clicks BIGINT,
  add_to_carts BIGINT,
  purchases BIGINT,
  revenue_bdt BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    e.collection_id,
    MAX(e.collection_slug) AS collection_slug,
    MAX(e.collection_name) AS collection_name,
    COUNT(*) FILTER (WHERE e.event_type = 'impression')     AS impressions,
    COUNT(*) FILTER (WHERE e.event_type = 'click')          AS clicks,
    COUNT(*) FILTER (WHERE e.event_type = 'view')           AS views,
    COUNT(*) FILTER (WHERE e.event_type = 'product_click')  AS product_clicks,
    COUNT(*) FILTER (WHERE e.event_type = 'add_to_cart')    AS add_to_carts,
    COUNT(*) FILTER (WHERE e.event_type = 'purchase')       AS purchases,
    COALESCE(SUM(e.revenue_bdt) FILTER (WHERE e.event_type = 'purchase'), 0)::BIGINT AS revenue_bdt
  FROM public.collection_events e
  WHERE e.created_at >= _from
    AND e.created_at <  _to
    AND public.is_staff(auth.uid())
  GROUP BY e.collection_id
$$;

REVOKE ALL ON FUNCTION public.collection_analytics_summary(TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.collection_analytics_summary(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
