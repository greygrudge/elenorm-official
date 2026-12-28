-- Migration: v2_20_0_storefront_ux_and_db_perf_refinements
-- Created (UTC): 2026-12-28T05:12:40.632Z
-- Do NOT also run via MCP apply_migration with a different timestamp; push to main so Supabase Preview applies this file.

-- 1. Drop duplicate indexes flagged by Supabase Performance Advisor.
DROP INDEX IF EXISTS public.idx_sec_ip_created;
DROP INDEX IF EXISTS public.idx_trusted_devices_user;

-- 2. Add covering B-tree indexes on high-traffic unindexed foreign keys.
CREATE INDEX IF NOT EXISTS idx_order_items_variant_id
  ON public.order_items (variant_id) WHERE variant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_product_images_variant_id
  ON public.product_images (variant_id) WHERE variant_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_return_requests_order_id
  ON public.return_requests (order_id);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_order_id
  ON public.promo_redemptions (order_id);

CREATE INDEX IF NOT EXISTS idx_stock_movements_product_id
  ON public.stock_movements (product_id);

CREATE INDEX IF NOT EXISTS idx_abandoned_carts_order_id
  ON public.abandoned_carts (order_id) WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_abandoned_carts_user_id
  ON public.abandoned_carts (user_id) WHERE user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_back_in_stock_subs_variant_id
  ON public.back_in_stock_subscriptions (variant_id) WHERE variant_id IS NOT NULL;

-- 3. Optimize auth_rls_initplan warnings across public RLS policies by wrapping
--    auth.uid() / auth.role() / auth.jwt() inside scalar (SELECT ...) subqueries.
--    Explicitly skips `payment_methods` per locked project constraints.
DO $$
DECLARE
  r record;
  v_qual text;
  v_check text;
  v_sql text;
BEGIN
  FOR r IN
    SELECT tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename <> 'payment_methods'
  LOOP
    v_qual := r.qual;
    v_check := r.with_check;

    IF v_qual IS NOT NULL THEN
      v_qual := regexp_replace(v_qual, '\(\s*select\s+auth\.(uid|role|jwt)\(\)\s*\)', 'auth.\1()', 'gi');
      v_qual := regexp_replace(v_qual, 'auth\.(uid|role|jwt)\(\)', '(SELECT auth.\1())', 'g');
    END IF;

    IF v_check IS NOT NULL THEN
      v_check := regexp_replace(v_check, '\(\s*select\s+auth\.(uid|role|jwt)\(\)\s*\)', 'auth.\1()', 'gi');
      v_check := regexp_replace(v_check, 'auth\.(uid|role|jwt)\(\)', '(SELECT auth.\1())', 'g');
    END IF;

    IF (v_qual IS DISTINCT FROM r.qual) OR (v_check IS DISTINCT FROM r.with_check) THEN
      v_sql := format('ALTER POLICY %I ON public.%I', r.policyname, r.tablename);
      IF v_qual IS NOT NULL THEN
        v_sql := v_sql || format(' USING (%s)', v_qual);
      END IF;
      IF v_check IS NOT NULL THEN
        v_sql := v_sql || format(' WITH CHECK (%s)', v_check);
      END IF;
      EXECUTE v_sql;
    END IF;
  END LOOP;
END
$$;

-- 4. Refine off-brand homepage block eyebrows to match minimalist menswear voice.
UPDATE public.homepage_blocks
SET config = jsonb_set(config, '{eyebrow}', '"Just Landed"'::jsonb, true),
    updated_at = now()
WHERE type = 'new' AND (config->>'eyebrow') ILIKE 'Fashionable clothing%';

UPDATE public.homepage_blocks
SET config = jsonb_set(config, '{eyebrow}', '"Most Popular"'::jsonb, true),
    updated_at = now()
WHERE type = 'bestsellers' AND (config->>'eyebrow') ILIKE 'Style Affordably%';

-- 5. Log release v2.20.0 in public.version_logs (idempotent).
INSERT INTO public.version_logs (
  version,
  sort_index,
  release_date,
  category,
  author,
  impact_level,
  title,
  summary,
  changes,
  affected_routes
)
SELECT
  'v2.20.0',
  22000,
  '2026-12-28',
  'UI/UX Optimization',
  'Mahathir Alif (Builder & Owner)',
  'Feature Update',
  'Storefront UX, SEO, Accessibility & Database Performance Refinements',
  'Resolved audit findings across storefront routes and Postgres: fixed duplicate brand title on /contact, added semantic H1 empty state on /checkout, upgraded internal homepage links and above-the-fold image priority, enlarged small tap targets, aligned related-product sale pricing, dropped duplicate indexes, added 8 FK covering indexes, optimized ~213 RLS policies for auth_rls_initplan, and refined homepage block eyebrows.',
  '[
    {"type": "fixed", "text": "Fixed duplicate brand suffix on /contact (<title>Contact — ELENORM</title>) and removed untyped loaderData any annotation"},
    {"type": "improved", "text": "Upgraded /checkout empty-cart state with a semantic <h1>, monochrome icon, subcopy, and track-order link while leaving payment logic untouched"},
    {"type": "improved", "text": "Converted internal homepage SectionHeader CTAs to SPA <Link>, set eager LCP priority on all 4 first-row Featured product images, and refined off-brand homepage eyebrows (Fashionable clothing -> Just Landed, Style Affordably -> Most Popular)"},
    {"type": "improved", "text": "Enlarged small interactive tap targets across ProductCard quick-size pills (32x32px), /shop density switcher (36x36px), /search clear button (36x36px), and PDP rating jump / Shop all links, plus aligned related-product titles and active sale pricing"},
    {"type": "improved", "text": "Dropped 2 duplicate Postgres indexes, added 8 covering B-tree indexes on high-traffic foreign keys, and wrapped auth.uid()/auth.role()/auth.jwt() in (SELECT ...) across public RLS policies (excluding locked payment_methods)"}
  ]'::jsonb,
  ARRAY['/','/shop','/product/$slug','/checkout','/contact','/search']
WHERE NOT EXISTS (
  SELECT 1 FROM public.version_logs WHERE version = 'v2.20.0'
);
