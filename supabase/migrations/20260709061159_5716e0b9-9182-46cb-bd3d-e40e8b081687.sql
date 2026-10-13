
-- 1. Columns
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS helpful_count integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS reviews_user_id_idx ON public.reviews(user_id);
CREATE INDEX IF NOT EXISTS reviews_product_status_idx ON public.reviews(product_id, status);

-- 2. Backfill verified for existing rows tied to delivered orders
UPDATE public.reviews r
   SET verified = true
  FROM public.orders o
 WHERE r.order_id = o.id
   AND o.status = 'delivered'
   AND r.verified = false;

-- 3. Deduplicate any legacy (order_id, product_id) collisions before adding the unique constraint.
DELETE FROM public.reviews r
 USING public.reviews r2
 WHERE r.order_id IS NOT NULL
   AND r.order_id = r2.order_id
   AND r.product_id = r2.product_id
   AND r.created_at < r2.created_at;

ALTER TABLE public.reviews
  DROP CONSTRAINT IF EXISTS reviews_order_product_unique;
ALTER TABLE public.reviews
  ADD CONSTRAINT reviews_order_product_unique UNIQUE (order_id, product_id);

-- 4. Owner-scoped RLS so users can read/edit their own reviews
DROP POLICY IF EXISTS "Users read own reviews" ON public.reviews;
CREATE POLICY "Users read own reviews"
  ON public.reviews
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR lower(customer_email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))
  );

DROP POLICY IF EXISTS "Users update own pending reviews" ON public.reviews;
CREATE POLICY "Users update own pending reviews"
  ON public.reviews
  FOR UPDATE
  TO authenticated
  USING (
    status = 'pending'
    AND (
      user_id = auth.uid()
      OR lower(customer_email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))
    )
  )
  WITH CHECK (
    status = 'pending'
    AND (
      user_id = auth.uid()
      OR lower(customer_email) = lower(coalesce((auth.jwt() ->> 'email')::text, ''))
    )
  );

-- 5. Recreate public view with new columns
DROP VIEW IF EXISTS public.reviews_public;
CREATE VIEW public.reviews_public
WITH (security_invoker = on) AS
  SELECT id, product_id, customer_name, rating, body, images, status,
         admin_reply, pinned, created_at, verified, helpful_count
    FROM public.reviews
   WHERE status = 'approved';

GRANT SELECT ON public.reviews_public TO anon, authenticated;

-- 6. RPC: reviewable items for the current signed-in user
CREATE OR REPLACE FUNCTION public.reviewable_items_for_user()
 RETURNS TABLE (
   order_id uuid,
   order_number text,
   delivered_at timestamptz,
   product_id uuid,
   product_name text,
   product_slug text,
   image_url text,
   review_id uuid,
   review_status text
 )
 LANGUAGE sql
 STABLE SECURITY INVOKER
 SET search_path TO 'public'
AS $$
  SELECT o.id            AS order_id,
         o.order_number,
         o.updated_at    AS delivered_at,
         p.id            AS product_id,
         p.name          AS product_name,
         p.slug          AS product_slug,
         (
           SELECT pi.url FROM public.product_images pi
            WHERE pi.product_id = p.id
            ORDER BY pi.sort_order ASC LIMIT 1
         ) AS image_url,
         r.id            AS review_id,
         r.status        AS review_status
    FROM public.orders o
    JOIN public.order_items oi ON oi.order_id = o.id
    JOIN public.products p     ON p.id = oi.product_id
    LEFT JOIN public.reviews r
           ON r.order_id = o.id AND r.product_id = p.id
   WHERE o.status = 'delivered'
     AND (
       o.user_id = auth.uid()
       OR (o.email IS NOT NULL
           AND lower(o.email) = lower(coalesce((auth.jwt() ->> 'email')::text, '')))
     )
   ORDER BY o.updated_at DESC, p.name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.reviewable_items_for_user() TO authenticated;

-- 7. RPC: increment helpful_count (public, called from server fn with rate limit)
CREATE OR REPLACE FUNCTION public.increment_review_helpful(_review_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  _new integer;
BEGIN
  UPDATE public.reviews
     SET helpful_count = helpful_count + 1
   WHERE id = _review_id AND status = 'approved'
   RETURNING helpful_count INTO _new;
  RETURN COALESCE(_new, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.increment_review_helpful(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_review_helpful(uuid) TO service_role;
