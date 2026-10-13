-- Secure helper: answers only "is this exact query blocked?" without exposing the list.
CREATE OR REPLACE FUNCTION public.is_search_blocked(_q text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.search_blocked_keywords
    WHERE lower(keyword) = lower(trim(coalesce(_q, '')))
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_search_blocked(text) TO anon, authenticated, service_role;

-- Rewire unified_search to use the helper so it keeps filtering for anon callers.
CREATE OR REPLACE FUNCTION public.unified_search(_q text, _lim integer DEFAULT 12)
RETURNS TABLE(entity_type text, entity_id text, slug text, name text, subtitle text, image_url text, price_bdt integer, compare_at_price_bdt integer, featured boolean, product_count integer, score real, matched_via text, pinned boolean)
LANGUAGE plpgsql
STABLE
AS $fn$
DECLARE
  q TEXT := lower(trim(coalesce(_q,'')));
  lim INTEGER := GREATEST(1, LEAST(50, coalesce(_lim, 12)));
BEGIN
  IF q = '' THEN RETURN; END IF;
  IF public.is_search_blocked(q) THEN
    RETURN;
  END IF;
  RETURN QUERY
  WITH syn AS (
    SELECT DISTINCT unnest(array_append(s.synonyms, s.term)) AS t
      FROM public.search_synonyms s
     WHERE lower(s.term) = q OR q = ANY(SELECT lower(x) FROM unnest(s.synonyms) x)
  ),
  terms AS (
    SELECT q AS t
    UNION
    SELECT lower(t) FROM syn
  ),
  prod AS (
    SELECT
      'product'::text AS entity_type,
      p.id::text AS entity_id,
      p.slug,
      p.name,
      NULL::text AS subtitle,
      (SELECT pi.url FROM public.product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1) AS image_url,
      p.price_bdt,
      p.compare_at_price_bdt,
      p.featured,
      NULL::integer AS product_count,
      GREATEST(
        CASE WHEN lower(p.name) = q THEN 1.0 ELSE 0 END,
        CASE WHEN lower(p.name) LIKE q || '%' THEN 0.9 ELSE 0 END,
        CASE WHEN lower(p.name) LIKE '%' || q || '%' THEN 0.7 ELSE 0 END,
        COALESCE(similarity(lower(p.name), q), 0)
      )::real AS score,
      CASE WHEN lower(p.name) LIKE '%' || q || '%' THEN 'name' ELSE 'fuzzy' END AS matched_via
      FROM public.products p
     WHERE p.active = true
       AND EXISTS (
         SELECT 1 FROM terms tt
          WHERE lower(p.name) LIKE '%' || tt.t || '%'
             OR lower(coalesce(p.description,'')) LIKE '%' || tt.t || '%'
             OR similarity(lower(p.name), tt.t) > 0.25
       )
  )
  SELECT
    pr.entity_type, pr.entity_id, pr.slug, pr.name, pr.subtitle, pr.image_url,
    pr.price_bdt, pr.compare_at_price_bdt, pr.featured, pr.product_count,
    (pr.score + COALESCE((SELECT b.weight FROM public.search_boosts b WHERE b.product_id::text = pr.entity_id), 0))::real AS score,
    pr.matched_via,
    EXISTS (
      SELECT 1 FROM public.search_pinned sp
       WHERE lower(sp.query) = q AND sp.product_id::text = pr.entity_id
    ) AS pinned
    FROM prod pr
   ORDER BY pinned DESC, score DESC, pr.name ASC
   LIMIT lim;
END;
$fn$;

-- Lock the raw keyword list down to staff only.
DROP POLICY IF EXISTS search_blocked_public_read ON public.search_blocked_keywords;

CREATE POLICY search_blocked_staff_read
  ON public.search_blocked_keywords
  FOR SELECT
  TO authenticated
  USING (has_area_access(auth.uid(), 'settings'::text, 'read'::text));

REVOKE SELECT ON public.search_blocked_keywords FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.search_blocked_keywords TO authenticated;
GRANT ALL ON public.search_blocked_keywords TO service_role;