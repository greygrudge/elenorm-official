/**
 * Customer history preservation.
 *
 * The admin Customers tab is aggregated from the `orders` table. When an order
 * is deleted the customer would vanish along with it, so every deletion first
 * writes an immutable snapshot into `deleted_order_archive` and makes sure a
 * `customer_profiles` row exists for that email. The Customers tab merges the
 * archive back in, keeping names, contacts, spend and order counts intact.
 *
 * Server-only module.
 */

export type ArchivableOrder = {
  id: string;
  order_number?: string | null;
  customer_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  district?: string | null;
  total_bdt?: number | null;
  status?: string | null;
  payment_status?: string | null;
  payment_method?: string | null;
  user_id?: string | null;
  ip_address?: string | null;
  city?: string | null;
  country?: string | null;
  device_fingerprint?: string | null;
  risk_score?: number | null;
  risk_level?: string | null;
  created_at?: string | null;
  order_items?: { qty: number }[] | null;
};

export async function archiveOrderForCustomerHistory(
  order: ArchivableOrder,
  deletedBy: string | null,
): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const itemsQty = (order.order_items ?? []).reduce((s, i) => s + (i?.qty ?? 0), 0);

    const { error } = await supabaseAdmin.from("deleted_order_archive").insert({
      order_id: order.id,
      order_number: order.order_number ?? null,
      email: order.email ?? null,
      phone: order.phone ?? null,
      customer_name: order.customer_name ?? null,
      address: order.address ?? null,
      district: order.district ?? null,
      total_bdt: order.total_bdt ?? 0,
      items_qty: itemsQty,
      status: order.status ?? null,
      payment_status: order.payment_status ?? null,
      payment_method: order.payment_method ?? null,
      user_id: order.user_id ?? null,
      ip_address: order.ip_address ?? null,
      city: order.city ?? null,
      country: order.country ?? null,
      device_fingerprint: order.device_fingerprint ?? null,
      risk_score: order.risk_score ?? null,
      risk_level: order.risk_level ?? null,
      order_created_at: order.created_at ?? null,
      deleted_by: deletedBy,
    });
    if (error) throw new Error(error.message);

    // Keep a durable profile row so notes/tags survive too.
    const email = (order.email ?? "").trim().toLowerCase();
    if (email) {
      const { data: existing } = await supabaseAdmin
        .from("customer_profiles")
        .select("email, display_name, phone")
        .eq("email", email)
        .maybeSingle();
      if (!existing) {
        await supabaseAdmin.from("customer_profiles").insert({
          email,
          display_name: order.customer_name ?? null,
          phone: order.phone ?? null,
        });
      }
    }
  } catch (e) {
    // Never block the deletion itself — but make the failure visible in logs.
    console.warn("[customer-archive] snapshot failed:", (e as Error).message);
  }
}
