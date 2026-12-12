-- Phase 4: Computed Best Sellers RPC (public aggregate only — zero order or customer PII exposed)
BEGIN;

CREATE OR REPLACE FUNCTION public.get_bestselling_product_ids(
  p_days integer DEFAULT 90,
  p_min_units integer DEFAULT 5,
  p_limit integer DEFAULT 8
)
RETURNS TABLE (
  product_id uuid,
  units_sold integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    oi.product_id,
    SUM(oi.qty)::integer AS units_sold
  FROM public.order_items oi
  INNER JOIN public.orders o ON o.id = oi.order_id
  WHERE oi.product_id IS NOT NULL
    AND o.status::text <> 'cancelled'
    AND o.created_at >= now() - make_interval(days => GREATEST(1, LEAST(365, COALESCE(p_days, 90))))
  GROUP BY oi.product_id
  HAVING SUM(oi.qty) >= GREATEST(1, LEAST(1000, COALESCE(p_min_units, 5)))
  ORDER BY SUM(oi.qty) DESC, MAX(o.created_at) DESC
  LIMIT GREATEST(1, LEAST(24, COALESCE(p_limit, 8)));
$$;

REVOKE ALL ON FUNCTION public.get_bestselling_product_ids(integer, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_bestselling_product_ids(integer, integer, integer) TO anon, authenticated;

COMMIT;
