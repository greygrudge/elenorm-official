import test from "node:test";
import assert from "node:assert/strict";
import { computeBulkDiscountUpdate, resolveProductPricing } from "../src/lib/pricing.ts";

test("resolveProductPricing handles active, pre-start, expired, null-bound, and invalid compare-at prices", () => {
  const inside = resolveProductPricing(
    {
      price_bdt: 589,
      compare_at_price_bdt: 809,
      sale_starts_at: "2026-12-01T00:00:00Z",
      sale_ends_at: "2026-12-20T00:00:00Z",
    },
    new Date("2026-12-12T12:00:00Z"),
  );
  assert.equal(inside.isOnSale, true);
  assert.equal(inside.compareAtPriceBdt, 809);
  assert.equal(inside.savingsBdt, 220);
  assert.equal(inside.discountPercent, 27);

  const beforeStart = resolveProductPricing(
    {
      price_bdt: 589,
      compare_at_price_bdt: 809,
      sale_starts_at: "2026-12-13T00:00:00Z",
      sale_ends_at: "2026-12-20T00:00:00Z",
    },
    new Date("2026-12-12T12:00:00Z"),
  );
  assert.equal(beforeStart.isOnSale, false);
  assert.equal(beforeStart.compareAtPriceBdt, null);
  assert.equal(beforeStart.discountPercent, null);

  const afterEnd = resolveProductPricing(
    {
      price_bdt: 589,
      compare_at_price_bdt: 809,
      sale_starts_at: "2026-12-01T00:00:00Z",
      sale_ends_at: "2026-12-10T23:59:59Z",
    },
    new Date("2026-12-12T12:00:00Z"),
  );
  assert.equal(afterEnd.isOnSale, false);

  // Null start = already started; null end = open-ended
  const openEnded = resolveProductPricing(
    {
      price_bdt: 600,
      compare_at_price_bdt: 800,
      sale_starts_at: null,
      sale_ends_at: null,
    },
    new Date("2026-12-12T12:00:00Z"),
  );
  assert.equal(openEnded.isOnSale, true);
  assert.equal(openEnded.discountPercent, 25);

  // Compare-at <= price_bdt is never a sale
  const notHigher = resolveProductPricing(
    {
      price_bdt: 800,
      compare_at_price_bdt: 800,
      sale_starts_at: null,
      sale_ends_at: null,
    },
    new Date("2026-12-12T12:00:00Z"),
  );
  assert.equal(notHigher.isOnSale, false);

  // Timezone edge: 2026-12-12T18:01:00Z is 2026-12-13T00:01:00+06:00 (past +06:00 midnight)
  const tzPast = resolveProductPricing(
    {
      price_bdt: 589,
      compare_at_price_bdt: 809,
      sale_starts_at: null,
      sale_ends_at: "2026-12-13T00:00:00+06:00",
    },
    new Date("2026-12-12T18:01:00Z"),
  );
  assert.equal(tzPast.isOnSale, false);
});

test("computeBulkDiscountUpdate applies percentage against base price without compounding", () => {
  const first = computeBulkDiscountUpdate({ price_bdt: 1000, compare_at_price_bdt: null }, 20);
  assert.deepEqual(first, { price_bdt: 800, compare_at_price_bdt: 1000 });

  // Re-applying 25% should calculate from base compare_at (1000), not 800
  const second = computeBulkDiscountUpdate(first, 25);
  assert.deepEqual(second, { price_bdt: 750, compare_at_price_bdt: 1000 });
});
