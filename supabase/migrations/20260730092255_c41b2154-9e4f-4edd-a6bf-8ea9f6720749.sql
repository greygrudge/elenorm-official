CREATE UNIQUE INDEX IF NOT EXISTS promo_redemptions_order_unique
  ON public.promo_redemptions (promo_code_id, order_id)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS stock_movements_order_id_idx
  ON public.stock_movements (order_id)
  WHERE order_id IS NOT NULL;