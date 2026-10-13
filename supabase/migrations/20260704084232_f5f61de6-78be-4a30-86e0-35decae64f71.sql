DROP POLICY IF EXISTS "Anyone can upload review images" ON storage.objects;
CREATE POLICY "Anyone can upload review images"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (bucket_id = 'review-images');

DROP POLICY IF EXISTS "Admins can read review images" ON storage.objects;
CREATE POLICY "Admins can read review images"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'review-images' AND public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Admins can delete review images" ON storage.objects;
CREATE POLICY "Admins can delete review images"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'review-images' AND public.has_role(auth.uid(), 'admin'));