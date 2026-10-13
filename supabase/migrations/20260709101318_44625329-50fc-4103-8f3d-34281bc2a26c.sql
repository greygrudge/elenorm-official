
DROP POLICY IF EXISTS "Anyone can view product images" ON public.product_images;
CREATE POLICY "Public can view images of active products"
  ON public.product_images FOR SELECT
  USING (
    public.is_staff(auth.uid())
    OR EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_images.product_id AND p.active = true)
  );

DROP POLICY IF EXISTS "Anyone can view variants" ON public.product_variants;
CREATE POLICY "Public can view variants of active products"
  ON public.product_variants FOR SELECT
  USING (
    public.is_staff(auth.uid())
    OR EXISTS (SELECT 1 FROM public.products p WHERE p.id = product_variants.product_id AND p.active = true)
  );
