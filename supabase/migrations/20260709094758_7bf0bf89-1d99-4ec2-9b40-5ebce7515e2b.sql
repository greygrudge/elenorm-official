DROP POLICY IF EXISTS "review_images_insert_scoped" ON storage.objects;

CREATE POLICY "review_images_insert_scoped"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'review-images'
    AND auth.uid() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND char_length(name) BETWEEN 8 AND 256
    AND COALESCE((metadata->>'size')::bigint, 0) <= 5242880
    AND COALESCE(metadata->>'mimetype', '') IN ('image/jpeg','image/png','image/webp')
  );