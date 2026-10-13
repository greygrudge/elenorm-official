/**
 * Server function that reconciles a client cart against live catalogue state.
 *
 * The cart lives in localStorage, so a line can be days old: the product may
 * have been unpublished or deleted, the price may have moved, or the variant
 * may have sold out. Checkout already rejects those orders server-side, but a
 * hard rejection at the payment step is the worst possible moment to find out.
 * This lets the cart and checkout surface the problem — and the corrected
 * values — before the customer commits.
 *
 * Read-only and public by design: it exposes nothing that the product page
 * does not already show.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const inputSchema = z.object({
  items: z
    .array(
      z.object({
        variantId: z.string().min(1).max(64),
        qty: z.number().int().positive().max(99),
        price: z.number().nonnegative(),
      }),
    )
    .max(40),
});

export type CartLineIssue = {
  variantId: string;
  /** Position of the line in the client cart, so duplicates stay addressable. */
  index: number;
  kind: "removed" | "unavailable" | "sold_out" | "stock_reduced" | "price_changed";
  message: string;
  /** Authoritative values the client should adopt when fixing the line. */
  price?: number;
  maxStock?: number;
  suggestedQty?: number;
};

export type CartValidationResult = {
  ok: boolean;
  issues: CartLineIssue[];
  /** True when at least one issue can only be fixed by removing a line. */
  hasBlocking: boolean;
};

export const validateCart = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => inputSchema.parse(data))
  .handler(async ({ data }): Promise<CartValidationResult> => {
    if (data.items.length === 0) return { ok: true, issues: [], hasBlocking: false };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Legacy carts can hold ids that are no longer valid uuids. Those can never
    // match a variant, so they are reported as removed rather than rejected.
    const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
    const variantIds = Array.from(
      new Set(data.items.filter((i) => UUID.test(i.variantId)).map((i) => i.variantId)),
    );
    if (variantIds.length === 0) {
      return {
        ok: false,
        hasBlocking: true,
        issues: data.items.map((item, index) => ({
          variantId: item.variantId,
          index,
          kind: "removed" as const,
          message: "This item is no longer sold and has to be removed.",
        })),
      };
    }
    const { data: variants, error } = await supabaseAdmin
      .from("product_variants")
      .select("id, size, color, stock, product_id, products(name, price_bdt, active)")
      .in("id", variantIds);
    // A lookup failure must never block the cart — checkout re-validates anyway.
    if (error) return { ok: true, issues: [], hasBlocking: false };

    const byId = new Map((variants ?? []).map((v) => [v.id, v]));

    // Stock is per variant, but a variant can appear on several lines (custom
    // designs and per-item notes each get their own line). Budget the available
    // units across those lines in cart order so the totals stay truthful.
    const remaining = new Map<string, number>();
    for (const v of variants ?? []) remaining.set(v.id, v.stock ?? 0);

    const issues: CartLineIssue[] = [];
    let hasBlocking = false;

    data.items.forEach((item, index) => {
      const v = byId.get(item.variantId);
      if (!v) {
        hasBlocking = true;
        issues.push({
          variantId: item.variantId,
          index,
          kind: "removed",
          message: "This item is no longer sold and has to be removed.",
        });
        return;
      }
      const product = v.products as { name: string; price_bdt: number; active: boolean } | null;
      const label = [product?.name, v.size, v.color].filter(Boolean).join(" · ");

      if (!product?.active) {
        hasBlocking = true;
        issues.push({
          variantId: item.variantId,
          index,
          kind: "unavailable",
          message: `${label || "This item"} is currently unavailable.`,
        });
        return;
      }

      const budget = remaining.get(v.id) ?? 0;
      if (budget <= 0) {
        hasBlocking = true;
        issues.push({
          variantId: item.variantId,
          index,
          kind: "sold_out",
          message: `${label || "This item"} is sold out.`,
          maxStock: 0,
        });
        return;
      }
      if (item.qty > budget) {
        remaining.set(v.id, 0);
        issues.push({
          variantId: item.variantId,
          index,
          kind: "stock_reduced",
          message: `Only ${budget} left of ${label || "this item"}.`,
          maxStock: budget,
          suggestedQty: budget,
          price: product.price_bdt,
        });
        return;
      }
      remaining.set(v.id, budget - item.qty);

      if (Math.round(product.price_bdt) !== Math.round(item.price)) {
        issues.push({
          variantId: item.variantId,
          index,
          kind: "price_changed",
          message: `The price of ${label || "an item"} changed to ৳${product.price_bdt.toLocaleString("en-BD")}.`,
          price: product.price_bdt,
          maxStock: v.stock ?? 0,
        });
      }
    });

    return { ok: issues.length === 0, issues, hasBlocking };
  });
