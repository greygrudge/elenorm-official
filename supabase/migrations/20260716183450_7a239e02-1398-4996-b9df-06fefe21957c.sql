
-- Drop dependent search RPC that references collections/products only (will recreate leaner)
DROP FUNCTION IF EXISTS public.unified_search(text, integer) CASCADE;

-- Drop functions tied to removed systems
DROP FUNCTION IF EXISTS public.tick_collection_schedule() CASCADE;
DROP FUNCTION IF EXISTS public.collection_analytics_summary(timestamptz, timestamptz) CASCADE;
DROP FUNCTION IF EXISTS public.collections_v2_audit_trigger() CASCADE;
DROP FUNCTION IF EXISTS public.collections_v2_bump_version() CASCADE;
DROP FUNCTION IF EXISTS public.collections_v2_capture_slug_redirect() CASCADE;
DROP FUNCTION IF EXISTS public.refresh_merchandising_signals() CASCADE;
DROP FUNCTION IF EXISTS public.refresh_product_recommendations() CASCADE;

-- Drop tables (CASCADE to remove policies, indexes, FKs, triggers)
DROP TABLE IF EXISTS public.collection_events CASCADE;
DROP TABLE IF EXISTS public.collection_products CASCADE;
DROP TABLE IF EXISTS public.collection_recently_viewed CASCADE;
DROP TABLE IF EXISTS public.collection_rules CASCADE;
DROP TABLE IF EXISTS public.collection_translations CASCADE;
DROP TABLE IF EXISTS public.collection_v2_audit CASCADE;
DROP TABLE IF EXISTS public.collection_v2_images CASCADE;
DROP TABLE IF EXISTS public.collection_v2_products CASCADE;
DROP TABLE IF EXISTS public.collection_v2_redirects CASCADE;
DROP TABLE IF EXISTS public.collection_v2_rule_conditions CASCADE;
DROP TABLE IF EXISTS public.collection_v2_rule_groups CASCADE;
DROP TABLE IF EXISTS public.collection_v2_schedule CASCADE;
DROP TABLE IF EXISTS public.collection_v2_segments CASCADE;
DROP TABLE IF EXISTS public.collection_v2_seo CASCADE;
DROP TABLE IF EXISTS public.collection_v2_translations CASCADE;
DROP TABLE IF EXISTS public.collection_v2_versions CASCADE;
DROP TABLE IF EXISTS public.collections_v2 CASCADE;
DROP TABLE IF EXISTS public.collections CASCADE;

DROP TABLE IF EXISTS public.merchandising_audit CASCADE;
DROP TABLE IF EXISTS public.merchandising_rules CASCADE;
DROP TABLE IF EXISTS public.merchandising_signals CASCADE;

DROP TABLE IF EXISTS public.personalization_segments CASCADE;
DROP TABLE IF EXISTS public.recommendation_overrides CASCADE;
DROP TABLE IF EXISTS public.product_recommendations CASCADE;

DROP TABLE IF EXISTS public.campaigns CASCADE;

-- Clean up feature flag row if present
DELETE FROM public.feature_flags WHERE key IN ('collections_v2_enabled','merchandising_enabled','recommendations_enabled','campaigns_enabled');

-- Update retention function to no-op removed tables
CREATE OR REPLACE FUNCTION public.run_data_retention()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  d_rate int := 0; d_search int := 0; d_err_r int := 0; d_err_u int := 0;
  d_admin int := 0; d_email int := 0; d_notif int := 0;
BEGIN
  DELETE FROM public.rate_limits WHERE created_at < now() - interval '7 days';
  GET DIAGNOSTICS d_rate = ROW_COUNT;

  BEGIN
    DELETE FROM public.search_query_log WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS d_search = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.error_events
    WHERE created_at < now() - interval '30 days' AND resolved_at IS NOT NULL;
    GET DIAGNOSTICS d_err_r = ROW_COUNT;
    DELETE FROM public.error_events WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS d_err_u = ROW_COUNT;
  EXCEPTION WHEN undefined_column OR undefined_table THEN
    BEGIN
      DELETE FROM public.error_events WHERE created_at < now() - interval '90 days';
      GET DIAGNOSTICS d_err_u = ROW_COUNT;
    EXCEPTION WHEN undefined_table THEN NULL; END;
  END;

  BEGIN
    DELETE FROM public.admin_activity_log WHERE created_at < now() - interval '365 days';
    GET DIAGNOSTICS d_admin = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.email_send_log WHERE created_at < now() - interval '180 days';
    GET DIAGNOSTICS d_email = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  BEGIN
    DELETE FROM public.notification_debounce WHERE created_at < now() - interval '30 days';
    GET DIAGNOSTICS d_notif = ROW_COUNT;
  EXCEPTION WHEN undefined_table THEN NULL; END;

  RETURN jsonb_build_object(
    'ran_at', now(),
    'rate_limits', d_rate,
    'search_query_log', d_search,
    'error_events_resolved', d_err_r,
    'error_events_unresolved', d_err_u,
    'admin_activity_log', d_admin,
    'email_send_log', d_email,
    'notification_debounce', d_notif
  );
END;
$function$;

-- Recreate unified_search restricted to products + categories only (collections removed)
CREATE OR REPLACE FUNCTION public.unified_search(_q text, _lim integer DEFAULT 12)
 RETURNS TABLE(entity_type text, entity_id text, slug text, name text, subtitle text, image_url text, price_bdt integer, compare_at_price_bdt integer, featured boolean, product_count integer, score real, matched_via text, pinned boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  q TEXT := lower(trim(coalesce(_q,'')));
  lim INTEGER := GREATEST(1, LEAST(50, coalesce(_lim, 12)));
BEGIN
  IF q = '' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.search_blocked_keywords WHERE lower(keyword) = q) THEN
    RETURN;
  END IF;
  RETURN QUERY
  WITH syn AS (
    SELECT DISTINCT unnest(array_append(s.synonyms, s.term)) AS t
      FROM public.search_synonyms s
     WHERE lower(s.term) = q OR q = ANY (SELECT lower(x) FROM unnest(s.synonyms) AS x)
  ),
  terms AS (SELECT q AS t UNION ALL SELECT lower(t) FROM syn),
  prod AS (
    SELECT 'product'::TEXT AS entity_type, p.id::TEXT AS entity_id, p.slug, p.name, p.category AS subtitle,
      (SELECT pi.url FROM public.product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC LIMIT 1) AS image_url,
      p.price_bdt, p.compare_at_price_bdt, p.featured, NULL::INTEGER AS product_count,
      GREATEST(MAX(similarity(lower(p.name), t.t)), MAX(similarity(lower(p.slug), t.t)), MAX(similarity(lower(coalesce(p.category,'')), t.t)))
      + CASE WHEN MIN(CASE WHEN lower(p.name)=t.t OR lower(p.slug)=t.t THEN 0 ELSE 1 END) = 0 THEN 1.0 ELSE 0 END
      + CASE WHEN MIN(CASE WHEN lower(p.name) LIKE t.t || '%' OR lower(p.slug) LIKE t.t || '%' THEN 0 ELSE 1 END) = 0 THEN 0.35 ELSE 0 END
      + CASE WHEN p.featured THEN 0.15 ELSE 0 END
      + coalesce((SELECT b.boost FROM public.search_boosts b WHERE b.entity_type='product' AND b.entity_id=p.id), 0) AS score,
      'trigram'::TEXT AS matched_via
    FROM public.products p, terms t
    WHERE p.active = true
      AND (lower(p.name) % t.t OR lower(p.name) ILIKE '%' || t.t || '%'
        OR lower(p.slug) % t.t OR lower(p.slug) ILIKE '%' || t.t || '%'
        OR lower(coalesce(p.category,'')) % t.t OR lower(coalesce(p.category,'')) ILIKE '%' || t.t || '%')
    GROUP BY p.id
  ),
  cat AS (
    SELECT 'category'::TEXT AS entity_type, lower(p.category) AS entity_id, lower(p.category) AS slug, p.category AS name,
      NULL::TEXT AS subtitle, NULL::TEXT AS image_url, NULL::INTEGER AS price_bdt, NULL::INTEGER AS compare_at_price_bdt,
      false AS featured, count(*)::INTEGER AS product_count,
      GREATEST(MAX(similarity(lower(p.category), (SELECT t.t FROM terms t LIMIT 1))))
      + CASE WHEN lower(p.category) = q THEN 1.0 ELSE 0 END
      + CASE WHEN lower(p.category) LIKE q || '%' THEN 0.35 ELSE 0 END AS score,
      'trigram'::TEXT AS matched_via
    FROM public.products p
    WHERE p.active = true AND p.category IS NOT NULL AND p.category <> ''
      AND (lower(p.category) % q OR lower(p.category) ILIKE '%' || q || '%')
    GROUP BY lower(p.category), p.category
  ),
  unioned AS (SELECT * FROM prod UNION ALL SELECT * FROM cat),
  pinned AS (SELECT sp.entity_type, sp.entity_id, sp.position FROM public.search_pinned sp WHERE lower(sp.query) = q)
  SELECT u.entity_type, u.entity_id, u.slug, u.name, u.subtitle, u.image_url, u.price_bdt, u.compare_at_price_bdt,
    u.featured, u.product_count,
    u.score + coalesce((SELECT 10.0 - p.position * 0.01 FROM pinned p WHERE p.entity_type = u.entity_type AND p.entity_id = u.entity_id), 0) AS score,
    u.matched_via,
    EXISTS (SELECT 1 FROM pinned p WHERE p.entity_type = u.entity_type AND p.entity_id = u.entity_id) AS pinned
  FROM unioned u
  ORDER BY score DESC NULLS LAST, u.name ASC
  LIMIT lim;
END;
$function$;
