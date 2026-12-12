-- Phase 5 (Owner Decision #5): Clear all existing product discounts from DB.
-- Admins can re-apply time-bounded discounts centrally from /admin/products.
UPDATE public.products
SET
  compare_at_price_bdt = NULL,
  sale_starts_at = NULL,
  sale_ends_at = NULL,
  updated_at = now()
WHERE
  compare_at_price_bdt IS NOT NULL
  OR sale_starts_at IS NOT NULL
  OR sale_ends_at IS NOT NULL;
