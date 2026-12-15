/**
 * Abandoned cart recovery — server functions (storefront + admin).
 *
 * Storefront: `captureAbandonedCart` (checkout email capture, rate-limited,
 * flag-gated) and `resumeAbandonedCart` (token → cart snapshot).
 * Admin: list / delete / manual batch run, gated by `has_area_access`.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const itemSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid(),
  name: z.string().max(200).default(""),
  slug: z.string().max(200).default(""),
  size: z.string().max(60).default(""),
  color: z.string().max(60).nullable().optional(),
  qty: z.number().int().min(1).max(99),
  price: z.number().int().min(0).max(10_000_000),
  image: z.string().max(600).nullable().optional(),
});

const captureSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  name: z.string().trim().max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  source: z.string().trim().max(60).optional(),
  items: z.array(itemSchema).min(1).max(50),
});

export type AbandonedCartItem = {
  productId?: string;
  variantId?: string;
  name?: string;
  slug?: string;
  size?: string;
  color?: string | null;
  qty?: number;
  price?: number;
  image?: string | null;
};

export type AbandonedCartRow = {
  id: string;
  email: string;
  customer_name: string | null;
  phone: string | null;
  item_count: number;
  subtotal_bdt: number;
  source: string | null;
  items: AbandonedCartItem[];
  last_activity_at: string;
  reminded_at: string | null;
  remind_count: number;
  recovered_at: string | null;
  order_id: string | null;
  last_error: string | null;
  created_at: string;
};

/**
 * Capture (or refresh) the shopper's open cart. Called from checkout once a
 * valid email has been entered. Uses the service client only AFTER validation,
 * so the table needs no anon grant and can never be read from the browser.
 */
export const captureAbandonedCart = createServerFn({ method: "POST" })
  .validator((d: unknown) => captureSchema.parse(d))
  .handler(async ({ data }) => {
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("abandoned_cart_email"))) return { ok: false, reason: "disabled" };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Abuse guard: cap snapshot writes per IP and per email per hour.
    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const { clientIpFromRequest } = await import("./rate-limit.server");
      const ip = clientIpFromRequest(getRequest());
      const [ipAllowed, emailAllowed] = await Promise.all([
        supabaseAdmin.rpc("check_rate_limit", {
          _key: `acart:ip:${ip}`,
          _max: 40,
          _window_seconds: 3600,
        }),
        supabaseAdmin.rpc("check_rate_limit", {
          _key: `acart:${data.email}`,
          _max: 30,
          _window_seconds: 3600,
        }),
      ]);
      if (ipAllowed.data === false || emailAllowed.data === false) {
        return { ok: false, reason: "rate_limited" };
      }
    } catch {
      /* helper unavailable → fail open; the unique index still dedupes */
    }

    const subtotal = data.items.reduce((n, i) => n + i.price * i.qty, 0);
    const itemCount = data.items.reduce((n, i) => n + i.qty, 0);
    const now = new Date().toISOString();

    // One open row per email: update it in place, otherwise insert.
    const { data: existing } = await supabaseAdmin
      .from("abandoned_carts")
      .select("id")
      .is("recovered_at", null)
      .ilike("email", data.email)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await supabaseAdmin
        .from("abandoned_carts")
        .update({
          customer_name: data.name || null,
          phone: data.phone || null,
          items: data.items,
          item_count: itemCount,
          subtotal_bdt: subtotal,
          last_activity_at: now,
          source: data.source ?? "checkout",
        })
        .eq("id", existing.id);
      if (error) return { ok: false, reason: "write_failed" };
      return { ok: true, reason: "updated" };
    }

    const { error } = await supabaseAdmin.from("abandoned_carts").insert({
      email: data.email,
      customer_name: data.name || null,
      phone: data.phone || null,
      items: data.items,
      item_count: itemCount,
      subtotal_bdt: subtotal,
      last_activity_at: now,
      source: data.source ?? "checkout",
    });
    // 23505 = another tab inserted first; that is a success from the caller's view.
    if (error && (error as any).code !== "23505") return { ok: false, reason: "write_failed" };
    return { ok: true, reason: "created" };
  });

/**
 * Exchange a recovery token from the email link for the saved cart lines,
 * re-priced and re-stocked against the live catalogue so a restored cart can
 * never check out at a stale price.
 */
export const resumeAbandonedCart = createServerFn({ method: "POST" })
  .validator((d: unknown) => z.object({ token: z.string().trim().min(8).max(128) }).parse(d))
  .handler(async ({ data }) => {
    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("acart-resume", 20, 600);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("abandoned_carts")
      .select("id, items, recovered_at")
      .eq("recovery_token", data.token)
      .maybeSingle();
    if (!row) return { ok: false as const, items: [] };

    const snapshot = (Array.isArray((row as any).items) ? (row as any).items : []) as any[];
    const variantIds = snapshot.map((i) => i.variantId).filter(Boolean);
    if (variantIds.length === 0) return { ok: true as const, items: [] };

    const { data: variants } = await supabaseAdmin
      .from("product_variants")
      .select(
        "id, product_id, size, color, stock, price_bdt, products!inner(name, slug, active, price_bdt)",
      )
      .in("id", variantIds);

    const byId = new Map((variants ?? []).map((v: any) => [v.id, v]));
    const items = snapshot
      .map((i) => {
        const v = byId.get(i.variantId) as any;
        if (!v || v.products?.active === false) return null;
        const stock = Math.max(0, v.stock ?? 0);
        if (stock <= 0) return null;
        const price = v.price_bdt ?? v.products?.price_bdt ?? i.price;
        return {
          productId: v.product_id,
          variantId: v.id,
          slug: v.products?.slug ?? i.slug ?? "",
          name: v.products?.name ?? i.name ?? "",
          size: v.size ?? "",
          color: v.color ?? undefined,
          price,
          qty: Math.min(Math.max(1, i.qty ?? 1), stock),
          image: typeof i.image === "string" ? i.image : undefined,
          maxStock: stock,
        };
      })
      .filter(Boolean);

    return { ok: true as const, items: items as NonNullable<(typeof items)[number]>[] };
  });

async function assertAdmin(context: any, mode: "read" | "write" = "write") {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "newsletter",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

/** Admin: recovery pipeline with conversion stats. */
export const adminListAbandonedCarts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({
      context,
    }): Promise<{
      rows: AbandonedCartRow[];
      stats: Record<string, number>;
      delayMinutes: number;
      enabled: boolean;
    }> => {
      await assertAdmin(context, "read");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data, error } = await supabaseAdmin
        .from("abandoned_carts")
        .select(
          "id, email, customer_name, phone, item_count, subtotal_bdt, source, items, last_activity_at, reminded_at, remind_count, recovered_at, order_id, last_error, created_at",
        )
        .order("last_activity_at", { ascending: false })
        .limit(500);
      if (error) throw new Error(error.message);

      const rows = (data ?? []).map((r: any) => ({
        ...r,
        items: (Array.isArray(r.items) ? r.items : []) as AbandonedCartItem[],
      })) as AbandonedCartRow[];
      const recovered = rows.filter((r) => !!r.recovered_at);
      const reminded = rows.filter((r) => !!r.reminded_at);
      const recoveredAfterEmail = recovered.filter((r) => !!r.reminded_at);
      const stats = {
        total: rows.length,
        open: rows.filter((r) => !r.recovered_at).length,
        pending: rows.filter((r) => !r.recovered_at && !r.reminded_at).length,
        reminded: reminded.length,
        recovered: recovered.length,
        recovered_value: recovered.reduce((n, r) => n + (r.subtotal_bdt ?? 0), 0),
        open_value: rows
          .filter((r) => !r.recovered_at)
          .reduce((n, r) => n + (r.subtotal_bdt ?? 0), 0),
        recovery_rate: reminded.length
          ? Math.round((recoveredAfterEmail.length / reminded.length) * 100)
          : 0,
      };

      const { isFlagOn } = await import("./feature-flags.server");
      const { resolveDelayMinutes } = await import("./abandoned-cart.server");
      return {
        rows,
        stats,
        delayMinutes: await resolveDelayMinutes(),
        enabled: await isFlagOn("abandoned_cart_email"),
      };
    },
  );

export const adminDeleteAbandonedCart = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("abandoned_carts").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "abandoned_cart.delete",
        entity: "abandoned_carts",
        entity_id: data.id,
      });
    } catch {
      /* audit best-effort */
    }
    return { ok: true };
  });

/** Admin: run the recovery batch immediately (same engine as the cron). */
export const adminRunAbandonedCartBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context, "write");
    const { runAbandonedCartBatch } = await import("./abandoned-cart.server");
    const result = await runAbandonedCartBatch(`admin:${context.userId}`, 50);
    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "abandoned_cart.run_batch",
        entity: "abandoned_carts",
        meta: result,
      });
    } catch {
      /* audit best-effort */
    }
    return result;
  });
