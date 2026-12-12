import test from "node:test";
import assert from "node:assert/strict";
import {
  formatStockStatus,
  getAvailableSizes,
  isProductSoldOut,
  sortCanonicalSizes,
} from "../src/lib/inventory.ts";

test("sortCanonicalSizes keeps S, M, L, XL, XXL canonical order", () => {
  assert.deepEqual(sortCanonicalSizes(["XL", "S", "XXL", "M", "L"]), [
    "S",
    "M",
    "L",
    "XL",
    "XXL",
  ]);
});

test("getAvailableSizes excludes zero-stock variants and honors color and backorder", () => {
  const product = {
    backorder: false,
    variants: [
      { size: "S", stock: 0, color: "Black" },
      { size: "M", stock: 12, color: "Black" },
      { size: "XL", stock: 4, color: "White" },
      { size: "XXL", stock: 0, color: "White" },
    ],
  };

  assert.deepEqual(getAvailableSizes(product), ["M", "XL"]);
  assert.deepEqual(getAvailableSizes(product, "Black"), ["M"]);
  assert.deepEqual(getAvailableSizes(product, "White"), ["XL"]);
  assert.equal(isProductSoldOut(product), false);

  const soldOutProduct = {
    backorder: false,
    variants: [
      { size: "M", stock: 0, color: "Black" },
      { size: "L", stock: 0, color: "Black" },
    ],
  };
  assert.deepEqual(getAvailableSizes(soldOutProduct), []);
  assert.equal(isProductSoldOut(soldOutProduct), true);

  const backorderProduct = {
    backorder: true,
    variants: [{ size: "M", stock: 0, color: "Black" }],
  };
  assert.deepEqual(getAvailableSizes(backorderProduct), ["M"]);
  assert.equal(isProductSoldOut(backorderProduct), false);
});

test("formatStockStatus hides large counts above threshold and reports low/zero states accurately", () => {
  assert.deepEqual(formatStockStatus(100, 5, false), {
    state: "in_stock",
    label: "In stock",
  });
  assert.deepEqual(formatStockStatus(5, 5, false), {
    state: "low_stock",
    label: "Low Stock: Only 5 left — order soon",
  });
  assert.deepEqual(formatStockStatus(0, 5, false), {
    state: "out_of_stock",
    label: "Sold out",
  });
  assert.deepEqual(formatStockStatus(0, 5, true), {
    state: "backorder",
    label: "Available on backorder",
  });
});
