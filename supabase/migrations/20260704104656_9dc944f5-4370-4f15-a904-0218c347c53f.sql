
-- 1) Hide products.cost_bdt from public/authenticated clients (admin still reads via service_role)
REVOKE SELECT (cost_bdt) ON public.products FROM anon, authenticated;

-- 2) Tighten newsletter_signups insert policy (email format required)
DROP POLICY IF EXISTS "Anyone can subscribe" ON public.newsletter_signups;
CREATE POLICY "Anyone can subscribe"
  ON public.newsletter_signups
  FOR INSERT
  WITH CHECK (
    email IS NOT NULL
    AND char_length(email) BETWEEN 5 AND 320
    AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  );

-- 3) Restrict custom-designs uploads: image/pdf mime + <=10MB + scoped path
DROP POLICY IF EXISTS "custom_designs_insert_anyone" ON storage.objects;
CREATE POLICY "custom_designs_insert_scoped"
  ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'custom-designs'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND char_length(name) BETWEEN 8 AND 256
    AND coalesce((metadata->>'size')::bigint, 0) <= 10485760
    AND coalesce(metadata->>'mimetype','') IN (
      'image/jpeg','image/png','image/webp','image/gif','application/pdf'
    )
  );

-- 4) Tighten review-images uploads: image only + <=5MB + scoped path
DROP POLICY IF EXISTS "Anyone can upload review images" ON storage.objects;
CREATE POLICY "review_images_insert_scoped"
  ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'review-images'
    AND (storage.foldername(name))[1] IS NOT NULL
    AND char_length(name) BETWEEN 8 AND 256
    AND coalesce((metadata->>'size')::bigint, 0) <= 5242880
    AND coalesce(metadata->>'mimetype','') IN (
      'image/jpeg','image/png','image/webp'
    )
  );

-- 5) Public read of review images (bucket stays private; access via anon key with SELECT policy)
CREATE POLICY "Public can read review images"
  ON storage.objects
  FOR SELECT
  USING (bucket_id = 'review-images');
