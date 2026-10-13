/**
 * Server functions for the signed-in customer's account page: load profile, save details, list my orders, attach guest orders by email.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

// --- profile ---

const profileSchema = z.object({
  display_name: z.string().trim().max(120).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(500).nullable().optional(),
  district: z.string().trim().max(80).nullable().optional(),
  area: z.string().trim().max(40).nullable().optional(),
  postal_code: z.string().trim().max(20).nullable().optional(),
  pathao_city_id: z.number().int().nullable().optional(),
  pathao_city_name: z.string().trim().max(120).nullable().optional(),
  pathao_zone_id: z.number().int().nullable().optional(),
  pathao_zone_name: z.string().trim().max(120).nullable().optional(),
  pathao_area_id: z.number().int().nullable().optional(),
  pathao_area_name: z.string().trim().max(120).nullable().optional(),
});

export const getMyAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId, claims } = context as any;
    const email: string | null = (claims?.email as string | undefined) ?? null;

    // Ensure profile row exists (idempotent — trigger creates on signup, but old accounts may not have one)
    const { data: existing, error: existingErr } = await supabase
      .from("profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    if (existingErr) {
      console.error("[account.getMyAccount] profiles select failed", {
        userId,
        email,
        code: existingErr.code,
        message: existingErr.message,
        details: existingErr.details,
      });
    }
    let profile = existing;
    if (!existing) {
      const { data: created, error: insertErr } = await supabase
        .from("profiles")
        .insert({
          user_id: userId,
          display_name: (claims?.user_metadata as any)?.full_name ?? null,
        })
        .select("*")
        .single();
      if (insertErr) {
        console.error("[account.getMyAccount] profiles insert failed", {
          userId,
          email,
          code: insertErr.code,
          message: insertErr.message,
          details: insertErr.details,
        });
      }
      profile = created;
    }

    // Attach any past guest orders that share our email (safe RPC; scoped to auth.uid)
    // Gated by the `guest_order_claim` feature flag.
    let attached = 0;
    try {
      const { isFlagOn } = await import("./feature-flags.server");
      if (await isFlagOn("guest_order_claim")) {
        const { data: n } = await supabase.rpc("attach_my_orders");
        if (typeof n === "number") attached = n;
      }
    } catch (e) {
      console.error("[account.getMyAccount] attach_my_orders RPC failed", {
        userId,
        email,
        message: (e as Error).message,
      });
    }

    // List orders visible to the user (RLS handles user_id OR email match)
    const { data: orders, error } = await supabase
      .from("orders")
      .select(
        "id, order_number, customer_name, email, phone, total_bdt, status, payment_status, created_at",
      )
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      console.error("[account.getMyAccount] orders select failed", {
        userId,
        email,
        role: "authenticated",
        query:
          "orders.select(id,order_number,customer_name,email,phone,total_bdt,status,payment_status,created_at).order(created_at desc).limit(50)",
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      throw new Error(error.message);
    }

    return {
      email,
      profile,
      orders: orders ?? [],
      attached,
    };
  });

export const updateMyProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => profileSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const patch: any = {};
    for (const [k, v] of Object.entries(data)) {
      const s = typeof v === "string" ? v.trim() : v;
      patch[k] = s === "" ? null : (s ?? null);
    }
    // Upsert to be safe for pre-existing accounts without a profile row
    const { error } = await supabase
      .from("profiles")
      .upsert({ user_id: userId, ...patch }, { onConflict: "user_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const attachMyOrders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("guest_order_claim"))) return { attached: 0 };
    const { data, error } = await supabase.rpc("attach_my_orders");
    if (error) throw new Error(error.message);
    return { attached: (data as number | null) ?? 0 };
  });
