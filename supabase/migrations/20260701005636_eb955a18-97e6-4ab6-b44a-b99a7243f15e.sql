
-- 1) Restrict reviews public read: drop public SELECT, keep admin manage.
DROP POLICY IF EXISTS "anyone reads approved reviews" ON public.reviews;

-- Public-safe view (excludes customer_email). security_invoker so it uses caller's RLS.
DROP VIEW IF EXISTS public.reviews_public;
CREATE VIEW public.reviews_public
WITH (security_invoker = true) AS
SELECT id, product_id, rating, body, images, status, admin_reply, pinned, created_at
FROM public.reviews
WHERE status = 'approved';

-- Restore SELECT access via view: allow anon to read only approved rows on base table without email.
-- The view uses security_invoker, so we need a base-table SELECT policy limited to approved rows.
CREATE POLICY "public read approved reviews (no email)"
ON public.reviews FOR SELECT
TO anon, authenticated
USING (status = 'approved');

-- Revoke direct base-table SELECT on customer_email column for anon/authenticated (column-level).
REVOKE SELECT ON public.reviews FROM anon, authenticated;
GRANT SELECT (id, product_id, order_id, rating, body, images, status, admin_reply, pinned, created_at, updated_at)
  ON public.reviews TO authenticated;
GRANT SELECT (id, product_id, rating, body, images, status, admin_reply, pinned, created_at)
  ON public.reviews TO anon;
GRANT SELECT ON public.reviews_public TO anon, authenticated;

-- 2) Remove public read of payment_methods (contains personal account numbers).
DROP POLICY IF EXISTS "anyone reads enabled payment methods" ON public.payment_methods;
REVOKE SELECT ON public.payment_methods FROM anon;
-- Public checkout will now fetch via a server function using the service-role client.
