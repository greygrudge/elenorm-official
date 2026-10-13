REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.reviews_public FROM anon, authenticated;
REVOKE ALL ON public.rate_limits FROM anon, authenticated;