
CREATE TABLE public.merchandising_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  scope text NOT NULL CHECK (scope IN ('product','collection','block','campaign','global')),
  action text NOT NULL CHECK (action IN ('feature','pin','boost','hide','include','exclude')),
  target_type text,
  target_id text,
  weight integer NOT NULL DEFAULT 0,
  priority integer NOT NULL DEFAULT 100,
  conditions jsonb NOT NULL DEFAULT '{"op":"and","children":[]}'::jsonb,
  starts_at timestamptz,
  ends_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','published','archived')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX merchandising_rules_scope_status_idx ON public.merchandising_rules (scope, status);
CREATE INDEX merchandising_rules_target_idx      ON public.merchandising_rules (target_type, target_id);
CREATE INDEX merchandising_rules_schedule_idx    ON public.merchandising_rules (starts_at, ends_at);

GRANT SELECT ON public.merchandising_rules TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.merchandising_rules TO authenticated;
GRANT ALL ON public.merchandising_rules TO service_role;

ALTER TABLE public.merchandising_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anon can read published rules"
  ON public.merchandising_rules FOR SELECT TO anon
  USING (status = 'published'
    AND (starts_at IS NULL OR starts_at <= now())
    AND (ends_at IS NULL OR ends_at >= now()));

CREATE POLICY "Auth can read published or own rules"
  ON public.merchandising_rules FOR SELECT TO authenticated
  USING (
    public.is_staff(auth.uid())
    OR (status = 'published'
        AND (starts_at IS NULL OR starts_at <= now())
        AND (ends_at IS NULL OR ends_at >= now()))
  );

CREATE POLICY "Staff with merchandising write can insert rules"
  ON public.merchandising_rules FOR INSERT TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "Staff with merchandising write can update rules"
  ON public.merchandising_rules FOR UPDATE TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "Staff with merchandising write can delete rules"
  ON public.merchandising_rules FOR DELETE TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE TRIGGER merchandising_rules_touch
  BEFORE UPDATE ON public.merchandising_rules
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.merchandising_signals (
  entity_type text NOT NULL CHECK (entity_type IN ('product','collection')),
  entity_id uuid NOT NULL,
  window_key text NOT NULL CHECK (window_key IN ('7d','30d','all')),
  views bigint NOT NULL DEFAULT 0,
  clicks bigint NOT NULL DEFAULT 0,
  add_to_carts bigint NOT NULL DEFAULT 0,
  purchases bigint NOT NULL DEFAULT 0,
  revenue_bdt bigint NOT NULL DEFAULT 0,
  conversion_rate numeric(6,4) NOT NULL DEFAULT 0,
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_type, entity_id, window_key)
);
CREATE INDEX merchandising_signals_purchases_idx ON public.merchandising_signals (entity_type, window_key, purchases DESC);
CREATE INDEX merchandising_signals_views_idx     ON public.merchandising_signals (entity_type, window_key, views DESC);
CREATE INDEX merchandising_signals_revenue_idx   ON public.merchandising_signals (entity_type, window_key, revenue_bdt DESC);

GRANT SELECT ON public.merchandising_signals TO anon, authenticated;
GRANT ALL ON public.merchandising_signals TO service_role;

ALTER TABLE public.merchandising_signals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read signals"
  ON public.merchandising_signals FOR SELECT
  USING (true);

CREATE TABLE public.personalization_segments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text,
  rules jsonb NOT NULL DEFAULT '{"op":"and","children":[]}'::jsonb,
  priority integer NOT NULL DEFAULT 100,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.personalization_segments TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.personalization_segments TO authenticated;
GRANT ALL ON public.personalization_segments TO service_role;

ALTER TABLE public.personalization_segments ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read active segments"
  ON public.personalization_segments FOR SELECT
  USING (active = true OR public.is_staff(auth.uid()));

CREATE POLICY "Staff with merchandising write can insert segments"
  ON public.personalization_segments FOR INSERT TO authenticated
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "Staff with merchandising write can update segments"
  ON public.personalization_segments FOR UPDATE TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE POLICY "Staff with merchandising write can delete segments"
  ON public.personalization_segments FOR DELETE TO authenticated
  USING (public.has_area_access(auth.uid(), 'merchandising', 'write'));

CREATE TRIGGER personalization_segments_touch
  BEFORE UPDATE ON public.personalization_segments
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.merchandising_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_id uuid REFERENCES public.merchandising_rules(id) ON DELETE SET NULL,
  actor_id uuid,
  action text NOT NULL,
  before jsonb,
  after jsonb,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX merchandising_audit_rule_idx ON public.merchandising_audit (rule_id, at DESC);

GRANT SELECT ON public.merchandising_audit TO authenticated;
GRANT ALL ON public.merchandising_audit TO service_role;

ALTER TABLE public.merchandising_audit ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Staff can read audit"
  ON public.merchandising_audit FOR SELECT TO authenticated
  USING (public.is_staff(auth.uid()));

CREATE OR REPLACE FUNCTION public.refresh_merchandising_signals()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _now timestamptz := now();
BEGIN
  INSERT INTO public.merchandising_signals AS s
    (entity_type, entity_id, window_key, views, clicks, add_to_carts, purchases, revenue_bdt, conversion_rate, refreshed_at)
  SELECT
    'product',
    p.id,
    w.window_key,
    COALESCE(SUM(CASE WHEN e.event_type IN ('view','product_view','impression') THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.event_type IN ('click','product_click') THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.event_type = 'add_to_cart' THEN 1 ELSE 0 END), 0),
    COALESCE(oi_purchase.qty, 0),
    COALESCE(oi_purchase.revenue, 0),
    CASE
      WHEN COALESCE(SUM(CASE WHEN e.event_type IN ('view','product_view','impression') THEN 1 ELSE 0 END), 0) = 0 THEN 0
      ELSE LEAST(1, COALESCE(oi_purchase.qty, 0)::numeric
        / NULLIF(SUM(CASE WHEN e.event_type IN ('view','product_view','impression') THEN 1 ELSE 0 END), 0))
    END,
    _now
  FROM public.products p
  CROSS JOIN (VALUES ('7d', _now - interval '7 days'),
                     ('30d', _now - interval '30 days'),
                     ('all', 'epoch'::timestamptz)) AS w(window_key, since)
  LEFT JOIN public.collection_events e
         ON e.product_id = p.id AND e.created_at >= w.since
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(oi.quantity),0)::bigint AS qty,
           COALESCE(SUM(oi.quantity * oi.unit_price_bdt),0)::bigint AS revenue
      FROM public.order_items oi
      JOIN public.orders o ON o.id = oi.order_id
     WHERE oi.product_id = p.id
       AND o.created_at >= w.since
       AND o.status IN ('paid','delivered','shipped','processing','completed')
  ) oi_purchase ON true
  GROUP BY p.id, w.window_key, oi_purchase.qty, oi_purchase.revenue
  ON CONFLICT (entity_type, entity_id, window_key) DO UPDATE SET
    views          = EXCLUDED.views,
    clicks         = EXCLUDED.clicks,
    add_to_carts   = EXCLUDED.add_to_carts,
    purchases      = EXCLUDED.purchases,
    revenue_bdt    = EXCLUDED.revenue_bdt,
    conversion_rate= EXCLUDED.conversion_rate,
    refreshed_at   = EXCLUDED.refreshed_at;

  INSERT INTO public.merchandising_signals AS s
    (entity_type, entity_id, window_key, views, clicks, add_to_carts, purchases, revenue_bdt, conversion_rate, refreshed_at)
  SELECT
    'collection',
    c.id,
    w.window_key,
    COALESCE(SUM(CASE WHEN e.event_type IN ('view','impression') THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.event_type IN ('click','product_click') THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.event_type = 'add_to_cart' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.event_type = 'purchase' THEN 1 ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN e.event_type = 'purchase' THEN e.revenue_bdt ELSE 0 END), 0),
    CASE
      WHEN COALESCE(SUM(CASE WHEN e.event_type IN ('view','impression') THEN 1 ELSE 0 END), 0) = 0 THEN 0
      ELSE LEAST(1,
        COALESCE(SUM(CASE WHEN e.event_type = 'purchase' THEN 1 ELSE 0 END), 0)::numeric
        / NULLIF(SUM(CASE WHEN e.event_type IN ('view','impression') THEN 1 ELSE 0 END), 0))
    END,
    _now
  FROM public.collections c
  CROSS JOIN (VALUES ('7d', _now - interval '7 days'),
                     ('30d', _now - interval '30 days'),
                     ('all', 'epoch'::timestamptz)) AS w(window_key, since)
  LEFT JOIN public.collection_events e
         ON e.collection_id = c.id AND e.created_at >= w.since
  GROUP BY c.id, w.window_key
  ON CONFLICT (entity_type, entity_id, window_key) DO UPDATE SET
    views          = EXCLUDED.views,
    clicks         = EXCLUDED.clicks,
    add_to_carts   = EXCLUDED.add_to_carts,
    purchases      = EXCLUDED.purchases,
    revenue_bdt    = EXCLUDED.revenue_bdt,
    conversion_rate= EXCLUDED.conversion_rate,
    refreshed_at   = EXCLUDED.refreshed_at;
END;
$$;

GRANT EXECUTE ON FUNCTION public.refresh_merchandising_signals() TO service_role;
