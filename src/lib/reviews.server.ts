/**
 * Server-only review submission, moderation, and query logic invoked by
 * thin RPC wrappers in `src/lib/reviews.functions.ts`.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { PublicReview, ProductReviewsPayload, ReviewableItem } from "./reviews.functions";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

async function currentUserFromRequest(
  supabaseAdmin: Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"],
) {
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

export async function assertReviewsAdmin(
  supabase: SupabaseClient<Database>,
  userId: string,
  mode: "read" | "write" = "write",
) {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "reviews",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

async function assertModerationEnabled() {
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("admin_reviews_moderation"))) {
    throw new Error("Review moderation is disabled by a feature flag.");
  }
}

export async function listProductReviewsServer(productId: string): Promise<ProductReviewsPayload> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: rows, error } = await supabaseAdmin
    .from("reviews_public")
    .select(
      "id, product_id, customer_name, rating, body, images, admin_reply, pinned, created_at, verified, helpful_count",
    )
    .eq("product_id", productId)
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) {
    const { toSafePublicError } = await import("./safe-error.server");
    throw toSafePublicError(error, "reviews.listProductReviews", "Unable to load reviews.");
  }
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
}

type ReviewOrderRow = {
  id: string;
  user_id: string | null;
  email: string | null;
  phone: string | null;
  order_number: string;
  status: string;
};

export async function submitReviewServer(data: {
  productId: string;
  orderRef?: string;
  customerContact?: string;
  orderId?: string;
  customerName: string;
  rating: number;
  body: string;
  images?: string[];
}) {
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("review_submission"))) {
    throw new Error("Review submission is currently unavailable.");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const user = await currentUserFromRequest(supabaseAdmin);
  const userEmail = (user?.email ?? "").toLowerCase();

  let orderRow: ReviewOrderRow | null = null;

  if (data.orderId) {
    const { data: o, error } = await supabaseAdmin
      .from("orders")
      .select("id, user_id, email, phone, order_number, status")
      .eq("id", data.orderId)
      .maybeSingle();
    if (error) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(error, "reviews.submitReview.orderLookup", "Unable to verify order.");
    }
    orderRow = o as ReviewOrderRow | null;

    if (orderRow) {
      const ownedByUser =
        user &&
        (orderRow.user_id === user.id ||
          (orderRow.email && orderRow.email.toLowerCase() === userEmail));
      if (!ownedByUser) {
        throw new Error(
          "You can only review your own orders. Please sign in with the account that placed this order.",
        );
      }
    }
  } else {
    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("review-submit", 8, 900);
    if (!data.orderRef || !data.customerContact) {
      throw new Error("Please provide the order number and email or phone used at checkout.");
    }
    const ref = data.orderRef.trim();
    let q = supabaseAdmin.from("orders").select("id, user_id, email, phone, order_number, status");
    q = UUID_RE.test(ref) ? q.or(`order_number.eq.${ref},id.eq.${ref}`) : q.eq("order_number", ref);
    const { data: o, error } = await q.maybeSingle();
    if (error) {
      const { toSafePublicError } = await import("./safe-error.server");
      throw toSafePublicError(error, "reviews.submitReview.guestOrderLookup", "Unable to verify order.");
    }
    orderRow = o as ReviewOrderRow | null;

    if (orderRow) {
      const { orderContactMatches } = await import("./order-contact.server");
      if (!orderContactMatches(data.customerContact, orderRow.email, orderRow.phone)) {
        throw new Error("Order not found or contact details do not match.");
      }
    }
  }

  if (!orderRow) throw new Error("Order not found or contact details do not match.");
  if (orderRow.status !== "delivered") {
    throw new Error("You can only review items after your order has been delivered.");
  }

  const { data: items, error: itemErr } = await supabaseAdmin
    .from("order_items")
    .select("product_id")
    .eq("order_id", orderRow.id);
  if (itemErr) {
    const { toSafePublicError } = await import("./safe-error.server");
    throw toSafePublicError(itemErr, "reviews.submitReview.items", "Unable to verify order items.");
  }
  if (!(items ?? []).some((it) => it.product_id === data.productId)) {
    throw new Error("This order doesn't contain the product you're reviewing.");
  }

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
      verified: true,
    })
    .select("id")
    .maybeSingle();
  if (insErr) {
    if ((insErr as { code?: string }).code === "23505") {
      throw new Error("You've already reviewed this item.");
    }
    const { toSafePublicError } = await import("./safe-error.server");
    throw toSafePublicError(insErr, "reviews.submitReview.insert", "Unable to submit review.");
  }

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
}

export async function markReviewHelpfulServer(reviewId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
  const { getRequest } = await import("@tanstack/react-start/server");
  const ip = clientIpFromRequest(getRequest());
  const ok = await checkRateLimit(`review-helpful:${ip}:${reviewId}`, 1, 60 * 60 * 24 * 30);
  if (!ok) return { count: null as number | null, alreadyVoted: true };
  const { data: n, error } = await supabaseAdmin.rpc("increment_review_helpful", {
    _review_id: reviewId,
  });
  if (error) {
    const { toSafePublicError } = await import("./safe-error.server");
    throw toSafePublicError(error, "reviews.markReviewHelpful", "Unable to record helpful vote.");
  }
  return { count: (n as number) ?? 0, alreadyVoted: false };
}

export async function adminListReviewsServer(
  supabase: Parameters<typeof assertReviewsAdmin>[0],
  userId: string,
  status?: "pending" | "approved" | "rejected" | "all",
) {
  await assertReviewsAdmin(supabase, userId, "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  let q = supabaseAdmin
    .from("reviews")
    .select(
      "id, product_id, order_id, customer_email, customer_name, rating, body, images, status, admin_reply, pinned, verified, helpful_count, created_at, products(name, slug)",
    )
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false });
  if (status && status !== "all") q = q.eq("status", status);
  const { data: rows, error } = await q;
  if (error) throw new Error(error.message);
  return rows ?? [];
}

export async function adminUpdateReviewServer(
  supabase: Parameters<typeof assertReviewsAdmin>[0],
  userId: string,
  data: {
    id: string;
    status?: "pending" | "approved" | "rejected";
    pinned?: boolean;
    admin_reply?: string | null;
  },
) {
  await assertReviewsAdmin(supabase, userId);
  await assertModerationEnabled();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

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
        triggered_by: `admin_approve_review:${userId}`,
      });
    } catch (e) {
      console.warn("[review-thanks] failed", (e as Error).message);
    }

    if (before.user_id) {
      try {
        const { sendCustomerNotification } = await import("./customer-notifications.server");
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
}

export async function adminDeleteReviewServer(
  supabase: Parameters<typeof assertReviewsAdmin>[0],
  userId: string,
  id: string,
) {
  await assertReviewsAdmin(supabase, userId);
  await assertModerationEnabled();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("reviews").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function adminBulkDeleteReviewsServer(
  supabase: Parameters<typeof assertReviewsAdmin>[0],
  userId: string,
  ids: string[],
) {
  await assertReviewsAdmin(supabase, userId);
  await assertModerationEnabled();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from("reviews").delete().in("id", ids);
  if (error) throw new Error(error.message);
  return { ok: true, deleted: ids.length };
}

export async function adminBulkUpdateReviewsServer(
  supabase: Parameters<typeof assertReviewsAdmin>[0],
  userId: string,
  data: { ids: string[]; status?: "pending" | "approved" | "rejected"; pinned?: boolean },
) {
  await assertReviewsAdmin(supabase, userId);
  await assertModerationEnabled();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const patch: { status?: "pending" | "approved" | "rejected"; pinned?: boolean } = {};
  if (data.status !== undefined) patch.status = data.status;
  if (data.pinned !== undefined) patch.pinned = data.pinned;
  if (Object.keys(patch).length === 0) return { ok: true, updated: 0 };
  const { error } = await supabaseAdmin.from("reviews").update(patch).in("id", data.ids);
  if (error) throw new Error(error.message);
  return { ok: true, updated: data.ids.length };
}

export async function adminAddSocialReviewServer(
  supabase: Parameters<typeof assertReviewsAdmin>[0],
  userId: string,
  data: {
    productId: string;
    customerName: string;
    rating: number;
    body: string;
    source: "instagram" | "facebook" | "whatsapp" | "tiktok" | "other";
    images?: string[];
    approved: boolean;
  },
) {
  await assertReviewsAdmin(supabase, userId);
  await assertModerationEnabled();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: inserted, error } = await supabaseAdmin
    .from("reviews")
    .insert({
      product_id: data.productId,
      order_id: null as unknown as string,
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
    } as never)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);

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
}

export async function listRelatedProductsServer(excludeId: string, limit = 4) {
  const sb = publicClient();
  const { data: rows, error } = await sb
    .from("products")
    .select(
      "id, slug, name, price_bdt, compare_at_price_bdt, sale_starts_at, sale_ends_at, product_images(url, sort_order)",
    )
    .eq("active", true)
    .neq("id", excludeId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (rows ?? []).map((p) => {
    const imgs = (p.product_images ?? []).sort((a, b) => a.sort_order - b.sort_order);
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      price_bdt: p.price_bdt,
      compare_at_price_bdt: p.compare_at_price_bdt,
      sale_starts_at: p.sale_starts_at ?? null,
      sale_ends_at: p.sale_ends_at ?? null,
      image: imgs[0]?.url ?? null,
    };
  });
}

export type { ReviewableItem };
