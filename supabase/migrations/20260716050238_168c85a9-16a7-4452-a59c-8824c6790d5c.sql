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
    SELECT COALESCE(SUM(oi.qty),0)::bigint AS qty,
           COALESCE(SUM(oi.qty * oi.price_snapshot),0)::bigint AS revenue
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