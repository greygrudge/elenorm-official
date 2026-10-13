DROP FUNCTION IF EXISTS public.unified_search(text, integer);

CREATE OR REPLACE FUNCTION public.unified_search(_q text, _lim integer DEFAULT 12, _synonyms boolean DEFAULT true)
RETURNS TABLE(entity_type text, entity_id text, slug text, name text, subtitle text, image_url text, price_bdt integer, compare_at_price_bdt integer, featured boolean, product_count integer, score real, matched_via text, pinned boolean)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $function$
DECLARE
  q TEXT := lower(trim(coalesce(_q,'')));
  lim INTEGER := GREATEST(1, LEAST(50, coalesce(_lim, 12)));
  use_syn BOOLEAN := coalesce(_synonyms, true);
BEGIN
  IF q = '' THEN RETURN; END IF;
  IF public.is_search_blocked(q) THEN
    RETURN;
  END IF;
  RETURN QUERY
  WITH syn AS (
    SELECT DISTINCT unnest(array_append(s.synonyms, s.term)) AS t
      FROM public.search_synonyms s
     WHERE use_syn
       AND (lower(s.term) = q OR q = ANY (SELECT lower(x) FROM unnest(s.synonyms) AS x))
  ),
  terms AS (SELECT q AS t UNION ALL SELECT lower(t) FROM syn),
  prod AS (
    SELECT 'product'::TEXT AS entity_type, p.id::TEXT AS entity_id, p.slug, p.name, p.category AS subtitle,
      (SELECT pi.url FROM public.product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC LIMIT 1) AS image_url,
      p.price_bdt, p.compare_at_price_bdt, p.featured, NULL::INTEGER AS product_count,
      (GREATEST(MAX(similarity(lower(p.name), t.t)), MAX(similarity(lower(p.slug), t.t)), MAX(similarity(lower(coalesce(p.category,'')), t.t)))
      + CASE WHEN MIN(CASE WHEN lower(p.name)=t.t OR lower(p.slug)=t.t THEN 0 ELSE 1 END) = 0 THEN 1.0 ELSE 0 END
      + CASE WHEN MIN(CASE WHEN lower(p.name) LIKE t.t || '%' OR lower(p.slug) LIKE t.t || '%' THEN 0 ELSE 1 END) = 0 THEN 0.35 ELSE 0 END
      + CASE WHEN p.featured THEN 0.15 ELSE 0 END
      + coalesce((SELECT b.boost FROM public.search_boosts b WHERE b.entity_type='product' AND b.entity_id=p.id), 0))::real AS score,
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
      (GREATEST(MAX(similarity(lower(p.category), (SELECT t.t FROM terms t LIMIT 1))))
      + CASE WHEN lower(p.category) = q THEN 1.0 ELSE 0 END
      + CASE WHEN lower(p.category) LIKE q || '%' THEN 0.35 ELSE 0 END)::real AS score,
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
    (u.score + coalesce((SELECT 10.0 - p.position * 0.01 FROM pinned p WHERE p.entity_type = u.entity_type AND p.entity_id = u.entity_id), 0))::real AS score,
    u.matched_via,
    EXISTS (SELECT 1 FROM pinned p WHERE p.entity_type = u.entity_type AND p.entity_id = u.entity_id) AS pinned
  FROM unioned u
  ORDER BY score DESC NULLS LAST, u.name ASC
  LIMIT lim;
END;
$function$;

GRANT EXECUTE ON FUNCTION public.unified_search(text, integer, boolean) TO PUBLIC;

UPDATE public.feature_flags SET archived = true, enabled = false,
  description = coalesce(description,'') || ' [Archived 2026-08-11: superseded — no implementation exists; duplicate/orphan flag.]'
WHERE key IN ('reviews','newsletter','google_signin','ai_translations');