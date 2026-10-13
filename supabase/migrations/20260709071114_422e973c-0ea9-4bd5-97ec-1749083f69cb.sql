-- 1) Reviews: drop the base-table public SELECT policy that exposed customer_email.
DROP POLICY IF EXISTS "Approved reviews are public" ON public.reviews;

-- Ensure the sanitized view remains readable by anon/authenticated
GRANT SELECT ON public.reviews_public TO anon, authenticated;

-- 2) Storage: drop broad public SELECT policies that permit listing objects.
DROP POLICY IF EXISTS "Public can read product images" ON storage.objects;
DROP POLICY IF EXISTS "Public can read review images" ON storage.objects;