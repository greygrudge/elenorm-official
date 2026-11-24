-- Migration: v2.5.5 Phase 3 SQL Scale Indexes, Customer Rollup RPCs & Bundle Optimization
-- Adds covering indexes on orders & deleted_order_archive for fast index-only shared-IP analysis,
-- plus database-side SECURITY DEFINER aggregation RPCs removing JS 5,000-row limits.

-- 1. Covering indexes for IP clustering & shared-IP peer detection
CREATE INDEX IF NOT EXISTS idx_orders_ip_address_covering
  ON public.orders (ip_address, lower(email), created_at DESC)
  INCLUDE (user_id, device_fingerprint, risk_score, risk_level)
  WHERE ip_address IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_deleted_order_archive_ip_created
  ON public.deleted_order_archive (ip_address, lower(email), order_created_at DESC)
  INCLUDE (user_id, device_fingerprint, risk_score, risk_level)
  WHERE ip_address IS NOT NULL;

-- 2. Database-side customer rollup RPC (unbounded scale, replaces 5,000-row JS aggregation)
CREATE OR REPLACE FUNCTION public.admin_customers_summary()
RETURNS TABLE (
  customer_key text,
  email text,
  name text,
  phone text,
  address text,
  username text,
  order_count integer,
  total_spent bigint,
  items_bought integer,
  first_order_at timestamptz,
  last_order_at timestamptz,
  avg_order_value integer,
  notes text,
  tags text[],
  loyalty_override text,
  has_account boolean,
  user_ids uuid[],
  saved_address jsonb,
  last_ip text,
  ip_count integer,
  last_city text,
  last_country text,
  device_count integer,
  risk_score integer,
  risk_level text,
  delivered_count integer,
  cancelled_count integer,
  pending_count integer,
  newsletter boolean,
  shared_ip_users integer,
  archived_orders integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), auth.role()) IS DISTINCT FROM 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    IF auth.uid() IS NULL OR NOT public.has_area_access(auth.uid(), 'customers', 'read') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN QUERY
  WITH live_item_totals AS (
    SELECT oi.order_id, COALESCE(SUM(oi.qty), 0)::integer AS qty
    FROM public.order_items oi
    GROUP BY oi.order_id
  ),
  all_orders AS (
    SELECT
      COALESCE(NULLIF(lower(btrim(o.email)), ''), NULLIF(btrim(o.phone), ''), 'unknown') AS ckey,
      COALESCE(o.email, '') AS email,
      o.customer_name,
      o.phone,
      o.address,
      COALESCE(o.total_bdt, 0)::bigint AS total_bdt,
      o.created_at,
      o.user_id,
      o.status::text AS status_txt,
      o.ip_address,
      o.city,
      o.country,
      o.device_fingerprint,
      COALESCE(o.risk_score, 0)::integer AS risk_score,
      o.risk_level,
      COALESCE(lit.qty, 0)::integer AS items_qty,
      false AS is_archived
    FROM public.orders o
    LEFT JOIN live_item_totals lit ON lit.order_id = o.id

    UNION ALL

    SELECT
      COALESCE(NULLIF(lower(btrim(a.email)), ''), NULLIF(btrim(a.phone), ''), 'unknown') AS ckey,
      COALESCE(a.email, '') AS email,
      COALESCE(a.customer_name, '') AS customer_name,
      COALESCE(a.phone, '') AS phone,
      COALESCE(a.address, '') AS address,
      COALESCE(a.total_bdt, 0)::bigint AS total_bdt,
      COALESCE(a.order_created_at, a.created_at) AS created_at,
      a.user_id,
      a.status AS status_txt,
      a.ip_address,
      a.city,
      a.country,
      a.device_fingerprint,
      COALESCE(a.risk_score, 0)::integer AS risk_score,
      a.risk_level,
      COALESCE(a.items_qty, 0)::integer AS items_qty,
      true AS is_archived
    FROM public.deleted_order_archive a
  ),
  ip_owner_counts AS (
    SELECT ao.ip_address, COUNT(DISTINCT ao.ckey)::integer AS owners
    FROM all_orders ao
    WHERE ao.ip_address IS NOT NULL AND ao.ip_address <> ''
    GROUP BY ao.ip_address
  ),
  customer_shared_ips AS (
    SELECT ao.ckey, COALESCE(MAX(GREATEST(ioc.owners - 1, 0)), 0)::integer AS shared_ip_users
    FROM all_orders ao
    JOIN ip_owner_counts ioc ON ioc.ip_address = ao.ip_address
    GROUP BY ao.ckey
  ),
  customer_rollups AS (
    SELECT
      ao.ckey,
      (array_agg(ao.email ORDER BY ao.created_at DESC, ao.is_archived ASC))[1] AS email,
      (array_agg(ao.customer_name ORDER BY ao.created_at DESC, ao.is_archived ASC))[1] AS name,
      (array_agg(ao.phone ORDER BY ao.created_at DESC, ao.is_archived ASC))[1] AS phone,
      (array_agg(ao.address ORDER BY ao.created_at DESC, ao.is_archived ASC))[1] AS address,
      COUNT(*)::integer AS order_count,
      COALESCE(SUM(ao.total_bdt), 0)::bigint AS total_spent,
      COALESCE(SUM(ao.items_qty), 0)::integer AS items_bought,
      MIN(ao.created_at) AS first_order_at,
      MAX(ao.created_at) AS last_order_at,
      ROUND(AVG(ao.total_bdt))::integer AS avg_order_value,
      COALESCE(array_agg(DISTINCT ao.user_id) FILTER (WHERE ao.user_id IS NOT NULL), ARRAY[]::uuid[]) AS user_ids,
      (array_agg(ao.ip_address ORDER BY ao.created_at DESC, ao.is_archived ASC))[1] AS last_ip,
      COUNT(DISTINCT ao.ip_address) FILTER (WHERE ao.ip_address IS NOT NULL AND ao.ip_address <> '')::integer AS ip_count,
      (array_agg(ao.city ORDER BY ao.created_at DESC, ao.is_archived ASC))[1] AS last_city,
      (array_agg(ao.country ORDER BY ao.created_at DESC, ao.is_archived ASC))[1] AS last_country,
      COUNT(DISTINCT ao.device_fingerprint) FILTER (WHERE ao.device_fingerprint IS NOT NULL AND ao.device_fingerprint <> '')::integer AS device_count,
      COALESCE(MAX(ao.risk_score), 0)::integer AS risk_score,
      (array_agg(ao.risk_level ORDER BY ao.risk_score DESC, ao.created_at DESC) FILTER (WHERE ao.risk_level IS NOT NULL))[1] AS risk_level,
      COUNT(*) FILTER (WHERE ao.status_txt = 'delivered')::integer AS delivered_count,
      COUNT(*) FILTER (WHERE ao.status_txt = 'cancelled')::integer AS cancelled_count,
      COUNT(*) FILTER (WHERE COALESCE(ao.status_txt, '') NOT IN ('delivered', 'cancelled'))::integer AS pending_count,
      COUNT(*) FILTER (WHERE ao.is_archived)::integer AS archived_orders
    FROM all_orders ao
    GROUP BY ao.ckey
  ),
  active_newsletter AS (
    SELECT DISTINCT lower(btrim(ns.email)) AS email_lower
    FROM public.newsletter_signups ns
    WHERE ns.unsubscribed_at IS NULL AND ns.email IS NOT NULL
  ),
  linked_profiles AS (
    SELECT
      cr.ckey,
      (array_agg(p.username ORDER BY p.updated_at DESC NULLS LAST) FILTER (WHERE p.username IS NOT NULL))[1] AS username,
      (array_agg(
        jsonb_build_object(
          'display_name', p.display_name,
          'phone', p.phone,
          'address', p.address,
          'district', p.district,
          'area', p.area,
          'postal_code', p.postal_code,
          'pathao_city_name', p.pathao_city_name,
          'pathao_zone_name', p.pathao_zone_name,
          'pathao_area_name', p.pathao_area_name,
          'updated_at', p.updated_at
        )
        ORDER BY p.updated_at DESC NULLS LAST
      ) FILTER (WHERE p.address IS NOT NULL OR p.district IS NOT NULL OR p.pathao_city_name IS NOT NULL))[1] AS saved_address
    FROM customer_rollups cr
    JOIN public.profiles p ON p.user_id = ANY(cr.user_ids)
    GROUP BY cr.ckey
  )
  SELECT
    cr.ckey AS customer_key,
    cr.email,
    cr.name,
    cr.phone,
    cr.address,
    lp.username,
    cr.order_count,
    cr.total_spent,
    cr.items_bought,
    cr.first_order_at,
    cr.last_order_at,
    cr.avg_order_value,
    cp.notes,
    COALESCE(cp.manual_tags, ARRAY[]::text[]) AS tags,
    cp.loyalty_override,
    (COALESCE(array_length(cr.user_ids, 1), 0) > 0) AS has_account,
    cr.user_ids,
    lp.saved_address,
    cr.last_ip,
    cr.ip_count,
    cr.last_city,
    cr.last_country,
    cr.device_count,
    cr.risk_score,
    cr.risk_level,
    cr.delivered_count,
    cr.cancelled_count,
    cr.pending_count,
    (an.email_lower IS NOT NULL) AS newsletter,
    COALESCE(csi.shared_ip_users, 0)::integer AS shared_ip_users,
    cr.archived_orders
  FROM customer_rollups cr
  LEFT JOIN LATERAL (
    SELECT p2.notes, p2.manual_tags, p2.loyalty_override
    FROM public.customer_profiles p2
    WHERE cr.email <> '' AND lower(btrim(p2.email)) = lower(btrim(cr.email))
    LIMIT 1
  ) cp ON true
  LEFT JOIN active_newsletter an ON cr.email <> '' AND an.email_lower = lower(btrim(cr.email))
  LEFT JOIN linked_profiles lp ON lp.ckey = cr.ckey
  LEFT JOIN customer_shared_ips csi ON csi.ckey = cr.ckey
  ORDER BY cr.last_order_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_customers_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_customers_summary() TO authenticated, service_role;

-- 3. Shared-IP peer lookup RPC backed by covering indexes
CREATE OR REPLACE FUNCTION public.admin_shared_ip_peers(
  _ips text[],
  _self_email text DEFAULT ''
)
RETURNS TABLE (
  ip_address text,
  peer_email text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _self text := lower(btrim(COALESCE(_self_email, '')));
BEGIN
  IF COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), auth.role()) IS DISTINCT FROM 'service_role'
     AND current_user NOT IN ('postgres', 'supabase_admin') THEN
    IF auth.uid() IS NULL OR NOT public.has_area_access(auth.uid(), 'customers', 'read') THEN
      RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF _ips IS NULL OR array_length(_ips, 1) IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT DISTINCT sub.ip_address, sub.peer_email
  FROM (
    SELECT o.ip_address, lower(btrim(o.email)) AS peer_email
    FROM public.orders o
    WHERE o.ip_address = ANY(_ips)
      AND o.email IS NOT NULL
      AND lower(btrim(o.email)) <> ''
      AND lower(btrim(o.email)) <> _self

    UNION ALL

    SELECT a.ip_address, lower(btrim(a.email)) AS peer_email
    FROM public.deleted_order_archive a
    WHERE a.ip_address = ANY(_ips)
      AND a.email IS NOT NULL
      AND lower(btrim(a.email)) <> ''
      AND lower(btrim(a.email)) <> _self
  ) sub
  ORDER BY sub.ip_address, sub.peer_email;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_shared_ip_peers(text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_shared_ip_peers(text[], text) TO authenticated, service_role;

-- 4. System Version Log entry
INSERT INTO public.version_logs (
  version,
  title,
  release_date,
  category,
  author,
  impact_level,
  summary,
  changes,
  affected_routes,
  sort_index
) VALUES (
  'v2.5.5',
  'Phase 3 Bundle Slimming, SQL Covering Indexes & Customer Rollup RPCs',
  '2026-11-25',
  'Database & API',
  'Staff Performance Engineer',
  'Feature Update',
  'Eliminated the 578.7 KB Lucide barrel chunk and 179.3 KB client sanitize-html/postcss payload via explicit trust-icon splitting and server-side CMS sanitization, added covering IP indexes on live and archived orders, and replaced 5,000-row in-memory customer aggregation with Postgres SECURITY DEFINER RPCs plus server-side catalog pagination readiness.',
  '[
    {"type": "improved", "text": "Replaced namespace lucide-react import in TrustBadges and taught vite/lucide-icon-split.ts to read lucide-react export mappings directly, eliminating the 578.7 KB shared lucide-react barrel chunk"},
    {"type": "improved", "text": "Moved sanitize-html into src/lib/sanitize-html.server.ts with server-side CMS sanitization and zero-dependency client defense-in-depth, dropping /p/$slug client chunk from 179.3 KB to 29.6 KB with zero postcss leaks"},
    {"type": "added", "text": "Added covering indexes (idx_orders_ip_address_covering, idx_deleted_order_archive_ip_created) and Postgres SECURITY DEFINER RPCs admin_customers_summary() and admin_shared_ip_peers()"},
    {"type": "added", "text": "Added SQL-paginated queryCatalogPage server function in products.functions.ts for unbounded catalog scale"}
  ]'::jsonb,
  ARRAY['/', '/p/*', '/shop', '/admin/customers', '/checkout'],
  2580
)
ON CONFLICT DO NOTHING;
