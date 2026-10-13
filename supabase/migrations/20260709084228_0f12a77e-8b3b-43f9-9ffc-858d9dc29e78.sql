DROP POLICY IF EXISTS "Public read collection products" ON public.collection_products;
CREATE POLICY "Public read collection products of active collections"
ON public.collection_products
FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.collections c
    WHERE c.id = collection_products.collection_id AND c.active = true
  )
  OR public.has_area_access(auth.uid(), 'products', 'read')
);