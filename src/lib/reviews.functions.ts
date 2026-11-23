/**
 * Server functions for product reviews. Talks to the LOCKED reviews_public view — do not touch schema.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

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

export const listProductReviews = createServerFn({ method: "GET" })
  .validator((data: { productId: string }) => data)
  .handler(async ({ data }): Promise<ProductReviewsPayload> => {
    const sb = publicClient();
    const { data: rows, error } = await sb
      .from("reviews_public")
      .select(
        "id, product_id, customer_name, rating, body, images, admin_reply, pinned, created_at, verified, helpful_count",
      )
      .eq("product_id", data.productId)
      .order("pinned", { ascending: false })
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const reviews = (rows ?? []) as PublicReview[];
    const count = reviews.length;
    const average = count
      ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / count) * 10) / 10
      : 0;
    const breakdown: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of reviews) {
      const k = Math.max(1, Math.min(5, r.rating)) as 1 | 2 | 3 | 4 | 5;
      breakdown[k]++;
    }
    return { count, average, breakdown, reviews };
  });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

import { stripHtmlTags } from "./sanitize";

// ---------- Submit (guest + signed-in) ----------

const submitSchema = z.object({
  productId: z.string().uuid(),
  // Guest-only fields; ignored when a signed-in user submits with orderId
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
    .min(3)
    .max(120)
    .optional()
    .transform((v) => (v ? stripHtmlTags(v) : v)),
  // Signed-in fast path: pre-selected delivered order id
  orderId: z.string().uuid().optional(),
  customerName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .transform(stripHtmlTags),
  rating: z.number().int().min(1).max(5),
  body: z
    .string()
    .trim()
    .min(4)
    .max(2000)
    .transform(stripHtmlTags),
  images: z.array(z.string().url()).max(4).optional(),
});

async function currentUserFromRequest(supabaseAdmin: any) {
  try {
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) return null;
    const { data } = await supabaseAdmin.auth.getUser(token);
    return data?.user ?? null;
  } catch {
    return null;
  }
}

export const submitReview = createServerFn({ method: "POST" })
  .validator((data: unknown) => submitSchema.parse(data))
  .handler(async ({ data }) => {
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("review_submission"))) {
      throw new Error("Review submission is currently unavailable.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const user = await currentUserFromRequest(supabaseAdmin);
    const userEmail = (user?.email ?? "").toLowerCase();

    // ------ Resolve order ------
    let orderRow: {
      id: string;
      user_id: string | null;
      email: string | null;
      phone: string | null;
      order_number: string;
      status: string;
    } | null = null;

    if (data.orderId) {
      const { data: o, error } = await supabaseAdmin
        .from("orders")
        .select("id, user_id, email, phone, order_number, status")
        .eq("id", data.orderId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      orderRow = o as any;

      // Signed-in fast path: caller must own this order
      if (orderRow) {
        const ownedByUser =
          user &&
          (orderRow.user_id === user.id ||
            (orderRow.email && orderRow.email.toLowerCase() === userEmail));
        if (!ownedByUser)
          throw new Error(
            "You can only review your own orders. Please sign in with the account that placed this order.",
          );
      }
    } else {
      // Guest path — need orderRef + customerContact
      if (!data.orderRef || !data.customerContact) {
        throw new Error("Please provide the order number and email or phone used at checkout.");
      }
      const ref = data.orderRef.trim();
      let q = supabaseAdmin
        .from("orders")
        .select("id, user_id, email, phone, order_number, status");
      q = UUID_RE.test(ref)
        ? q.or(`order_number.eq.${ref},id.eq.${ref}`)
        : q.eq("order_number", ref);
      const { data: o, error } = await q.maybeSingle();
      if (error) throw new Error(error.message);
      orderRow = o as any;

      if (orderRow) {
        const contact = data.customerContact.trim().toLowerCase();
        const email = (orderRow.email ?? "").trim().toLowerCase();
        const phone = (orderRow.phone ?? "").replace(/\s+/g, "");
        const contactPhone = contact.replace(/\s+/g, "");
        const matches =
          (email && email === contact) ||
          (phone &&
            (phone === contactPhone ||
              phone.endsWith(contactPhone) ||
              contactPhone.endsWith(phone)));
        if (!matches)
          throw new Error(
            "Order details don't match. Use the same email or phone as on your order.",
          );
      }
    }

    if (!orderRow) throw new Error("Order not found. Please check your order number.");
    if (orderRow.status !== "delivered") {
      throw new Error("You can only review items after your order has been delivered.");
    }

    // ------ Verify product was in order ------
    const { data: items, error: itemErr } = await supabaseAdmin
      .from("order_items")
      .select("product_id")
      .eq("order_id", orderRow.id);
    if (itemErr) throw new Error(itemErr.message);
    const hasProduct = (items ?? []).some((it) => it.product_id === data.productId);
    if (!hasProduct) throw new Error("This order doesn't contain the product you're reviewing.");

    // ------ Duplicate guard ------
    const { data: existing } = await supabaseAdmin
      .from("reviews")
      .select("id, status")
      .eq("order_id", orderRow.id)
      .eq("product_id", data.productId)
      .maybeSingle();
    if (existing) {
      throw new Error(
        existing.status === "pending"
          ? "You've already reviewed this item — it's pending approval."
          : "You've already reviewed this item.",
      );
    }

    const derivedEmail =
      (orderRow.email ?? user?.email ?? "").toLowerCase() ||
      `${(orderRow.phone ?? "anon").replace(/\s+/g, "")}@no-email.local`;

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from("reviews")
      .insert({
        product_id: data.productId,
        order_id: orderRow.id,
        user_id: user?.id ?? orderRow.user_id ?? null,
        customer_email: derivedEmail,
        customer_name: data.customerName,
        rating: data.rating,
        body: data.body,
        images: data.images ?? [],
        status: "pending",
        verified: true, // order is confirmed delivered above
      })
      .select("id")
      .maybeSingle();
    if (insErr) {
      if ((insErr as any).code === "23505") {
        throw new Error("You've already reviewed this item.");
      }
      throw new Error(insErr.message);
    }

    // Fire-and-forget admin email notification
    try {
      const { data: prod } = await supabaseAdmin
        .from("products")
        .select("name, slug")
        .eq("id", data.productId)
        .maybeSingle();
      const { notifyAdminsReviewSubmitted } = await import("./email.server");
      await notifyAdminsReviewSubmitted({
        review_id: inserted?.id ?? "",
        product_name: prod?.name ?? "Product",
        product_slug: prod?.slug ?? null,
        customer_name: data.customerName,
        rating: data.rating,
        body: data.body,
        images: data.images ?? [],
        source: "site",
        order_number: orderRow.order_number,
      });
    } catch (e) {
      console.warn("[review] admin email skipped:", (e as Error).message);
    }
    return { ok: true };
  });

// ---------- My-review lookup & edit (signed-in) ----------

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

const updateMySchema = z.object({
  id: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(4).max(2000),
  images: z.array(z.string().url()).max(4).optional(),
});

export const updateMyReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => updateMySchema.parse(data))
  .handler(async ({ data, context }) => {
    // RLS "Users update own pending reviews" enforces ownership + status='pending'
    const { error } = await context.supabase
      .from("reviews")
      .update({ rating: data.rating, body: data.body, images: data.images ?? [] })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------- Reviewable items for the account page ----------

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

export const listReviewableItems = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<ReviewableItem[]> => {
    const { data, error } = await context.supabase.rpc("reviewable_items_for_user");
    if (error) throw new Error(error.message);
    return (data ?? []) as ReviewableItem[];
  });

// ---------- Helpful vote ----------

export const markReviewHelpful = createServerFn({ method: "POST" })
  .validator((data: { reviewId: string }) => ({ reviewId: z.string().uuid().parse(data.reviewId) }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const ip = clientIpFromRequest(getRequest());
    const ok = await checkRateLimit(`review-helpful:${ip}:${data.reviewId}`, 1, 60 * 60 * 24 * 30);
    if (!ok) return { count: null as number | null, alreadyVoted: true };
    const { data: n, error } = await supabaseAdmin.rpc("increment_review_helpful", {
      _review_id: data.reviewId,
    });
    if (error) throw new Error(error.message);
    return { count: (n as number) ?? 0, alreadyVoted: false };
  });

// ---------- Admin ----------

async function assertAdmin(context: any, mode: "read" | "write" = "write") {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "reviews",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

/**
 * `admin_reviews_moderation` is the kill-switch for the moderation console.
 * Reads stay available (so staff can still audit what exists) but every
 * mutation is refused server-side, not just hidden in the UI.
 */
async function assertModerationEnabled() {
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("admin_reviews_moderation"))) {
    throw new Error("Review moderation is disabled by a feature flag.");
  }
}

export const adminListReviews = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((data: { status?: "pending" | "approved" | "rejected" | "all" } = {}) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let q = supabaseAdmin
      .from("reviews")
      .select(
        "id, product_id, order_id, customer_email, customer_name, rating, body, images, status, admin_reply, pinned, verified, helpful_count, created_at, products(name, slug)",
      )
      .order("pinned", { ascending: false })
      .order("created_at", { ascending: false });
    if (data.status && data.status !== "all") q = q.eq("status", data.status);
    const { data: rows, error } = await q;
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

const updateSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  pinned: z.boolean().optional(),
  admin_reply: z.string().max(2000).nullable().optional(),
});

export const adminUpdateReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => updateSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    await assertModerationEnabled();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Read the existing row so we can detect a status transition into "approved".
    const { data: before } = await supabaseAdmin
      .from("reviews")
      .select("id, status, product_id, customer_email, customer_name, rating, user_id")
      .eq("id", data.id)
      .maybeSingle();

    const patch: {
      status?: "pending" | "approved" | "rejected";
      pinned?: boolean;
      admin_reply?: string | null;
    } = {};
    if (data.status !== undefined) patch.status = data.status;
    if (data.pinned !== undefined) patch.pinned = data.pinned;
    if (data.admin_reply !== undefined) patch.admin_reply = data.admin_reply;
    const { error } = await supabaseAdmin.from("reviews").update(patch).eq("id", data.id);
    if (error) throw new Error(error.message);

    // Fire-and-forget: send review_thanks the first time a review is approved.
    if (
      before &&
      data.status === "approved" &&
      before.status !== "approved" &&
      before.customer_email &&
      !before.customer_email.endsWith("@no-email.local")
    ) {
      try {
        const { data: product } = await supabaseAdmin
          .from("products")
          .select("name, slug")
          .eq("id", before.product_id)
          .maybeSingle();
        const { renderTemplate, sendEmail } = await import("./email.server");
        const productUrl = product?.slug
          ? `https://www.elenormbd.shop/product/${product.slug}`
          : "https://www.elenormbd.shop";
        const t = await renderTemplate("review_thanks", {
          customer_name: before.customer_name || "friend",
          product_name: product?.name || "your product",
          product_url: productUrl,
          rating: before.rating,
        });
        await sendEmail({
          to: before.customer_email,
          subject: t.subject,
          html: t.html,
          event: "review_thanks",
          triggered_by: `admin_approve_review:${context.userId}`,
        });
      } catch (e) {
        console.warn("[review-thanks] failed", (e as Error).message);
      }

      // Customer notification center — mirrors review_thanks email
      if (before?.user_id) {
        try {
          const { sendCustomerNotification } = await import(
            "./customer-notifications.server"
          );
          const { data: product } = await supabaseAdmin
            .from("products")
            .select("name, slug")
            .eq("id", before.product_id)
            .maybeSingle();
          await sendCustomerNotification({
            user_id: before.user_id,
            category: "reviews",
            event_type: "review.approved",
            title: "Your review is live",
            body: `Thanks for reviewing ${product?.name ?? "your recent purchase"}.`,
            deep_link: product?.slug ? `/product/${product.slug}` : "/account",
            metadata: { review_id: data.id, product_id: before.product_id },
          });
        } catch (e) {
          console.warn("[review-notify] failed", (e as Error).message);
        }
      }
    }

    return { ok: true };
  });

export const adminDeleteReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    await assertModerationEnabled();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("reviews").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const bulkDeleteSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(500) });
export const adminBulkDeleteReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => bulkDeleteSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    await assertModerationEnabled();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("reviews").delete().in("id", data.ids);
    if (error) throw new Error(error.message);
    return { ok: true, deleted: data.ids.length };
  });

const bulkUpdateSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  pinned: z.boolean().optional(),
});
export const adminBulkUpdateReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => bulkUpdateSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    await assertModerationEnabled();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const patch: { status?: "pending" | "approved" | "rejected"; pinned?: boolean } = {};
    if (data.status !== undefined) patch.status = data.status;
    if (data.pinned !== undefined) patch.pinned = data.pinned;
    if (Object.keys(patch).length === 0) return { ok: true, updated: 0 };
    const { error } = await supabaseAdmin.from("reviews").update(patch).in("id", data.ids);
    if (error) throw new Error(error.message);
    return { ok: true, updated: data.ids.length };
  });

// ---------- Admin: add social-media review ----------

const socialSchema = z.object({
  productId: z.string().uuid(),
  customerName: z.string().trim().min(1).max(80),
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(2).max(2000),
  source: z.enum(["instagram", "facebook", "whatsapp", "tiktok", "other"]),
  images: z.array(z.string().url()).max(4).optional(),
  approved: z.boolean().default(true),
});

export const adminAddSocialReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => socialSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    await assertModerationEnabled();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: inserted, error } = await supabaseAdmin
      .from("reviews")
      .insert({
        product_id: data.productId,
        order_id: null as any,
        user_id: null,
        customer_email: `social+${data.source}@no-email.local`,
        customer_name: data.customerName,
        rating: data.rating,
        body: data.body,
        images: data.images ?? [],
        status: data.approved ? "approved" : "pending",
        verified: false,
        source: data.source,
        reviewer_name_override: data.customerName,
      } as any)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);

    // Fire-and-forget admin email
    try {
      const { data: prod } = await supabaseAdmin
        .from("products")
        .select("name, slug")
        .eq("id", data.productId)
        .maybeSingle();
      const { notifyAdminsReviewSubmitted } = await import("./email.server");
      await notifyAdminsReviewSubmitted({
        review_id: inserted?.id ?? "",
        product_name: prod?.name ?? "Product",
        product_slug: prod?.slug ?? null,
        customer_name: data.customerName,
        rating: data.rating,
        body: data.body,
        images: data.images ?? [],
        source: data.source,
        order_number: null,
      });
    } catch (e) {
      console.warn("[review] admin email skipped:", (e as Error).message);
    }
    return { ok: true };
  });

// ---------- Related products ----------

export const listRelatedProducts = createServerFn({ method: "GET" })
  .validator((data: { excludeId: string; limit?: number }) => data)
  .handler(async ({ data }) => {
    const sb = publicClient();
    const { data: rows, error } = await sb
      .from("products")
      .select("id, slug, name, price_bdt, compare_at_price_bdt, product_images(url, sort_order)")
      .eq("active", true)
      .neq("id", data.excludeId)
      .order("created_at", { ascending: false })
      .limit(data.limit ?? 4);
    if (error) throw new Error(error.message);
    return (rows ?? []).map((p) => {
      const imgs = (p.product_images ?? []).sort((a, b) => a.sort_order - b.sort_order);
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        price_bdt: p.price_bdt,
        compare_at_price_bdt: p.compare_at_price_bdt,
        image: imgs[0]?.url ?? null,
      };
    });
  });
