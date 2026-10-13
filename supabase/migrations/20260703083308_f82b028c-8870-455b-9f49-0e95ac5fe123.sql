-- Recreate the reviews_public view to include customer_name (safe) but never customer_email
DROP VIEW IF EXISTS public.reviews_public;
CREATE VIEW public.reviews_public
WITH (security_invoker = true)
AS
SELECT id, product_id, customer_name, rating, body, images, status, admin_reply, pinned, created_at
FROM public.reviews
WHERE status = 'approved';

GRANT SELECT ON public.reviews_public TO anon, authenticated;

-- Public review submission (always forced to 'pending' by policy)
CREATE POLICY "public can submit pending reviews"
ON public.reviews
FOR INSERT
TO anon, authenticated
WITH CHECK (status = 'pending' AND pinned = false AND admin_reply IS NULL);

GRANT INSERT ON public.reviews TO anon, authenticated;