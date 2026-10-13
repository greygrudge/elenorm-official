DROP POLICY IF EXISTS "Staff can view abandoned carts" ON public.abandoned_carts;
CREATE POLICY "Staff can view abandoned carts"
  ON public.abandoned_carts FOR SELECT TO authenticated
  USING (public.has_area_access(auth.uid(), 'orders', 'read'));

DROP POLICY IF EXISTS "review_images_owner_select" ON storage.objects;
CREATE POLICY "review_images_owner_select"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'review-images' AND auth.uid()::text = (storage.foldername(name))[1]);