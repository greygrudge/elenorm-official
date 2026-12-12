/**
 * Shared inventory availability, canonical size ordering, and stock-display helpers.
 *
 * Shared TypeScript module (client + server + tests).
 */

export const SIZE_ORDER = ["S", "M", "L", "XL", "XXL"] as const;

export type VariantLike = {
  size: string;
  stock: number;
  color?: string | null;
};

export type InventoryProductLike = {
  variants?: VariantLike[];
  sizes_in_stock?: string[];
  backorder?: boolean | null;
};

/**
 * Sorts sizes in canonical apparel sequence (S, M, L, XL, XXL), placing any custom size afterward.
 */
export function sortCanonicalSizes(sizes: Iterable<string>): string[] {
  const unique = Array.from(
    new Set(Array.from(sizes, (s) => (s ?? "").trim()).filter(Boolean)),
  );
  return unique.sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(a.toUpperCase() as (typeof SIZE_ORDER)[number]);
    const ib = SIZE_ORDER.indexOf(b.toUpperCase() as (typeof SIZE_ORDER)[number]);
    if (ia !== -1 || ib !== -1) {
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    }
    return a.localeCompare(b);
  });
}

/**
 * Single source of truth for purchasable sizes across product cards, PDP, QuickView, and shop filters.
 * Returns only sizes with `stock > 0` (or all configured sizes when `backorder` is enabled).
 */
export function getAvailableSizes(
  product: InventoryProductLike,
  color?: string | null,
): string[] {
  if (Array.isArray(product.variants)) {
    const allowBackorder = product.backorder === true;
    const filtered = product.variants.filter((v) => {
      if (!allowBackorder && !(v.stock > 0)) return false;
      if (color) return (v.color ?? "") === color;
      return true;
    });
    return sortCanonicalSizes(filtered.map((v) => v.size));
  }
  return sortCanonicalSizes(product.sizes_in_stock ?? []);
}

export function isProductSoldOut(product: InventoryProductLike): boolean {
  if (product.backorder === true) return false;
  return getAvailableSizes(product).length === 0;
}

export type StockDisplayStatus = {
  state: "in_stock" | "low_stock" | "out_of_stock" | "backorder";
  label: string;
};

/**
 * Formats variant stock status without exposing exact inventory quantities above the low-stock threshold.
 */
export function formatStockStatus(
  stock: number,
  lowStockThreshold: number,
  backorder?: boolean | null,
): StockDisplayStatus {
  const safeThreshold =
    Number.isFinite(lowStockThreshold) && lowStockThreshold > 0 ? Math.floor(lowStockThreshold) : 0;

  if (stock <= 0) {
    if (backorder === true) {
      return { state: "backorder", label: "Available on backorder" };
    }
    return { state: "out_of_stock", label: "Sold out" };
  }

  if (safeThreshold > 0 && stock <= safeThreshold) {
    return {
      state: "low_stock",
      label: `Low Stock: Only ${stock} left — order soon`,
    };
  }

  return { state: "in_stock", label: "In stock" };
}
