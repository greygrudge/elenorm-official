/**
 * Server functions for products: list, get by slug, admin create/update/delete, variant stock changes.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

export type ProductListItem = {
  id: string;
  slug: string;
  name: string;
  category: string | null;
  price_bdt: number;
  compare_at_price_bdt: number | null;
  sale_active: boolean;
  discount_percent: number | null;
  featured: boolean;
  image: string | null;
  sizes_in_stock: string[];
  colors_in_stock: string[];
  created_at: string;
  rating_avg: number;
  rating_count: number;
};

export type ProductDetail = ProductListItem & {
  description: string;
  images: string[];
  variants: { id: string; size: string; stock: number; color: string }[];
  allows_custom_design: boolean;
  /** Catalogue attributes surfaced by the PDP specifications table. */
  sku: string | null;
  barcode: string | null;
  weight_g: number | null;
  returnable: boolean;
  backorder: boolean;
};

function computeSale(p: {
  price_bdt: number;
  compare_at_price_bdt: number | null;
  sale_starts_at: string | null;
  sale_ends_at: string | null;
}) {
  const now = Date.now();
  let active = !!(p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt);
  if (active && p.sale_starts_at && new Date(p.sale_starts_at).getTime() > now) active = false;
  if (active && p.sale_ends_at && new Date(p.sale_ends_at).getTime() < now) active = false;
  const pct =
    active && p.compare_at_price_bdt
      ? Math.round(((p.compare_at_price_bdt - p.price_bdt) / p.compare_at_price_bdt) * 100)
      : null;
  return {
    sale_active: active,
    discount_percent: pct,
    compare_at_price_bdt: active ? p.compare_at_price_bdt : null,
  };
}

// Columns needed to hydrate a ProductListItem via hydrateProductRow.
export const PRODUCT_LIST_SELECT =
  "id, slug, name, category, price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at, featured, created_at, product_images(url, sort_order), product_variants(size, color, stock)";

const SIZE_ORDER = ["S", "M", "L", "XL", "XXL"];

export function hydrateProductRow(
  p: any,
  ratings?: Map<string, { avg: number; count: number }>,
): ProductListItem {
  const imgs = (p.product_images ?? []).sort((a: any, b: any) => a.sort_order - b.sort_order);
  const sale = computeSale(p);
  const inStock = (p.product_variants ?? []).filter((v: any) => v.stock > 0);
  const sizes = Array.from(new Set(inStock.map((v: any) => v.size as string))).sort(
    (a: any, b: any) => {
      const ia = SIZE_ORDER.indexOf(a);
      const ib = SIZE_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    },
  );
  const colors = Array.from(
    new Set(inStock.map((v: any) => (v.color ?? "") as string).filter((c: string) => c !== "")),
  );
  const r = ratings?.get(p.id);
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: p.category ?? null,
    price_bdt: p.price_bdt,
    compare_at_price_bdt: sale.compare_at_price_bdt,
    sale_active: sale.sale_active,
    discount_percent: sale.discount_percent,
    featured: !!p.featured,
    image: imgs[0]?.url ?? null,
    sizes_in_stock: sizes as string[],
    colors_in_stock: colors as string[],
    created_at: p.created_at ?? new Date().toISOString(),
    rating_avg: r?.avg ?? 0,
    rating_count: r?.count ?? 0,
  };
}

export async function fetchRatingsMap(sb: any, productIds: string[]) {
  const map = new Map<string, { avg: number; count: number }>();
  if (productIds.length === 0) return map;
  const { data, error } = await sb
    .from("reviews_public")
    .select("product_id, rating")
    .in("product_id", productIds);
  if (error || !data) return map;
  const agg = new Map<string, { sum: number; count: number }>();
  for (const r of data as any[]) {
    const cur = agg.get(r.product_id) ?? { sum: 0, count: 0 };
    cur.sum += r.rating;
    cur.count += 1;
    agg.set(r.product_id, cur);
  }
  for (const [id, v] of agg) {
    map.set(id, { avg: Math.round((v.sum / v.count) * 10) / 10, count: v.count });
  }
  return map;
}

export const listProducts = createServerFn({ method: "GET" }).handler(
  async (): Promise<ProductListItem[]> => {
    const sb = publicClient();
    const { data, error } = await sb
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .eq("active", true)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    const ratings = await fetchRatingsMap(
      sb,
      rows.map((p: any) => p.id),
    );
    return rows.map((p: any) => hydrateProductRow(p, ratings));
  },
);

export type CatalogSort = "newest" | "price-asc" | "price-desc" | "featured";

export interface CatalogPageInput {
  page?: number;
  pageSize?: number;
  category?: string;
  search?: string;
  sort?: CatalogSort;
  minPrice?: number;
  maxPrice?: number;
}

export interface CatalogPageResult {
  items: ProductListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function parseCatalogPageInput(
  raw: unknown,
): Required<Pick<CatalogPageInput, "page" | "pageSize" | "sort">> &
  Omit<CatalogPageInput, "page" | "pageSize" | "sort"> {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rawPage = Number(input.page);
  const rawPageSize = Number(input.pageSize);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize >= 1 ? Math.min(Math.floor(rawPageSize), 100) : 24;
  const sortRaw = input.sort;
  const sort: CatalogSort =
    sortRaw === "price-asc" || sortRaw === "price-desc" || sortRaw === "featured"
      ? sortRaw
      : "newest";
  const category =
    typeof input.category === "string" && input.category.trim() && input.category !== "all"
      ? input.category.trim().slice(0, 80)
      : undefined;
  const search =
    typeof input.search === "string" && input.search.trim()
      ? input.search.trim().slice(0, 120)
      : undefined;
  const minPrice =
    typeof input.minPrice === "number" && Number.isFinite(input.minPrice) && input.minPrice >= 0
      ? Math.floor(input.minPrice)
      : undefined;
  const maxPrice =
    typeof input.maxPrice === "number" && Number.isFinite(input.maxPrice) && input.maxPrice >= 0
      ? Math.floor(input.maxPrice)
      : undefined;
  return { page, pageSize, sort, category, search, minPrice, maxPrice };
}

/**
 * SQL-filtered and range-paginated catalog query backed by active product
 * indexes, ready for stores exceeding 500 SKUs without shipping full catalogs.
 */
export const queryCatalogPage = createServerFn({ method: "GET" })
  .validator(parseCatalogPageInput)
  .handler(async ({ data }): Promise<CatalogPageResult> => {
    const sb = publicClient();
    let q = sb.from("products").select(PRODUCT_LIST_SELECT, { count: "exact" }).eq("active", true);

    if (data.category) q = q.eq("category", data.category);
    if (typeof data.minPrice === "number") q = q.gte("price_bdt", data.minPrice);
    if (typeof data.maxPrice === "number") q = q.lte("price_bdt", data.maxPrice);
    if (data.search) {
      const safe = data.search.replace(/[%_\\,()]/g, "").trim();
      if (safe) {
        q = q.or(`name.ilike.%${safe}%,category.ilike.%${safe}%,slug.ilike.%${safe}%`);
      }
    }

    if (data.sort === "price-asc") q = q.order("price_bdt", { ascending: true });
    else if (data.sort === "price-desc") q = q.order("price_bdt", { ascending: false });
    else if (data.sort === "featured") {
      q = q.order("featured", { ascending: false }).order("created_at", { ascending: false });
    } else q = q.order("created_at", { ascending: false });

    const from = (data.page - 1) * data.pageSize;
    const to = from + data.pageSize - 1;
    const { data: rowsData, error, count } = await q.range(from, to);
    if (error) throw new Error(error.message);

    const rows = rowsData ?? [];
    const ratings = await fetchRatingsMap(
      sb,
      rows.map((p: { id: string }) => p.id),
    );
    const total = count ?? rows.length;
    return {
      items: rows.map((p: unknown) => hydrateProductRow(p, ratings)),
      total,
      page: data.page,
      pageSize: data.pageSize,
      totalPages: Math.max(1, Math.ceil(total / data.pageSize)),
    };
  });

export const listFeaturedProducts = createServerFn({ method: "GET" }).handler(
  async (): Promise<ProductListItem[]> => {
    const sb = publicClient();
    const { data: featuredRows, error } = await sb
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .eq("active", true)
      .eq("featured", true)
      .order("created_at", { ascending: false })
      .limit(4);
    if (error) throw new Error(error.message);
    let rows = featuredRows ?? [];
    if (rows.length === 0) {
      const { data: fallbackRows, error: fallbackErr } = await sb
        .from("products")
        .select(PRODUCT_LIST_SELECT)
        .eq("active", true)
        .order("created_at", { ascending: false })
        .limit(4);
      if (fallbackErr) throw new Error(fallbackErr.message);
      rows = fallbackRows ?? [];
    }
    const ratings = await fetchRatingsMap(
      sb,
      rows.map((p: any) => p.id),
    );
    return rows.map((p: any) => hydrateProductRow(p, ratings));
  },
);

export const getProductBySlug = createServerFn({ method: "GET" })
  .validator((data: { slug: string }) => data)
  .handler(async ({ data }): Promise<ProductDetail | null> => {
    const sb = publicClient();
    const { data: row, error } = await sb
      .from("products")
      .select(
        "id, slug, name, description, category, price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at, featured, active, created_at, allows_custom_design, sku, barcode, weight_g, returnable, backorder, product_images(url, sort_order), product_variants(id, size, stock, color)",
      )

      .eq("slug", data.slug)
      .eq("active", true)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return null;
    const sortedImgs = (row.product_images ?? [])
      .slice()
      .sort((a: any, b: any) => a.sort_order - b.sort_order);
    const images = sortedImgs.map((i: any) => i.url);
    const sizeOrder = ["S", "M", "L", "XL", "XXL"];
    const variants = (row.product_variants ?? [])
      .map((v) => ({
        id: v.id,
        size: v.size as string,
        stock: v.stock,
        color: (v.color ?? "") as string,
      }))
      .sort((a, b) => {
        const ia = sizeOrder.indexOf(a.size);
        const ib = sizeOrder.indexOf(b.size);
        const s = (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        if (s !== 0) return s;
        return a.color.localeCompare(b.color);
      });
    const sale = computeSale(row as any);
    const inStock = variants.filter((v) => v.stock > 0);
    const sizesInStock = Array.from(new Set(inStock.map((v) => v.size)));
    const colorsInStock = Array.from(new Set(inStock.map((v) => v.color).filter((c) => c !== "")));
    const ratings = await fetchRatingsMap(sb, [row.id]);
    const rr = ratings.get(row.id);
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      category: (row as any).category ?? null,
      description: row.description,
      price_bdt: row.price_bdt,
      compare_at_price_bdt: sale.compare_at_price_bdt,
      sale_active: sale.sale_active,
      discount_percent: sale.discount_percent,
      featured: row.featured,
      image: images[0] ?? null,
      sizes_in_stock: sizesInStock,
      colors_in_stock: colorsInStock,
      created_at: (row as any).created_at ?? new Date().toISOString(),
      rating_avg: rr?.avg ?? 0,
      rating_count: rr?.count ?? 0,
      images,
      variants,
      allows_custom_design: !!(row as any).allows_custom_design,
      sku: ((row as any).sku ?? null) as string | null,
      barcode: ((row as any).barcode ?? null) as string | null,
      weight_g: ((row as any).weight_g ?? null) as number | null,
      returnable: (row as any).returnable !== false,
      backorder: !!(row as any).backorder,
    };
  });

/**
 * Cart upsells — real catalogue-driven recommendations for the cart page.
 *
 * Ranking (deterministic, no ML): products that share a category with something
 * already in the bag rank first, then bestsellers by rating, then newest. Items
 * already in the cart and anything with zero sellable stock are excluded.
 */
export const listCartUpsells = createServerFn({ method: "POST" })
  .validator((data: { productIds?: string[]; categories?: string[]; limit?: number }) => data)
  .handler(async ({ data }): Promise<ProductListItem[]> => {
    const inCart = new Set((data.productIds ?? []).filter(Boolean));
    const cats = new Set((data.categories ?? []).filter(Boolean));
    const limit = Math.max(1, Math.min(8, data.limit ?? 4));
    const sb = publicClient();
    const { data: rows, error } = await sb
      .from("products")
      .select(PRODUCT_LIST_SELECT)
      .eq("active", true)
      .order("created_at", { ascending: false })
      .limit(60);
    if (error) throw new Error(error.message);
    const ratings = await fetchRatingsMap(
      sb,
      (rows ?? []).map((p: any) => p.id),
    );
    const items = (rows ?? [])
      .map((p: any) => hydrateProductRow(p, ratings))
      .filter((p) => !inCart.has(p.id) && p.sizes_in_stock.length > 0);
    items.sort((a, b) => {
      const ca = a.category && cats.has(a.category) ? 1 : 0;
      const cb = b.category && cats.has(b.category) ? 1 : 0;
      if (ca !== cb) return cb - ca;
      const fa = a.featured ? 1 : 0;
      const fb = b.featured ? 1 : 0;
      if (fa !== fb) return fb - fa;
      if (b.rating_avg !== a.rating_avg) return b.rating_avg - a.rating_avg;
      return b.created_at.localeCompare(a.created_at);
    });
    return items.slice(0, limit);
  });
