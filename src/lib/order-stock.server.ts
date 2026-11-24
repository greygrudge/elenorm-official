/**
 * Server-only inventory reconciliation for orders.
 *
 * Checkout decrements stock at order creation. Everything afterwards
 * (cancelling, un-cancelling) has to keep `product_variants.stock` in sync,
 * otherwise cancelled orders permanently leak inventory.
 *
 * Every movement goes through the audited `adjust_variant_stock` RPC so the
 * `stock_movements` ledger stays the single source of truth. That ledger is
 * also what makes these operations idempotent: before releasing or re-holding
 * an order's stock we check whether the matching movement rows already exist,
 * so a double-click or a retried request can never double-count.
 */

export const REASON_ORDER = "order";
export const REASON_MANUAL_ORDER = "manual_order";
export const REASON_RELEASE = "order_cancelled";
export const REASON_REHOLD = "order_reinstated";
export const REASON_AMENDED = "order_amended";

type Admin = (typeof import("@/integrations/supabase/client.server"))["supabaseAdmin"];

async function getAdmin(): Promise<Admin> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/** Net quantity currently held out of stock for this order, per variant. */
async function heldByVariant(orderId: string): Promise<Map<string, number>> {
  const supabaseAdmin = await getAdmin();
  const { data } = await supabaseAdmin
    .from("stock_movements")
    .select("variant_id, delta, reason")
    .eq("order_id", orderId)
    .in("reason", [
      REASON_ORDER,
      REASON_MANUAL_ORDER,
      REASON_RELEASE,
      REASON_REHOLD,
      REASON_AMENDED,
    ]);
  const held = new Map<string, number>();
  for (const row of data ?? []) {
    if (!row.variant_id) continue;
    // A hold is a negative delta; a release is positive. Net negative means
    // the order is still holding that many units.
    held.set(row.variant_id, (held.get(row.variant_id) ?? 0) - (row.delta ?? 0));
  }
  for (const [k, v] of held) if (v <= 0) held.delete(k);
  return held;
}

/**
 * Give an order's units back to inventory. Safe to call repeatedly — units
 * already released are skipped.
 */
export async function releaseOrderStock(orderId: string, note?: string): Promise<number> {
  const supabaseAdmin = await getAdmin();
  const held = await heldByVariant(orderId);
  let restored = 0;
  for (const [variantId, qty] of held) {
    const { error } = await supabaseAdmin.rpc("adjust_variant_stock", {
      _variant_id: variantId,
      _delta: qty,
      _reason: REASON_RELEASE,
      _order_id: orderId,
      _note: note ?? undefined,
      _allow_backorder: true,
    });
    if (error) {
      console.warn("[order-stock] release failed", variantId, error.message);
      continue;
    }
    restored += qty;
  }
  return restored;
}

/**
 * Re-hold stock for an order that was cancelled and then moved back into an
 * active status. Backorder is allowed so an admin can always reinstate an
 * order even if the units have since been sold — stock can go negative and
 * shows up as a restocking alert rather than silently failing.
 */
export async function reholdOrderStock(orderId: string, note?: string): Promise<number> {
  const supabaseAdmin = await getAdmin();
  const held = await heldByVariant(orderId);
  const { data: items } = await supabaseAdmin
    .from("order_items")
    .select("variant_id, qty")
    .eq("order_id", orderId);
  let taken = 0;
  for (const item of items ?? []) {
    if (!item.variant_id) continue;
    const outstanding = (item.qty ?? 0) - (held.get(item.variant_id) ?? 0);
    if (outstanding <= 0) continue;
    const { error } = await supabaseAdmin.rpc("adjust_variant_stock", {
      _variant_id: item.variant_id,
      _delta: -outstanding,
      _reason: REASON_REHOLD,
      _order_id: orderId,
      _note: note ?? undefined,
      _allow_backorder: true,
    });
    if (error) {
      console.warn("[order-stock] re-hold failed", item.variant_id, error.message);
      continue;
    }
    taken += outstanding;
  }
  return taken;
}

/**
 * Keep inventory consistent with an order status transition.
 * Cancelling frees the units; leaving `cancelled` takes them back.
 */
export async function syncStockForStatusChange(
  orderId: string,
  before: string | null | undefined,
  after: string | null | undefined,
  orderNumber?: string | null,
): Promise<void> {
  const from = (before ?? "").toLowerCase();
  const to = (after ?? "").toLowerCase();
  if (from === to) return;
  try {
    if (to === "cancelled") {
      await releaseOrderStock(orderId, orderNumber ? `cancelled ${orderNumber}` : "cancelled");
    } else if (from === "cancelled") {
      await reholdOrderStock(orderId, orderNumber ? `reinstated ${orderNumber}` : "reinstated");
    }
  } catch (e) {
    // Never block the status update itself; the ledger keeps this recoverable.
    console.warn("[order-stock] sync failed:", (e as Error).message);
  }
}
