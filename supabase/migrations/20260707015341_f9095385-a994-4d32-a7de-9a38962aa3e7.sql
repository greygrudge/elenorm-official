
CREATE TABLE public.collections (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.collections TO anon, authenticated;
GRANT ALL ON public.collections TO service_role;
ALTER TABLE public.collections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read active collections" ON public.collections FOR SELECT USING (active = true OR public.has_area_access(auth.uid(),'products','read'));
CREATE POLICY "Staff manage collections" ON public.collections FOR ALL USING (public.has_area_access(auth.uid(),'products','write')) WITH CHECK (public.has_area_access(auth.uid(),'products','write'));
CREATE TRIGGER trg_collections_updated BEFORE UPDATE ON public.collections FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.collection_products (
  collection_id UUID NOT NULL REFERENCES public.collections(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, product_id)
);
GRANT SELECT ON public.collection_products TO anon, authenticated;
GRANT ALL ON public.collection_products TO service_role;
ALTER TABLE public.collection_products ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public read collection products" ON public.collection_products FOR SELECT USING (true);
CREATE POLICY "Staff manage collection products" ON public.collection_products FOR ALL USING (public.has_area_access(auth.uid(),'products','write')) WITH CHECK (public.has_area_access(auth.uid(),'products','write'));

CREATE INDEX collection_products_product_idx ON public.collection_products(product_id);
CREATE INDEX collection_products_order_idx ON public.collection_products(collection_id, display_order);
