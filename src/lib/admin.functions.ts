/**
 * General admin server functions (dashboard stats, product & order management, CSV).
 *
 * Thin RPC layer; business logic resides in `src/lib/admin-ops.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export const productSchema = z.object({
  id: z.string().uuid().optional(),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(4000).default(""),
  category: z.string().trim().max(80).nullable().optional(),
  seo_title: z.string().trim().max(120).nullable().optional(),
  seo_description: z.string().trim().max(300).nullable().optional(),
  price_bdt: z.number().int().min(0).max(1000000),
  compare_at_price_bdt: z.number().int().min(0).max(1000000).optional().nullable(),
  sale_starts_at: z.string().optional().nullable(),
  sale_ends_at: z.string().optional().nullable(),
  featured: z.boolean(),
  active: z.boolean(),
  allows_custom_design: z.boolean().optional().default(false),
  returnable: z.boolean().optional().default(true),
  ip_review_needed: z.boolean().optional().default(false),
  images: z.array(z.string().url()).max(5),
  imagePaths: z.array(z.string().nullable()).max(5).optional(),
  variants: z
    .array(
      z.object({
        size: z.string().trim().min(1).max(40),
        color: z.string().trim().max(40).default(""),
        stock: z.number().int().min(0).max(10000),
      }),
    )
    .min(1)
    .max(200),
});

export const checkIsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { checkIsAdminServer } = await import("./admin-ops.server");
    return checkIsAdminServer(context.supabase, context.userId);
  });

export const adminStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { days?: number } | undefined) => ({ days: data?.days ?? 30 }))
  .handler(async ({ data, context }) => {
    const { adminStatsServer } = await import("./admin-ops.server");
    return adminStatsServer(context.supabase, context.userId, data.days);
  });

export const adminListProducts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { adminListProductsServer } = await import("./admin-ops.server");
    return adminListProductsServer(context.supabase, context.userId);
  });

export const adminUpsertProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => productSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { adminUpsertProductServer } = await import("./admin-ops.server");
    return adminUpsertProductServer(context.supabase, context.userId, data);
  });

export const adminDeleteProduct = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { adminDeleteProductServer } = await import("./admin-ops.server");
    return adminDeleteProductServer(context.supabase, context.userId, data.id);
  });

export const adminBulkUpdateProducts = createServerFn({ method: "POST" })
  .validator((data: { ids: string[]; patch: { active?: boolean; featured?: boolean } }) =>
    z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(500),
        patch: z
          .object({ active: z.boolean().optional(), featured: z.boolean().optional() })
          .refine((p) => p.active !== undefined || p.featured !== undefined, {
            message: "Nothing to update",
          }),
      })
      .parse(data),
  )
  .middleware([requireSupabaseAuth])
  .handler(async ({ data, context }) => {
    const { adminBulkUpdateProductsServer } = await import("./admin-ops.server");
    return adminBulkUpdateProductsServer(context.supabase, context.userId, data.ids, data.patch);
  });

export const adminQuickUpdateProductStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        variantId: z.string().uuid().optional(),
        delta: z.number().int().optional(),
        newStock: z.number().int().min(0).max(100000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { adminQuickUpdateProductStockServer } = await import("./admin-ops.server");
    return adminQuickUpdateProductStockServer(context.supabase, context.userId, data);
  });

export const adminQuickUpdateProductPrice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        productId: z.string().uuid(),
        price_bdt: z.number().min(0).max(10000000),
        compare_at_price_bdt: z.number().min(0).max(10000000).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { adminQuickUpdateProductPriceServer } = await import("./admin-ops.server");
    return adminQuickUpdateProductPriceServer(context.supabase, context.userId, data);
  });

export const adminListOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { adminListOrdersServer } = await import("./admin-ops.server");
    return adminListOrdersServer(context.supabase, context.userId);
  });

export const adminGetOrder = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { adminGetOrderServer } = await import("./admin-ops.server");
    return adminGetOrderServer(context.supabase, context.userId, data.id);
  });

export const adminUpdateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["pending", "confirmed", "shipped", "delivered", "cancelled"]),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { adminUpdateOrderStatusServer } = await import("./admin-ops.server");
    return adminUpdateOrderStatusServer(context.supabase, context.userId, data);
  });

export const adminBulkUpdateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(200),
        status: z.enum(["pending", "confirmed", "shipped", "delivered", "cancelled"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { adminBulkUpdateOrderStatusServer } = await import("./admin-ops.server");
    return adminBulkUpdateOrderStatusServer(context.supabase, context.userId, data);
  });

export const adminUpdateOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        status: z.enum(["pending", "confirmed", "shipped", "delivered", "cancelled"]).optional(),
        payment_status: z.enum(["pending", "verified", "rejected", "refunded"]).optional(),
        transaction_number: z.string().trim().max(80).nullable().optional(),
        internal_notes: z.string().trim().max(4000).nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { adminUpdateOrderServer } = await import("./admin-ops.server");
    return adminUpdateOrderServer(context.supabase, context.userId, data);
  });

export const adminDeleteOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { adminDeleteOrderServer } = await import("./admin-ops.server");
    return adminDeleteOrderServer(context.supabase, context.userId, data.id);
  });

export const exportProductsCsv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { exportProductsCsvServer } = await import("./admin-ops.server");
    return exportProductsCsvServer(context.supabase, context.userId);
  });

export const importProductsCsv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z.object({ csv: z.string().min(1).max(2_000_000), dryRun: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { importProductsCsvServer } = await import("./admin-ops.server");
    return importProductsCsvServer(context.supabase, context.userId, data.csv, data.dryRun);
  });

const optionalDatetimeSchema = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), "Invalid datetime")
  .nullable()
  .optional();

export const adminBulkApplyDiscount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        ids: z.array(z.string().uuid()).min(1).max(200),
        mode: z.enum(["apply", "clear"]),
        discount_percent: z.number().int().min(1).max(90).optional(),
        sale_starts_at: optionalDatetimeSchema,
        sale_ends_at: optionalDatetimeSchema,
        restore_original_price: z.boolean().optional(),
      })
      .superRefine((val, ctx) => {
        if (val.mode === "apply" && val.discount_percent == null) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["discount_percent"],
            message: "Discount percentage is required when applying a discount.",
          });
        }
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { adminBulkApplyDiscountServer } = await import("./admin-ops.server");
    return adminBulkApplyDiscountServer(context.supabase, context.userId, data);
  });
