-- Reviews public view: grant SELECT so anon and authenticated can read approved reviews.
-- Without this, the sanitized view returns permission denied to public readers.
GRANT SELECT ON public.reviews_public TO anon, authenticated;