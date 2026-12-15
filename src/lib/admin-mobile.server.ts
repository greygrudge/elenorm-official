/**
 * Server-only data access for the Mobile Admin Experience v2.
 *
 * Reuses the same RBAC gate (`has_area_access`) and tables as the desktop
 * admin; adds server-side pagination, filtering and search so phone lists stay
 * fast at any catalogue size.
 */

type AnyClient = any;

async function assertArea(
  supabase: AnyClient,
  userId: string,
  area: string,
  mode: "read" | "write" = "read",
) {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: area,
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

import { safeOrTerm } from "./postgrest";

export type MobileOrdersInput = {
  cursor: number;
  limit: number;
  q: string;
  status: string;
  payment_status: string;
  courier: string;
  channel: string;
  city: string;
  date_from: string;
  date_to: string;
  min_amount: number | null;
  max_amount: number | null;
  sort: "newest" | "oldest" | "amount_desc" | "amount_asc";
};

export async function listMobileOrders(
  supabase: AnyClient,
  userId: string,
  input: MobileOrdersInput,
) {
  await assertArea(supabase, userId, "orders", "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  let q = supabaseAdmin
    .from("orders")
    .select(
      "id, order_number, customer_name, email, phone, area, city, district, address, total_bdt, status, payment_method, payment_status, created_at, courier, notes, customer_notes, internal_notes, pathao_consignment_id, pathao_status, pathao_city_name, pathao_zone_name, user_id, order_items(qty, name_snapshot, size_snapshot)",
      { count: "exact" },
    );

  if (input.status !== "all") q = q.eq("status", input.status as any);
  if (input.payment_status !== "all") q = q.eq("payment_status", input.payment_status as any);
  if (input.courier !== "all") q = q.eq("courier", input.courier);
  if (input.city !== "all") q = q.eq("city", input.city);
  if (input.channel === "online") q = q.not("user_id", "is", null);
  if (input.channel === "guest") q = q.is("user_id", null);
  if (input.date_from) q = q.gte("created_at", new Date(input.date_from).toISOString());
  if (input.date_to) {
    const to = new Date(input.date_to);
    to.setHours(23, 59, 59, 999);
    q = q.lte("created_at", to.toISOString());
  }
  if (input.min_amount != null) q = q.gte("total_bdt", input.min_amount);
  if (input.max_amount != null) q = q.lte("total_bdt", input.max_amount);
  if (input.q) {
    const term = safeOrTerm(input.q);
    if (term) {
      const like = `%${term}%`;
      q = q.or(
        `order_number.ilike.${like},customer_name.ilike.${like},phone.ilike.${like},email.ilike.${like}`,
      );
    }
  }

  switch (input.sort) {
    case "oldest":
      q = q.order("created_at", { ascending: true });
      break;
    case "amount_desc":
      q = q.order("total_bdt", { ascending: false });
      break;
    case "amount_asc":
      q = q.order("total_bdt", { ascending: true });
      break;
    default:
      q = q.order("created_at", { ascending: false });
  }

  const from = input.cursor;
  const to = input.cursor + input.limit - 1;
  const { data, error, count } = await q.range(from, to);
  if (error) throw new Error(error.message);

  const rows = (data ?? []).map((o: any) => {
    const items = o.order_items ?? [];
    return {
      id: o.id,
      order_number: o.order_number,
      customer_name: o.customer_name,
      email: o.email,
      phone: o.phone,
      area: o.area,
      city: o.city ?? o.pathao_city_name ?? o.district ?? null,
      zone: o.pathao_zone_name ?? null,
      address: o.address,
      total_bdt: o.total_bdt,
      status: o.status,
      payment_method: o.payment_method,
      payment_status: o.payment_status,
      created_at: o.created_at,
      courier: o.courier ?? null,
      pathao_consignment_id: o.pathao_consignment_id ?? null,
      pathao_status: o.pathao_status ?? null,
      registered: !!o.user_id,
      has_notes: !!(o.notes || o.customer_notes || o.internal_notes),
      line_count: items.length,
      item_count: items.reduce((s: number, i: any) => s + (i.qty ?? 0), 0),
      item_labels: items
        .slice(0, 3)
        .map((i: any) => [i.name_snapshot, i.size_snapshot].filter(Boolean).join(" · ")),
    };
  });

  const nextCursor = input.cursor + rows.length;
  return {
    rows,
    total: count ?? rows.length,
    nextCursor,
    hasMore: (count ?? 0) > nextCursor,
  };
}

export type MobileProductsInput = {
  cursor: number;
  limit: number;
  q: string;
  category: string;
  status: "all" | "active" | "hidden" | "featured" | "sale" | "low" | "out";
  min_price: number | null;
  max_price: number | null;
  sort: "newest" | "name" | "price_asc" | "price_desc" | "stock_asc";
};

export async function listMobileProducts(
  supabase: AnyClient,
  userId: string,
  input: MobileProductsInput,
) {
  await assertArea(supabase, userId, "products", "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  // Stock-derived filters/sorts need the variant rollup, which Postgrest cannot
  // filter on directly, so those modes page over an in-memory rollup instead.
  const stockMode = input.status === "low" || input.status === "out" || input.sort === "stock_asc";

  let q = supabaseAdmin
    .from("products")
    .select(
      "id, slug, name, category, price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at, featured, active, seo_title, seo_description, updated_at, created_at, product_images(url, sort_order), product_variants(size, color, stock, sku)",
      { count: "exact" },
    );

  if (input.category !== "all") q = q.eq("category", input.category);
  if (input.status === "active") q = q.eq("active", true);
  if (input.status === "hidden") q = q.eq("active", false);
  if (input.status === "featured") q = q.eq("featured", true);
  if (input.min_price != null) q = q.gte("price_bdt", input.min_price);
  if (input.max_price != null) q = q.lte("price_bdt", input.max_price);
  if (input.q) {
    const term = safeOrTerm(input.q);
    if (term) {
      const like = `%${term}%`;
      q = q.or(`name.ilike.${like},slug.ilike.${like},category.ilike.${like}`);
    }
  }

  switch (input.sort) {
    case "name":
      q = q.order("name", { ascending: true });
      break;
    case "price_asc":
      q = q.order("price_bdt", { ascending: true });
      break;
    case "price_desc":
      q = q.order("price_bdt", { ascending: false });
      break;
    default:
      q = q.order("created_at", { ascending: false });
  }

  if (!stockMode && input.status !== "sale") {
    q = q.range(input.cursor, input.cursor + input.limit - 1);
  } else {
    // Bounded scan for derived modes — the storefront catalogue is far below
    // this ceiling, and the client still pages through the shaped result.
    q = q.range(0, 1999);
  }

  const { data, error, count } = await q;
  if (error) throw new Error(error.message);

  const now = Date.now();
  let shaped = (data ?? []).map((p: any) => {
    const variants = (p.product_variants ?? []) as any[];
    const totalStock = variants.reduce((s, v) => s + (v.stock ?? 0), 0);
    const images = (p.product_images ?? [])
      .slice()
      .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    let saleStatus: "none" | "active" | "scheduled" | "expired" = "none";
    if (p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt) {
      const s = p.sale_starts_at ? new Date(p.sale_starts_at).getTime() : null;
      const e = p.sale_ends_at ? new Date(p.sale_ends_at).getTime() : null;
      if (s && s > now) saleStatus = "scheduled";
      else if (e && e < now) saleStatus = "expired";
      else saleStatus = "active";
    }
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      category: p.category,
      price_bdt: p.price_bdt,
      compare_at_price_bdt: p.compare_at_price_bdt,
      featured: !!p.featured,
      active: !!p.active,
      updated_at: p.updated_at ?? p.created_at,
      thumbnail: images[0]?.url ?? null,
      image_count: images.length,
      sku: variants.find((v) => v.sku)?.sku ?? null,
      variants: variants.map((v) => ({
        size: v.size,
        color: v.color,
        stock: v.stock,
        sku: v.sku,
      })),
      variant_count: variants.length,
      totalStock,
      saleStatus,
      discountPct:
        p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt
          ? Math.round(((p.compare_at_price_bdt - p.price_bdt) / p.compare_at_price_bdt) * 100)
          : null,
      seo_ready: !!(p.seo_title && p.seo_description),
    };
  });

  let total = count ?? shaped.length;
  if (stockMode || input.status === "sale") {
    if (input.status === "low")
      shaped = shaped.filter((p) => p.totalStock > 0 && p.totalStock <= 5);
    if (input.status === "out") shaped = shaped.filter((p) => p.totalStock <= 0);
    if (input.status === "sale") shaped = shaped.filter((p) => p.saleStatus === "active");
    if (input.sort === "stock_asc") shaped.sort((a, b) => a.totalStock - b.totalStock);
    total = shaped.length;
    shaped = shaped.slice(input.cursor, input.cursor + input.limit);
  }

  const nextCursor = input.cursor + shaped.length;
  return { rows: shaped, total, nextCursor, hasMore: total > nextCursor };
}

export async function mobileFacets(supabase: AnyClient, userId: string) {
  await assertArea(supabase, userId, "dashboard", "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [orders, products] = await Promise.all([
    supabaseAdmin
      .from("orders")
      .select("city, district, courier")
      .order("created_at", { ascending: false })
      .limit(1000),
    supabaseAdmin.from("products").select("category").limit(2000),
  ]);
  const cities = new Set<string>();
  const couriers = new Set<string>();
  for (const o of (orders.data ?? []) as any[]) {
    const c = (o.city || o.district || "").trim();
    if (c) cities.add(c);
    if (o.courier) couriers.add(String(o.courier));
  }
  const categories = new Set<string>();
  for (const p of (products.data ?? []) as any[]) {
    const c = (p.category ?? "").trim();
    if (c) categories.add(c);
  }
  return {
    cities: [...cities].sort((a, b) => a.localeCompare(b)).slice(0, 60),
    couriers: [...couriers].sort(),
    categories: [...categories].sort((a, b) => a.localeCompare(b)),
  };
}
