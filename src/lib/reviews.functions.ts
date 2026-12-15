/**
 * Server functions for product reviews. Talks to the LOCKED reviews_public view — do not touch schema.
 *
 * Thin RPC layer; business logic resides in `src/lib/reviews.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { stripHtmlTags } from "./sanitize";
import { isReviewMediaAssetUrl } from "./ssrf-rules";

const reviewImageUrlSchema = z
  .string()
  .url()
  .refine(isReviewMediaAssetUrl, "Review images must reside on assets.elenormbd.shop/reviews/");

export type PublicReview = {
  id: string;
  product_id: string;
  customer_name: string;
  rating: number;
  body: string;
  images: string[];
  admin_reply: string | null;
  pinned: boolean;
  created_at: string;
  verified: boolean;
  helpful_count: number;
  source?: string;
};

export type ProductReviewsPayload = {
  count: number;
  average: number;
  breakdown: Record<1 | 2 | 3 | 4 | 5, number>;
  reviews: PublicReview[];
};

export type ReviewableItem = {
  order_id: string;
  order_number: string;
  delivered_at: string;
  product_id: string;
  product_name: string;
  product_slug: string;
  image_url: string | null;
  review_id: string | null;
  review_status: "pending" | "approved" | "rejected" | null;
};

const submitSchema = z.object({
  productId: z.string().uuid(),
  orderRef: z
    .string()
    .trim()
    .min(3)
    .max(60)
    .optional()
    .transform((v) => (v ? stripHtmlTags(v) : v)),
  customerContact: z
    .string()
    .trim()
    .min(5)
    .max(120)
    .optional()
    .transform((v) => (v ? stripHtmlTags(v) : v)),
  orderId: z.string().uuid().optional(),
  customerName: z.string().trim().min(1).max(80).transform(stripHtmlTags),
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(4).max(2000).transform(stripHtmlTags),
  images: z.array(reviewImageUrlSchema).max(4).optional(),
});

const updateMySchema = z.object({
  id: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(4).max(2000),
  images: z.array(reviewImageUrlSchema).max(4).optional(),
});

const updateSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  pinned: z.boolean().optional(),
  admin_reply: z.string().max(2000).nullable().optional(),
});

const bulkDeleteSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });

const bulkUpdateSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  pinned: z.boolean().optional(),
});

const socialSchema = z.object({
  productId: z.string().uuid(),
  customerName: z.string().trim().min(1).max(80),
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(2).max(2000),
  source: z.enum(["instagram", "facebook", "whatsapp", "tiktok", "other"]),
  images: z.array(z.string().url()).max(4).optional(),
  approved: z.boolean().default(true),
});

export const listProductReviews = createServerFn({ method: "GET" })
  .validator((data: { productId: string }) => data)
  .handler(async ({ data }): Promise<ProductReviewsPayload> => {
    const { listProductReviewsServer } = await import("./reviews.server");
    return listProductReviewsServer(data.productId);
  });

export const submitReview = createServerFn({ method: "POST" })
  .validator((data: unknown) => submitSchema.parse(data))
  .handler(async ({ data }) => {
    const { submitReviewServer } = await import("./reviews.server");
    return submitReviewServer(data);
  });

export const getMyReviewForOrderItem = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { orderId: string; productId: string }) => data)
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("reviews")
      .select("id, rating, body, images, status, customer_name, order_id, product_id")
      .eq("order_id", data.orderId)
      .eq("product_id", data.productId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return row;
  });

export const updateMyReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => updateMySchema.parse(data))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("reviews")
      .update({ rating: data.rating, body: data.body, images: data.images ?? [] })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listReviewableItems = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ReviewableItem[]> => {
    const { data, error } = await context.supabase.rpc("reviewable_items_for_user");
    if (error) throw new Error(error.message);
    return (data ?? []) as ReviewableItem[];
  });

export const markReviewHelpful = createServerFn({ method: "POST" })
  .validator((data: { reviewId: string }) => ({ reviewId: z.string().uuid().parse(data.reviewId) }))
  .handler(async ({ data }) => {
    const { markReviewHelpfulServer } = await import("./reviews.server");
    return markReviewHelpfulServer(data.reviewId);
  });

export const adminListReviews = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { status?: "pending" | "approved" | "rejected" | "all" } = {}) => data)
  .handler(async ({ data, context }) => {
    const { adminListReviewsServer } = await import("./reviews.server");
    return adminListReviewsServer(context.supabase, context.userId, data.status);
  });

export const adminUpdateReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => updateSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { adminUpdateReviewServer } = await import("./reviews.server");
    return adminUpdateReviewServer(context.supabase, context.userId, data);
  });

export const adminDeleteReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    const { adminDeleteReviewServer } = await import("./reviews.server");
    return adminDeleteReviewServer(context.supabase, context.userId, data.id);
  });

export const adminBulkDeleteReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => bulkDeleteSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { adminBulkDeleteReviewsServer } = await import("./reviews.server");
    return adminBulkDeleteReviewsServer(context.supabase, context.userId, data.ids);
  });

export const adminBulkUpdateReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => bulkUpdateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { adminBulkUpdateReviewsServer } = await import("./reviews.server");
    return adminBulkUpdateReviewsServer(context.supabase, context.userId, data);
  });

export const adminAddSocialReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => socialSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { adminAddSocialReviewServer } = await import("./reviews.server");
    return adminAddSocialReviewServer(context.supabase, context.userId, data);
  });

export const listRelatedProducts = createServerFn({ method: "GET" })
  .validator((data: { excludeId: string; limit?: number }) => data)
  .handler(async ({ data }) => {
    const { listRelatedProductsServer } = await import("./reviews.server");
    return listRelatedProductsServer(data.excludeId, data.limit ?? 4);
  });
