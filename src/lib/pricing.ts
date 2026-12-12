/**
 * Single source of truth for compare-at / promotional pricing windows and bulk discounts.
 *
 * Shared TypeScript module (client + server + tests).
 */

export type PricingInput = {
  price_bdt: number;
  compare_at_price_bdt?: number | null;
  sale_starts_at?: string | null;
  sale_ends_at?: string | null;
};

export type ResolvedPricing = {
  isOnSale: boolean;
  priceBdt: number;
  compareAtPriceBdt: number | null;
  savingsBdt: number;
  discountPercent: number | null;
  saleEndsAt: string | null;
};

/**
 * Resolves whether a product is actively discounted at `now`.
 * A sale renders ONLY when `compare_at_price_bdt > price_bdt` AND `now` falls within `[sale_starts_at, sale_ends_at]`.
 */
export function resolveProductPricing(
  p: PricingInput,
  now: Date = new Date(),
): ResolvedPricing {
  const nowMs = now.getTime();
  const cmp =
    typeof p.compare_at_price_bdt === "number" && Number.isFinite(p.compare_at_price_bdt)
      ? p.compare_at_price_bdt
      : null;

  let active = cmp !== null && cmp > p.price_bdt;

  if (active && p.sale_starts_at) {
    const startMs = Date.parse(p.sale_starts_at);
    if (Number.isFinite(startMs) && nowMs < startMs) active = false;
  }

  if (active && p.sale_ends_at) {
    const endMs = Date.parse(p.sale_ends_at);
    if (Number.isFinite(endMs) && nowMs > endMs) active = false;
  }

  if (!active || cmp === null) {
    return {
      isOnSale: false,
      priceBdt: p.price_bdt,
      compareAtPriceBdt: null,
      savingsBdt: 0,
      discountPercent: null,
      saleEndsAt: null,
    };
  }

  const savingsBdt = cmp - p.price_bdt;
  const discountPercent = Math.round((savingsBdt / cmp) * 100);

  return {
    isOnSale: true,
    priceBdt: p.price_bdt,
    compareAtPriceBdt: cmp,
    savingsBdt,
    discountPercent,
    saleEndsAt: p.sale_ends_at ?? null,
  };
}

/**
 * Computes new `(price_bdt, compare_at_price_bdt)` when applying a central discount percentage.
 * Preserves any existing `compare_at_price_bdt > price_bdt` as the base price so re-applying doesn't compound discounts.
 */
export function computeBulkDiscountUpdate(
  current: { price_bdt: number; compare_at_price_bdt: number | null },
  discountPercent: number,
): { price_bdt: number; compare_at_price_bdt: number } {
  const safePct = Math.max(1, Math.min(90, Math.round(discountPercent)));
  const basePrice =
    current.compare_at_price_bdt != null && current.compare_at_price_bdt > current.price_bdt
      ? current.compare_at_price_bdt
      : current.price_bdt;
  const nextPrice = Math.max(1, Math.round(basePrice * (1 - safePct / 100)));
  return {
    price_bdt: nextPrice,
    compare_at_price_bdt: basePrice,
  };
}
