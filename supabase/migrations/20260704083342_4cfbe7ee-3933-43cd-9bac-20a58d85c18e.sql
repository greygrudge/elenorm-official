ALTER TABLE public.products ADD COLUMN IF NOT EXISTS category TEXT;
CREATE INDEX IF NOT EXISTS products_category_idx ON public.products (category) WHERE category IS NOT NULL;