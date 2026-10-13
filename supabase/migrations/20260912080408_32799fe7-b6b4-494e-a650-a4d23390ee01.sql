CREATE OR REPLACE FUNCTION public.admin_amend_order(
  _order_id uuid,
  _items jsonb,
  _delivery_fee_bdt integer,
  _discount_bdt integer,
  _reason text,
  _actor_user_id uuid,
  _allow_backorder boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_item jsonb;
  v_variant record;
  v_old_qty integer;
  v_new_qty integer;
  v_delta integer;
  v_subtotal bigint := 0;
  v_total bigint := 0;
  v_before_items jsonb;
  v_after_items jsonb;
BEGIN
  IF _actor_user_id IS NULL OR NOT public.has_area_access(_actor_user_id, 'orders', 'write') THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) < 1 OR jsonb_array_length(_items) > 50 THEN
    RAISE EXCEPTION 'An order must contain between 1 and 50 items';
  END IF;
  IF length(btrim(coalesce(_reason, ''))) < 5 OR length(_reason) > 500 THEN
    RAISE EXCEPTION 'A clear amendment reason is required';
  END IF;
  IF _delivery_fee_bdt < 0 OR _delivery_fee_bdt > 100000 OR _discount_bdt < 0 OR _discount_bdt > 1000000 THEN
    RAISE EXCEPTION 'Invalid financial adjustment';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = _order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.status::text IN ('cancelled', 'delivered') OR v_order.payment_status::text = 'refunded' THEN
    RAISE EXCEPTION 'Delivered, cancelled, or refunded orders cannot be amended';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', oi.id, 'variant_id', oi.variant_id, 'name', oi.name_snapshot,
    'size', oi.size_snapshot, 'color', oi.color_snapshot, 'qty', oi.qty,
    'price_bdt', oi.price_snapshot
  ) ORDER BY oi.id), '[]'::jsonb)
  INTO v_before_items
  FROM public.order_items oi WHERE oi.order_id = _order_id;

  CREATE TEMP TABLE IF NOT EXISTS pg_temp.amend_lines (
    variant_id uuid PRIMARY KEY,
    qty integer NOT NULL,
    price_bdt integer NOT NULL,
    product_id uuid,
    name_snapshot text NOT NULL,
    size_snapshot text NOT NULL,
    color_snapshot text,
    sku_snapshot text,
    image_snapshot text,
    custom_design_url text,
    custom_design_file_path text,
    custom_design_nobg_path text
  ) ON COMMIT DROP;
  TRUNCATE pg_temp.amend_lines;

  FOR v_item IN SELECT value FROM jsonb_array_elements(_items)
  LOOP
    v_new_qty := (v_item->>'qty')::integer;
    IF v_new_qty < 1 OR v_new_qty > 500 OR (v_item->>'price_bdt')::integer < 0 OR (v_item->>'price_bdt')::integer > 10000000 THEN
      RAISE EXCEPTION 'Invalid item quantity or price';
    END IF;
    SELECT pv.id, pv.product_id, pv.size, pv.color, pv.sku, p.name,
      (SELECT pi.url FROM public.product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order LIMIT 1) AS image_url
    INTO v_variant
    FROM public.product_variants pv JOIN public.products p ON p.id = pv.product_id
    WHERE pv.id = (v_item->>'variant_id')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'One or more selected variants no longer exist'; END IF;

    INSERT INTO pg_temp.amend_lines VALUES (
      v_variant.id, v_new_qty, (v_item->>'price_bdt')::integer,
      v_variant.product_id, v_variant.name, v_variant.size, v_variant.color,
      v_variant.sku, v_variant.image_url,
      nullif(v_item->>'custom_design_url',''), nullif(v_item->>'custom_design_file_path',''),
      nullif(v_item->>'custom_design_nobg_path','')
    );
    v_subtotal := v_subtotal + (v_new_qty * (v_item->>'price_bdt')::integer);
  END LOOP;

  IF _discount_bdt > v_subtotal THEN RAISE EXCEPTION 'Discount cannot exceed subtotal'; END IF;
  v_total := greatest(0, v_subtotal - _discount_bdt + _delivery_fee_bdt);

  FOR v_variant IN
    SELECT ids.variant_id,
      coalesce((SELECT sum(oi.qty) FROM public.order_items oi WHERE oi.order_id = _order_id AND oi.variant_id = ids.variant_id), 0)::integer AS old_qty,
      coalesce((SELECT al.qty FROM pg_temp.amend_lines al WHERE al.variant_id = ids.variant_id), 0)::integer AS new_qty
    FROM (
      SELECT oi.variant_id FROM public.order_items oi WHERE oi.order_id = _order_id AND oi.variant_id IS NOT NULL
      UNION SELECT al.variant_id FROM pg_temp.amend_lines al
    ) ids
  LOOP
    v_delta := v_variant.new_qty - v_variant.old_qty;
    IF v_delta <> 0 THEN
      PERFORM public.adjust_variant_stock(
        v_variant.variant_id, -v_delta, 'order_amended', _order_id,
        'Order amended: ' || left(btrim(_reason), 200), _allow_backorder
      );
    END IF;
  END LOOP;

  DELETE FROM public.order_items WHERE order_id = _order_id;
  INSERT INTO public.order_items (
    order_id, product_id, variant_id, name_snapshot, size_snapshot, color_snapshot,
    sku_snapshot, image_snapshot, price_snapshot, qty, custom_design_url,
    custom_design_file_path, custom_design_nobg_path
  )
  SELECT _order_id, product_id, variant_id, name_snapshot, size_snapshot, color_snapshot,
    sku_snapshot, image_snapshot, price_bdt, qty, custom_design_url,
    custom_design_file_path, custom_design_nobg_path
  FROM pg_temp.amend_lines;

  UPDATE public.orders SET
    subtotal_bdt = v_subtotal,
    delivery_fee_bdt = _delivery_fee_bdt,
    discount_bdt = _discount_bdt,
    total_bdt = v_total
  WHERE id = _order_id;

  SELECT jsonb_agg(jsonb_build_object(
    'variant_id', al.variant_id, 'name', al.name_snapshot, 'size', al.size_snapshot,
    'color', al.color_snapshot, 'qty', al.qty, 'price_bdt', al.price_bdt
  ) ORDER BY al.name_snapshot, al.size_snapshot)
  INTO v_after_items FROM pg_temp.amend_lines al;

  INSERT INTO public.order_timeline_events (order_id, event_type, title, note, created_by, metadata)
  VALUES (
    _order_id, 'order_amended', 'Order amended', btrim(_reason), _actor_user_id,
    jsonb_build_object(
      'before_total_bdt', v_order.total_bdt, 'after_total_bdt', v_total,
      'before_items', v_before_items, 'after_items', v_after_items,
      'delivery_fee_bdt', _delivery_fee_bdt, 'discount_bdt', _discount_bdt,
      'customer_contact_confirmed', true
    )
  );

  RETURN jsonb_build_object(
    'order_id', _order_id, 'order_number', v_order.order_number,
    'before_total_bdt', v_order.total_bdt, 'after_total_bdt', v_total,
    'subtotal_bdt', v_subtotal, 'delivery_fee_bdt', _delivery_fee_bdt,
    'discount_bdt', _discount_bdt, 'before_items', v_before_items,
    'after_items', v_after_items, 'user_id', v_order.user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_amend_order(uuid, jsonb, integer, integer, text, uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_amend_order(uuid, jsonb, integer, integer, text, uuid, boolean) TO service_role;

INSERT INTO public.version_logs (
  version, title, release_date, category, author, impact_level, summary, changes, affected_routes, sort_index
) VALUES (
  'v1.8.0', 'Controlled Order Amendments', '2026-09-11', 'Admin Operations',
  'Mahathir Alif (Builder & Owner)', 'Feature Update',
  'Authorized staff can safely amend customer order items and financial values after confirming the change with the customer.',
  '[{"type":"added","text":"Controlled item, quantity, variant, price, delivery-fee, and discount amendments from Admin order details."},{"type":"added","text":"Required customer-contact confirmation, amendment reason, customer timeline event, and in-app account notification."},{"type":"improved","text":"Atomic inventory reconciliation, total recalculation, invoice refresh, and before/after audit records."}]'::jsonb,
  ARRAY['/admin/orders/$id', '/order/$id', '/order/$id/invoice'],
  1800
)
ON CONFLICT (version) DO NOTHING;