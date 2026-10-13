/**
 * Server functions for manually created (in-person / phone) orders.
 *
 * Server function module — thin wrapper, all logic lives in manual-orders.server.ts.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const manualOrderSchema = z.object({
  customer_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160).optional().or(z.literal("")),
  phone: z.string().trim().min(6).max(20),
  address: z.string().trim().min(3).max(500),
  area: z.enum(["dhaka", "outside"]).default("dhaka"),
  district: z.string().trim().max(80).optional(),
  postal_code: z.string().trim().max(20).optional(),
  payment_method: z.string().trim().min(2).max(40),
  payment_status: z.enum(["pending", "verified"]).default("verified"),
  status: z.enum(["pending", "confirmed", "shipped", "delivered"]).default("confirmed"),
  transaction_number: z.string().trim().max(80).optional(),
  delivery_fee_bdt: z.number().int().min(0).max(100000).default(0),
  discount_bdt: z.number().int().min(0).max(1000000).default(0),
  promo_code: z.string().trim().max(60).optional(),
  internal_notes: z.string().trim().max(1000).optional(),
  customer_notes: z.string().trim().max(500).optional(),
  allow_backorder: z.boolean().default(false),
  items: z
    .array(
      z.object({
        variantId: z.string().uuid(),
        qty: z.number().int().positive().max(500),
        price_bdt: z.number().int().min(0).max(10000000).nullable().optional(),
      }),
    )
    .min(1)
    .max(50),
});

export const adminSearchVariants = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ q: z.string().trim().max(120).default("") }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const { assertCan } = await import("./authz.server");
    await assertCan(context.supabase, context.userId, "orders", "write");
    const { searchVariantsForManualOrder } = await import("./manual-orders.server");
    return searchVariantsForManualOrder(data.q);
  });

export const adminCreateManualOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => manualOrderSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { assertCan } = await import("./authz.server");
    await assertCan(context.supabase, context.userId, "orders", "write");
    const { createManualOrder } = await import("./manual-orders.server");
    return createManualOrder(context.userId, { ...data, email: data.email || null } as never);
  });

/** Returning-customer lookup by phone for the manual order form. */
export const adminLookupManualCustomer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ phone: z.string().trim().max(30) }).parse(d))
  .handler(async ({ data, context }) => {
    const { assertCan } = await import("./authz.server");
    await assertCan(context.supabase, context.userId, "orders", "write");
    const { lookupManualCustomer } = await import("./manual-orders.server");
    return lookupManualCustomer(data.phone);
  });
