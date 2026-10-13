DROP POLICY IF EXISTS "public can submit pending reviews" ON public.reviews;
REVOKE INSERT ON public.reviews FROM anon, authenticated;