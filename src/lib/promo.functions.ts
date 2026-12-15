/**
 * Server functions for promo codes (validate at checkout, admin CRUD).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertAdmin(supabase: any, userId: string, mode: "read" | "write" = "write") {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "promos",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

export type PromoValidationInput = {
  code: string;
  subtotal: number;
  email?: string | null;
  productIds?: string[];
};

export type PromoValidationResult = {
  ok: boolean;
  code: string;
  discount: number;
  message: string;
  promo?: {
    id: string;
    code: string;
    discount_type: "fixed" | "percent";
    discount_value: number;
  };
};

/** Pure validation logic — used by both checkout UI and server-side createOrder. */
export async function validatePromoInternal(
  input: PromoValidationInput,
): Promise<PromoValidationResult> {
  const code = input.code.trim().toUpperCase();
  // Admin kill-switch: when promo codes are off, no code can be redeemed
  // (checkout UI and server-side order creation both go through here).
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("promo_codes"))) {
    return { ok: false, code, discount: 0, message: "Promo codes are not available right now." };
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (!code) return { ok: false, code, discount: 0, message: "Enter a code." };

  const { data: promo } = await supabaseAdmin
    .from("promo_codes")
    .select("*")
    .ilike("code", code)
    .maybeSingle();

  if (!promo) return { ok: false, code, discount: 0, message: "Invalid promo code." };
  if (!promo.active) return { ok: false, code, discount: 0, message: "Promo code is inactive." };

  const now = new Date();
  if (promo.starts_at && new Date(promo.starts_at) > now) {
    return { ok: false, code, discount: 0, message: "Promo code not yet active." };
  }
  if (promo.ends_at && new Date(promo.ends_at) < now) {
    return { ok: false, code, discount: 0, message: "Promo code expired." };
  }
  if (promo.min_order_bdt && input.subtotal < promo.min_order_bdt) {
    return {
      ok: false,
      code,
      discount: 0,
      message: `Minimum order ৳${promo.min_order_bdt} required.`,
    };
  }
  if (promo.max_uses) {
    const { count } = await supabaseAdmin
      .from("promo_redemptions")
      .select("*", { count: "exact", head: true })
      .eq("promo_code_id", promo.id);
    if ((count ?? 0) >= promo.max_uses) {
      return { ok: false, code, discount: 0, message: "Promo code usage limit reached." };
    }
  }
  if (promo.max_uses_per_customer && input.email) {
    const { count } = await supabaseAdmin
      .from("promo_redemptions")
      .select("*", { count: "exact", head: true })
      .eq("promo_code_id", promo.id)
      .ilike("customer_email", input.email);
    if ((count ?? 0) >= promo.max_uses_per_customer) {
      return {
        ok: false,
        code,
        discount: 0,
        message: "You've already used this code the maximum number of times.",
      };
    }
  }
  if (promo.eligibility === "new" && input.email) {
    const { count } = await supabaseAdmin
      .from("orders")
      .select("*", { count: "exact", head: true })
      .ilike("email", input.email);
    if ((count ?? 0) > 0) {
      return { ok: false, code, discount: 0, message: "Code is for new customers only." };
    }
  }
  if (promo.eligibility === "returning" && input.email) {
    const { count } = await supabaseAdmin
      .from("orders")
      .select("*", { count: "exact", head: true })
      .ilike("email", input.email);
    if ((count ?? 0) === 0) {
      return { ok: false, code, discount: 0, message: "Code is for returning customers only." };
    }
  }

  let discount = 0;
  if (promo.discount_type === "fixed") {
    discount = Math.min(promo.discount_value, input.subtotal);
  } else {
    discount = Math.floor((input.subtotal * promo.discount_value) / 100);
    if (promo.max_discount_bdt) discount = Math.min(discount, promo.max_discount_bdt);
  }

  return {
    ok: true,
    code: promo.code,
    discount,
    message: `Applied: -৳${discount.toLocaleString("en-BD")}`,
    promo: {
      id: promo.id,
      code: promo.code,
      discount_type: promo.discount_type as "fixed" | "percent",
      discount_value: promo.discount_value,
    },
  };
}

export const validatePromoCode = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        code: z.string().trim().min(1).max(60),
        subtotal: z.number().int().min(0).max(10_000_000),
        email: z.string().email().max(200).optional().nullable(),
        productIds: z.array(z.string().uuid()).max(100).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }): Promise<PromoValidationResult> => {
    const { assertPromoRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const ip = clientIpFromRequest(getRequest());
    await assertPromoRateLimit(ip);
    return validatePromoInternal(data);
  });

// ---------- Admin CRUD ----------

const promoSchema = z.object({
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .transform((s) => s.toUpperCase()),
  description: z.string().max(500).optional().nullable(),
  discount_type: z.enum(["fixed", "percent"]),
  discount_value: z.number().int().min(1).max(1000000),
  min_order_bdt: z.number().int().min(0).optional().nullable(),
  max_discount_bdt: z.number().int().min(0).optional().nullable(),
  starts_at: z.string().optional().nullable(),
  ends_at: z.string().optional().nullable(),
  max_uses: z.number().int().min(0).optional().nullable(),
  max_uses_per_customer: z.number().int().min(0).optional().nullable(),
  eligibility: z.enum(["all", "new", "returning", "vip"]).default("all"),
  stackable: z.boolean().default(false),
  active: z.boolean().default(true),
});

export const adminListPromoCodes = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("promo_codes")
      .select("*")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);

    // Stats per code
    const codes = data ?? [];
    const ids = codes.map((c) => c.id);
    const stats: Record<string, { uses: number; discount: number; revenue: number }> = {};
    if (ids.length) {
      const { data: red } = await supabaseAdmin
        .from("promo_redemptions")
        .select("promo_code_id, amount_bdt, order_id, orders(total_bdt)")
        .in("promo_code_id", ids);
      for (const r of red ?? []) {
        const s = (stats[r.promo_code_id] ??= { uses: 0, discount: 0, revenue: 0 });
        s.uses += 1;
        s.discount += r.amount_bdt;
        s.revenue += (r as any).orders?.total_bdt ?? 0;
      }
    }
    return codes.map((c) => ({ ...c, stats: stats[c.id] ?? { uses: 0, discount: 0, revenue: 0 } }));
  });

export const adminUpsertPromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => promoSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload: any = { ...data };
    for (const k of ["starts_at", "ends_at"] as const) {
      if (payload[k] === "" || payload[k] == null) payload[k] = null;
    }
    if (data.id) {
      const { error } = await supabaseAdmin.from("promo_codes").update(payload).eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    }
    const { id, ...insert } = payload;
    const { data: row, error } = await supabaseAdmin
      .from("promo_codes")
      .insert(insert)
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    return { id: row.id };
  });

export const adminDeletePromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("promo_codes").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
