-- ============================================================
-- Phase 3B: Unified Search Engine
-- ============================================================

-- Trigram extension for typo-tolerant / fuzzy matching
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Trigram indexes on searchable text columns
CREATE INDEX IF NOT EXISTS idx_products_name_trgm     ON public.products USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_slug_trgm     ON public.products USING gin (slug gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_products_category_trgm ON public.products USING gin (category gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_collections_name_trgm     ON public.collections USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_collections_slug_trgm     ON public.collections USING gin (slug gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_collections_subtitle_trgm ON public.collections USING gin (subtitle gin_trgm_ops);

-- ============================================================
-- Admin merchandising tables
-- ============================================================

CREATE TABLE IF NOT EXISTS public.search_synonyms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  term TEXT NOT NULL,
  synonyms TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_search_synonyms_term ON public.search_synonyms (lower(term));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.search_synonyms TO authenticated;
GRANT SELECT ON public.search_synonyms TO anon;
GRANT ALL ON public.search_synonyms TO service_role;
ALTER TABLE public.search_synonyms ENABLE ROW LEVEL SECURITY;
CREATE POLICY "search_synonyms_public_read" ON public.search_synonyms FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "search_synonyms_staff_write" ON public.search_synonyms FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE TABLE IF NOT EXISTS public.search_pinned (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  query TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('product','collection','category')),
  entity_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_search_pinned_query ON public.search_pinned (lower(query));
CREATE UNIQUE INDEX IF NOT EXISTS idx_search_pinned_unique ON public.search_pinned (lower(query), entity_type, entity_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.search_pinned TO authenticated;
GRANT SELECT ON public.search_pinned TO anon;
GRANT ALL ON public.search_pinned TO service_role;
ALTER TABLE public.search_pinned ENABLE ROW LEVEL SECURITY;
CREATE POLICY "search_pinned_public_read" ON public.search_pinned FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "search_pinned_staff_write" ON public.search_pinned FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE TABLE IF NOT EXISTS public.search_blocked_keywords (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  keyword TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_search_blocked_keyword ON public.search_blocked_keywords (lower(keyword));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.search_blocked_keywords TO authenticated;
GRANT SELECT ON public.search_blocked_keywords TO anon;
GRANT ALL ON public.search_blocked_keywords TO service_role;
ALTER TABLE public.search_blocked_keywords ENABLE ROW LEVEL SECURITY;
CREATE POLICY "search_blocked_public_read" ON public.search_blocked_keywords FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "search_blocked_staff_write" ON public.search_blocked_keywords FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

CREATE TABLE IF NOT EXISTS public.search_boosts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('product','collection')),
  entity_id UUID NOT NULL,
  boost REAL NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_search_boosts_unique ON public.search_boosts (entity_type, entity_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.search_boosts TO authenticated;
GRANT SELECT ON public.search_boosts TO anon;
GRANT ALL ON public.search_boosts TO service_role;
ALTER TABLE public.search_boosts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "search_boosts_public_read" ON public.search_boosts FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "search_boosts_staff_write" ON public.search_boosts FOR ALL TO authenticated
  USING (public.has_area_access(auth.uid(), 'settings', 'write'))
  WITH CHECK (public.has_area_access(auth.uid(), 'settings', 'write'));

-- ============================================================
-- Query log (analytics + trending fuel)
-- ============================================================

CREATE TABLE IF NOT EXISTS public.search_query_log (
  id BIGSERIAL PRIMARY KEY,
  query TEXT NOT NULL,
  normalized TEXT NOT NULL,
  results_count INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER,
  zero_results BOOLEAN NOT NULL DEFAULT false,
  user_id UUID,
  session_id TEXT,
  country TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sql_normalized_created ON public.search_query_log (normalized, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sql_created ON public.search_query_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sql_zero ON public.search_query_log (zero_results, created_at DESC) WHERE zero_results;
GRANT ALL ON public.search_query_log TO service_role;
ALTER TABLE public.search_query_log ENABLE ROW LEVEL SECURITY;
-- No client writes; server-role inserts only. Staff can read via RPC (bypasses RLS via SECURITY DEFINER).

-- ============================================================
-- Per-user recent searches
-- ============================================================

CREATE TABLE IF NOT EXISTS public.user_recent_searches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  query TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_urs_unique ON public.user_recent_searches (user_id, lower(query));
CREATE INDEX IF NOT EXISTS idx_urs_user_recent ON public.user_recent_searches (user_id, last_used_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_recent_searches TO authenticated;
GRANT ALL ON public.user_recent_searches TO service_role;
ALTER TABLE public.user_recent_searches ENABLE ROW LEVEL SECURITY;
CREATE POLICY "urs_owner_all" ON public.user_recent_searches FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ============================================================
-- Unified search RPC
-- ============================================================

CREATE OR REPLACE FUNCTION public.unified_search(_q TEXT, _lim INTEGER DEFAULT 12)
RETURNS TABLE (
  entity_type TEXT,
  entity_id   TEXT,
  slug        TEXT,
  name        TEXT,
  subtitle    TEXT,
  image_url   TEXT,
  price_bdt   INTEGER,
  compare_at_price_bdt INTEGER,
  featured    BOOLEAN,
  product_count INTEGER,
  score       REAL,
  matched_via TEXT,
  pinned      BOOLEAN
)
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  q TEXT := lower(trim(coalesce(_q,'')));
  lim INTEGER := GREATEST(1, LEAST(50, coalesce(_lim, 12)));
BEGIN
  IF q = '' THEN RETURN; END IF;

  -- Blocked keyword → return nothing
  IF EXISTS (SELECT 1 FROM public.search_blocked_keywords WHERE lower(keyword) = q) THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH syn AS (
    SELECT DISTINCT unnest(array_append(s.synonyms, s.term)) AS t
      FROM public.search_synonyms s
     WHERE lower(s.term) = q OR q = ANY (SELECT lower(x) FROM unnest(s.synonyms) AS x)
  ),
  terms AS (
    SELECT q AS t UNION ALL SELECT lower(t) FROM syn
  ),
  -- Products
  prod AS (
    SELECT
      'product'::TEXT AS entity_type,
      p.id::TEXT      AS entity_id,
      p.slug          AS slug,
      p.name          AS name,
      p.category      AS subtitle,
      (SELECT pi.url FROM public.product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC LIMIT 1) AS image_url,
      p.price_bdt     AS price_bdt,
      p.compare_at_price_bdt AS compare_at_price_bdt,
      p.featured      AS featured,
      NULL::INTEGER   AS product_count,
      GREATEST(
        MAX(similarity(lower(p.name), t.t)),
        MAX(similarity(lower(p.slug), t.t)),
        MAX(similarity(lower(coalesce(p.category,'')), t.t))
      )
      + CASE WHEN MIN(CASE WHEN lower(p.name)=t.t OR lower(p.slug)=t.t THEN 0 ELSE 1 END) = 0 THEN 1.0 ELSE 0 END
      + CASE WHEN MIN(CASE WHEN lower(p.name) LIKE t.t || '%' OR lower(p.slug) LIKE t.t || '%' THEN 0 ELSE 1 END) = 0 THEN 0.35 ELSE 0 END
      + CASE WHEN p.featured THEN 0.15 ELSE 0 END
      + coalesce((SELECT b.boost FROM public.search_boosts b WHERE b.entity_type='product' AND b.entity_id=p.id), 0)
        AS score,
      'trigram'::TEXT AS matched_via
    FROM public.products p, terms t
    WHERE p.active = true
      AND (
        lower(p.name)     % t.t OR lower(p.name)     ILIKE '%' || t.t || '%'
     OR lower(p.slug)     % t.t OR lower(p.slug)     ILIKE '%' || t.t || '%'
     OR lower(coalesce(p.category,'')) % t.t OR lower(coalesce(p.category,'')) ILIKE '%' || t.t || '%'
      )
    GROUP BY p.id
  ),
  -- Collections
  col AS (
    SELECT
      'collection'::TEXT AS entity_type,
      c.id::TEXT         AS entity_id,
      c.slug             AS slug,
      c.name             AS name,
      c.subtitle         AS subtitle,
      coalesce(c.thumbnail_image_url, c.cover_image_url) AS image_url,
      NULL::INTEGER      AS price_bdt,
      NULL::INTEGER      AS compare_at_price_bdt,
      c.featured         AS featured,
      (SELECT count(*)::INTEGER FROM public.collection_products cp WHERE cp.collection_id = c.id) AS product_count,
      GREATEST(
        MAX(similarity(lower(c.name), t.t)),
        MAX(similarity(lower(c.slug), t.t)),
        MAX(similarity(lower(coalesce(c.subtitle,'')), t.t))
      )
      + CASE WHEN MIN(CASE WHEN lower(c.name)=t.t OR lower(c.slug)=t.t THEN 0 ELSE 1 END) = 0 THEN 1.0 ELSE 0 END
      + CASE WHEN MIN(CASE WHEN lower(c.name) LIKE t.t || '%' OR lower(c.slug) LIKE t.t || '%' THEN 0 ELSE 1 END) = 0 THEN 0.35 ELSE 0 END
      + CASE WHEN c.featured THEN 0.20 ELSE 0 END
      + coalesce((SELECT b.boost FROM public.search_boosts b WHERE b.entity_type='collection' AND b.entity_id=c.id), 0)
        AS score,
      'trigram'::TEXT AS matched_via
    FROM public.collections c, terms t
    WHERE c.active = true AND c.status = 'published'
      AND (
        lower(c.name)              % t.t OR lower(c.name)              ILIKE '%' || t.t || '%'
     OR lower(c.slug)              % t.t OR lower(c.slug)              ILIKE '%' || t.t || '%'
     OR lower(coalesce(c.subtitle,'')) % t.t OR lower(coalesce(c.subtitle,'')) ILIKE '%' || t.t || '%'
      )
    GROUP BY c.id
  ),
  -- Categories (derived from active products)
  cat AS (
    SELECT
      'category'::TEXT AS entity_type,
      lower(p.category) AS entity_id,
      lower(p.category) AS slug,
      p.category        AS name,
      NULL::TEXT        AS subtitle,
      NULL::TEXT        AS image_url,
      NULL::INTEGER     AS price_bdt,
      NULL::INTEGER     AS compare_at_price_bdt,
      false             AS featured,
      count(*)::INTEGER AS product_count,
      GREATEST(
        MAX(similarity(lower(p.category), (SELECT t.t FROM terms t LIMIT 1)))
      )
      + CASE WHEN lower(p.category) = q THEN 1.0 ELSE 0 END
      + CASE WHEN lower(p.category) LIKE q || '%' THEN 0.35 ELSE 0 END
        AS score,
      'trigram'::TEXT AS matched_via
    FROM public.products p
    WHERE p.active = true AND p.category IS NOT NULL AND p.category <> ''
      AND (lower(p.category) % q OR lower(p.category) ILIKE '%' || q || '%')
    GROUP BY lower(p.category), p.category
  ),
  unioned AS (
    SELECT * FROM prod
    UNION ALL SELECT * FROM col
    UNION ALL SELECT * FROM cat
  ),
  pinned AS (
    SELECT sp.entity_type, sp.entity_id, sp.position
      FROM public.search_pinned sp
     WHERE lower(sp.query) = q
  )
  SELECT
    u.entity_type,
    u.entity_id,
    u.slug,
    u.name,
    u.subtitle,
    u.image_url,
    u.price_bdt,
    u.compare_at_price_bdt,
    u.featured,
    u.product_count,
    u.score
      + coalesce((SELECT 10.0 - p.position * 0.01 FROM pinned p WHERE p.entity_type = u.entity_type AND p.entity_id = u.entity_id), 0)
      AS score,
    u.matched_via,
    EXISTS (SELECT 1 FROM pinned p WHERE p.entity_type = u.entity_type AND p.entity_id = u.entity_id) AS pinned
  FROM unioned u
  ORDER BY score DESC NULLS LAST, u.name ASC
  LIMIT lim;
END;
$$;
GRANT EXECUTE ON FUNCTION public.unified_search(TEXT, INTEGER) TO anon, authenticated;

-- ============================================================
-- Trending searches
-- ============================================================

CREATE OR REPLACE FUNCTION public.trending_searches(_since TIMESTAMPTZ, _limit INTEGER DEFAULT 10)
RETURNS TABLE (query TEXT, hits BIGINT)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT normalized AS query, count(*)::BIGINT AS hits
    FROM public.search_query_log
   WHERE created_at >= _since
     AND zero_results = false
     AND length(normalized) >= 2
   GROUP BY normalized
   ORDER BY hits DESC, max(created_at) DESC
   LIMIT GREATEST(1, LEAST(50, coalesce(_limit, 10)));
$$;
GRANT EXECUTE ON FUNCTION public.trending_searches(TIMESTAMPTZ, INTEGER) TO anon, authenticated;

-- ============================================================
-- Admin analytics: query stats
-- ============================================================

CREATE OR REPLACE FUNCTION public.search_query_stats(_from TIMESTAMPTZ, _to TIMESTAMPTZ)
RETURNS TABLE (
  query TEXT,
  hits BIGINT,
  avg_results NUMERIC,
  avg_latency_ms NUMERIC,
  zero_result_rate NUMERIC,
  last_seen TIMESTAMPTZ
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT normalized AS query,
         count(*)::BIGINT AS hits,
         avg(results_count)::NUMERIC(10,2) AS avg_results,
         avg(latency_ms)::NUMERIC(10,2)   AS avg_latency_ms,
         (sum(CASE WHEN zero_results THEN 1 ELSE 0 END)::NUMERIC / count(*)) AS zero_result_rate,
         max(created_at) AS last_seen
    FROM public.search_query_log
   WHERE created_at >= _from AND created_at < _to
     AND public.is_staff(auth.uid())
   GROUP BY normalized
   ORDER BY hits DESC
   LIMIT 200;
$$;
GRANT EXECUTE ON FUNCTION public.search_query_stats(TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;

-- updated_at trigger reuse
DROP TRIGGER IF EXISTS trg_touch_search_synonyms ON public.search_synonyms;
CREATE TRIGGER trg_touch_search_synonyms BEFORE UPDATE ON public.search_synonyms
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_touch_search_pinned ON public.search_pinned;
CREATE TRIGGER trg_touch_search_pinned BEFORE UPDATE ON public.search_pinned
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_touch_search_boosts ON public.search_boosts;
CREATE TRIGGER trg_touch_search_boosts BEFORE UPDATE ON public.search_boosts
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();