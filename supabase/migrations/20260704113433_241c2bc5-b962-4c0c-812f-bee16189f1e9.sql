
-- Convert size from enum to free-text so admins can define any size labels per product,
-- add color axis with uniqueness on (product_id, size, coalesce(color,'')).

ALTER TABLE public.product_variants ALTER COLUMN size TYPE text USING size::text;
ALTER TABLE public.order_items ALTER COLUMN size_snapshot TYPE text USING size_snapshot::text;

DROP TYPE IF EXISTS public.shirt_size;

-- Normalize existing NULL colors to empty string
UPDATE public.product_variants SET color = '' WHERE color IS NULL;
ALTER TABLE public.product_variants ALTER COLUMN color SET DEFAULT '';
ALTER TABLE public.product_variants ALTER COLUMN color SET NOT NULL;

-- Enforce one row per (product, size, color)
CREATE UNIQUE INDEX IF NOT EXISTS product_variants_product_size_color_uniq
  ON public.product_variants (product_id, size, color);
