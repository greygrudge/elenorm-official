/** Authenticated server function for controlled order amendments. */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const itemSchema = z.object({
  variantId: z.string().uuid(),
  qty: z.number().int().min(1).max(500),
  price_bdt: z.number().int().min(0).max(10_000_000),
  custom_design_url: z.string().url().max(2000).nullable().optional(),
  custom_design_file_path: z.string().max(1000).nullable().optional(),
  custom_design_nobg_path: z.string().max(1000).nullable().optional(),
});

const amendmentSchema = z
  .object({
    orderId: z.string().uuid(),
    items: z.array(itemSchema).min(1).max(50),
    delivery_fee_bdt: z.number().int().min(0).max(100_000),
    discount_bdt: z.number().int().min(0).max(1_000_000),
    reason: z.string().trim().min(5).max(500),
    customer_contact_confirmed: z.literal(true),
    allow_backorder: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    const ids = value.items.map((item) => item.variantId);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", message: "Each product variant can only appear once." });
    }
    const subtotal = value.items.reduce((sum, item) => sum + item.qty * item.price_bdt, 0);
    if (value.discount_bdt > subtotal) {
      ctx.addIssue({
        code: "custom",
        path: ["discount_bdt"],
        message: "Discount cannot exceed subtotal.",
      });
    }
  });

export const adminAmendOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => amendmentSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { assertCan } = await import("./authz.server");
    await assertCan(context.supabase, context.userId, "orders", "write");
    const { amendOrder } = await import("./order-amendments.server");
    return amendOrder(context.userId, data);
  });
