/**
 * Server functions for admin-triggered starter reviews on a product.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertReviewWrite(supabase: any, userId: string) {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "reviews",
    _mode: "write",
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

const generateSchema = z.object({
  productId: z.string().uuid(),
  count: z.number().int().min(8).max(10).default(8),
  minRating: z.number().int().min(3).max(5).default(4),
  autoApprove: z.boolean().default(true),
});

export const adminGenerateProductReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => generateSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertReviewWrite(context.supabase, context.userId);
    const { generateProductReviews } = await import("./review-seed.server");
    return generateProductReviews(data, context.userId);
  });

export const adminRemoveGeneratedReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertReviewWrite(context.supabase, context.userId);
    const { removeGeneratedReviews } = await import("./review-seed.server");
    return removeGeneratedReviews(data.productId, context.userId);
  });

export const adminCountGeneratedReviews = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ productId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertReviewWrite(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count } = await supabaseAdmin
      .from("reviews")
      .select("id", { count: "exact", head: true })
      .eq("product_id", data.productId)
      .eq("source", "generated");
    const { count: total } = await supabaseAdmin
      .from("reviews")
      .select("id", { count: "exact", head: true })
      .eq("product_id", data.productId);
    return { generated: count ?? 0, total: total ?? 0 };
  });
