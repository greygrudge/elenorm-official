/**
 * Helper that builds a WhatsApp deep link (wa.me/...) with a prefilled message.
 *
 * Shared TypeScript module.
 */
// Small shared helpers for WhatsApp deep-linking.

export function whatsappHref(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  const digits = v.replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  return `https://wa.me/${digits}`;
}

// Returns the wa.me chat URL with a pre-filled text body. When no destination
// is configured we fall back to wa.me/? which opens WhatsApp's contact picker.
export function whatsappShareUrl(destination: string | null | undefined, text: string): string {
  const base = whatsappHref(destination) ?? "https://wa.me/";
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}text=${encodeURIComponent(text)}`;
}

type OrderForShare = {
  order_number: string;
  created_at: string;
  customer_name: string;
  phone: string;
  email?: string | null;
  address: string;
  area?: string | null;
  district?: string | null;
  postal_code?: string | null;
  pathao_city_name?: string | null;
  pathao_zone_name?: string | null;
  pathao_area_name?: string | null;
  subtotal_bdt: number;
  discount_bdt?: number | null;
  delivery_fee_bdt: number;
  total_bdt: number;
  payment_method?: string | null;
  payment_status?: string | null;
  transaction_number?: string | null;
  customer_notes?: string | null;
  promo_snapshot?: { code?: string | null } | null;
  order_items?: Array<{
    name_snapshot: string;
    size_snapshot?: string | null;
    color_snapshot?: string | null;
    qty: number;
    price_snapshot: number;
    custom_design_url?: string | null;
    custom_design_file_path?: string | null;
  }>;
};

function bdt(n: number): string {
  return `৳${Math.round(n).toLocaleString("en-BD")}`;
}

export function formatOrderForWhatsapp(order: OrderForShare): string {
  const lines: string[] = [];
  lines.push(`*Order ${order.order_number}*`);
  lines.push(new Date(order.created_at).toLocaleString("en-BD"));
  lines.push("");

  lines.push("*Customer*");
  lines.push(order.customer_name);
  lines.push(order.phone);
  if (order.email) lines.push(order.email);
  lines.push("");

  lines.push("*Delivery*");
  lines.push(order.address);
  const geo = [order.pathao_city_name, order.pathao_zone_name, order.pathao_area_name]
    .filter(Boolean)
    .join(" · ");
  if (geo) lines.push(geo);
  const meta = [
    order.area === "dhaka" ? "Inside Dhaka" : order.area === "outside" ? "Outside Dhaka" : null,
    order.district,
    order.postal_code,
  ]
    .filter(Boolean)
    .join(" · ");
  if (meta) lines.push(meta);
  lines.push("");

  lines.push("*Items*");
  for (const it of order.order_items ?? []) {
    const variant = [it.size_snapshot, it.color_snapshot].filter(Boolean).join(" / ");
    const custom = it.custom_design_url || it.custom_design_file_path ? " [CUSTOM]" : "";
    lines.push(
      `• ${it.name_snapshot}${variant ? ` (${variant})` : ""} × ${it.qty} — ${bdt(
        it.price_snapshot * it.qty,
      )}${custom}`,
    );
    if (it.custom_design_url) lines.push(`   design: ${it.custom_design_url}`);
  }
  lines.push("");

  lines.push("*Totals*");
  lines.push(`Subtotal: ${bdt(order.subtotal_bdt)}`);
  if ((order.discount_bdt ?? 0) > 0) {
    const code = order.promo_snapshot?.code ? ` (${order.promo_snapshot.code})` : "";
    lines.push(`Discount${code}: −${bdt(order.discount_bdt!)}`);
  }
  lines.push(`Delivery: ${bdt(order.delivery_fee_bdt)}`);
  lines.push(`*Total: ${bdt(order.total_bdt)}*`);
  lines.push("");

  lines.push(
    `Payment: ${(order.payment_method ?? "cod").toUpperCase()} — ${order.payment_status ?? "pending"}`,
  );
  if (order.transaction_number) lines.push(`Txn: ${order.transaction_number}`);
  if (order.customer_notes) {
    lines.push("");
    lines.push("*Customer note*");
    lines.push(order.customer_notes);
  }

  return lines.join("\n");
}
