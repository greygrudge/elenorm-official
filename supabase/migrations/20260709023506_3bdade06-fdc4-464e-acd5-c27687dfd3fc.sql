
-- Fix 1: Hide internal_notes column from customers via column-level GRANT.
-- Admin server code uses supabaseAdmin (service_role) and bypasses this.
REVOKE SELECT ON public.orders FROM authenticated, anon;
GRANT SELECT (
  id, order_number, customer_name, phone, address, area, subtotal_bdt,
  delivery_fee_bdt, total_bdt, status, notes, created_at, updated_at, email,
  district, postal_code, customer_notes, payment_method, payment_status,
  transaction_number, payment_screenshot_url, discount_bdt, promo_code_id,
  promo_snapshot, shipping_zone_id, invoice_number,
  pathao_consignment_id, pathao_status, pathao_tracking_url,
  pathao_last_synced_at, pathao_merchant_order_id, pathao_city_id,
  pathao_city_name, pathao_zone_id, pathao_zone_name, pathao_area_id,
  pathao_area_name, pathao_store_id, user_id
) ON public.orders TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.orders TO authenticated;
GRANT ALL ON public.orders TO service_role;

-- Fix 2: Revoke EXECUTE on SECURITY DEFINER functions that must not be
-- callable by signed-in users directly. Trigger + internal helpers only.
REVOKE EXECUTE ON FUNCTION public.adjust_variant_stock(uuid, integer, text, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_customer() FROM PUBLIC, anon, authenticated;
