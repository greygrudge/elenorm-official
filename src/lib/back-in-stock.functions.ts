/**
 * Back-in-stock waitlist — server functions (storefront + admin).
 *
 * Storefront: `subscribeBackInStock` (public, rate-limited, flag-gated).
 * Admin: list / stats / delete / manual batch run, gated by `has_area_access`.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const subscribeSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  email: z.string().trim().toLowerCase().email().max(200),
  source: z.string().trim().max(60).optional(),
});

export type BackInStockRow = {
  id: string;
  email: string;
  product_id: string;
  variant_id: string | null;
  source: string | null;
  created_at: string;
  notified_at: string | null;
  cancelled_at: string | null;
  notify_attempts: number;
  last_error: string | null;
  product_name: string | null;
  product_slug: string | null;
  variant_label: string | null;
  in_stock: boolean;
};

/**
 * Public sign-up. Uses the service client only AFTER validating input, so the
 * waitlist table needs no anon grant and can never be read by the browser.
 */
export const subscribeBackInStock = createServerFn({ method: "POST" })
  .validator((d: unknown) => subscribeSchema.parse(d))
  .handler(async ({ data }) => {
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("back_in_stock_notify"))) {
      throw new Error("Restock alerts are currently unavailable.");
    }

    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("bis-ip", 20, 3600);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Abuse guard: cap sign-ups per email address per hour.
    try {
      const { data: allowed } = await supabaseAdmin.rpc("check_rate_limit", {
        _key: `bis:${data.email}`,
        _max: 10,
        _window_seconds: 3600,
      });
      if (allowed === false) throw new Error("Too many requests. Try again later.");
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Too many")) throw e;
      // rate-limit helper unavailable → fail open, the unique index still dedupes
    }

    // Verify the product (and variant) exist and are actually out of stock.
    const { data: product, error: pErr } = await supabaseAdmin
      .from("products")
      .select("id, active")
      .eq("id", data.productId)
      .maybeSingle();
    if (pErr || !product || (product as any).active === false) {
      throw new Error("This product is not available.");
    }

    if (data.variantId) {
      const { data: variant } = await supabaseAdmin
        .from("product_variants")
        .select("id, product_id, stock")
        .eq("id", data.variantId)
        .maybeSingle();
      if (!variant || (variant as any).product_id !== data.productId) {
        throw new Error("This option is not available.");
      }
      if (((variant as any).stock ?? 0) > 0) {
        return { ok: true, alreadyInStock: true, already: false };
      }
    }

    const { error } = await supabaseAdmin.from("back_in_stock_subscriptions").insert({
      product_id: data.productId,
      variant_id: data.variantId ?? null,
      email: data.email,
      source: data.source ?? "pdp",
    });
    if (error) {
      // Unique partial index → already on the waitlist for this exact option.
      if ((error as any).code === "23505") {
        return { ok: true, alreadyInStock: false, already: true };
      }
      throw new Error("Could not save your alert. Try again.");
    }

    return { ok: true, alreadyInStock: false, already: false };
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

/** Admin: full waitlist joined with product/variant + live availability. */
export const adminListBackInStock = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(
    async ({ context }): Promise<{ rows: BackInStockRow[]; stats: Record<string, number> }> => {
      await assertAdmin(context, "read");
      const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("bis-ip", 20, 3600);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      const { data, error } = await supabaseAdmin
        .from("back_in_stock_subscriptions")
        .select(
          "id, email, product_id, variant_id, source, created_at, notified_at, cancelled_at, notify_attempts, last_error",
        )
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) throw new Error(error.message);

      const subs = (data ?? []) as any[];
      const productIds = [...new Set(subs.map((s) => s.product_id))];
      const [{ data: products }, { data: variants }] = await Promise.all([
        productIds.length
          ? supabaseAdmin.from("products").select("id, name, slug").in("id", productIds)
          : Promise.resolve({ data: [] as any[] } as any),
        productIds.length
          ? supabaseAdmin
              .from("product_variants")
              .select("id, product_id, size, color, stock")
              .in("product_id", productIds)
          : Promise.resolve({ data: [] as any[] } as any),
      ]);

      const productById = new Map((products ?? []).map((p: any) => [p.id, p]));
      const variantById = new Map((variants ?? []).map((v: any) => [v.id, v]));
      const stockByProduct = new Map<string, number>();
      for (const v of variants ?? []) {
        stockByProduct.set(
          (v as any).product_id,
          (stockByProduct.get((v as any).product_id) ?? 0) + Math.max(0, (v as any).stock ?? 0),
        );
      }

      const rows: BackInStockRow[] = subs.map((s) => {
        const p = productById.get(s.product_id) as any;
        const v = s.variant_id ? (variantById.get(s.variant_id) as any) : null;
        return {
          ...s,
          product_name: p?.name ?? null,
          product_slug: p?.slug ?? null,
          variant_label: v ? [v.size, v.color].filter(Boolean).join(" · ") : null,
          in_stock: v ? (v.stock ?? 0) > 0 : (stockByProduct.get(s.product_id) ?? 0) > 0,
        };
      });

      const stats = {
        total: rows.length,
        pending: rows.filter((r) => !r.notified_at && !r.cancelled_at).length,
        ready: rows.filter((r) => !r.notified_at && !r.cancelled_at && r.in_stock).length,
        notified: rows.filter((r) => !!r.notified_at).length,
        failing: rows.filter((r) => !r.notified_at && r.notify_attempts > 0).length,
      };

      return { rows, stats };
    },
  );

export const adminDeleteBackInStock = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "write");
    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("bis-ip", 20, 3600);

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("back_in_stock_subscriptions")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);

    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "back_in_stock.delete",
        entity: "back_in_stock_subscriptions",
        entity_id: data.id,
      });
    } catch {
      /* audit best-effort */
    }
    return { ok: true };
  });

/** Admin: run the notification batch immediately (same engine as the cron). */
export const adminRunBackInStockBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context, "write");
    const { runBackInStockBatch } = await import("./back-in-stock.server");
    const result = await runBackInStockBatch(`admin:${context.userId}`, 50);

    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "back_in_stock.run_batch",
        entity: "back_in_stock_subscriptions",
        meta: result,
      });
    } catch {
      /* audit best-effort */
    }
    return result;
  });
