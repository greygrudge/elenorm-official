CREATE POLICY "Approved reviews are public"
  ON public.reviews FOR SELECT
  TO anon, authenticated
  USING (status = 'approved');

GRANT SELECT ON public.reviews TO anon;