/**
 * Server functions for payment methods config. LOCKED — do not modify without explicit permission.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

async function assertAdmin(supabase: any, userId: string, mode: "read" | "write" = "write") {
  const { data, error } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "payment_methods",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

export type PaymentMethod = {
  id: string;
  code: string;
  name: string;
  enabled: boolean;
  sort_order: number;
  instructions: string | null;
  account_number: string | null;
  account_type: string | null;
  qr_image_url: string | null;
  recommended: boolean;
  requires_txn: boolean;
};

export const listPaymentMethods = createServerFn({ method: "GET" }).handler(
  async (): Promise<PaymentMethod[]> => {
    // payment_methods contains personal account numbers; not publicly readable.
    // Fetch via service-role and return only enabled methods to the checkout page.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("payment_methods")
      .select(
        "id, code, name, enabled, sort_order, instructions, account_number, account_type, qr_image_url, recommended, requires_txn",
      )
      .eq("enabled", true)
      .order("sort_order");
    if (error) throw new Error(error.message);
    // Feature flags (`cash_on_delivery`, `bkash_payments`) act as an instant
    // kill-switch on top of the stored config — see payment-flags.server.ts.
    const { filterAllowedPaymentMethods } = await import("./payment-flags.server");
    return (await filterAllowedPaymentMethods((data ?? []) as PaymentMethod[])) as PaymentMethod[];
  },
);


export const adminListPaymentMethods = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.supabase, context.userId, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("payment_methods")
      .select("*")
      .order("sort_order");
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const pmSchema = z.object({
  id: z.string().uuid().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9_-]+$/),
  name: z.string().trim().min(2).max(80),
  enabled: z.boolean(),
  sort_order: z.number().int().min(0).max(999),
  instructions: z.string().max(4000).optional().nullable(),
  account_number: z.string().max(80).optional().nullable(),
  account_type: z.string().max(40).optional().nullable(),
  qr_image_url: z.string().url().max(2000).optional().nullable().or(z.literal("")),
  recommended: z.boolean(),
  requires_txn: z.boolean(),
});

export const adminUpsertPaymentMethod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => pmSchema.parse(data))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const payload: any = { ...data };
    if (payload.qr_image_url === "") payload.qr_image_url = null;
    if (data.id) {
      const { error } = await supabaseAdmin
        .from("payment_methods")
        .update(payload)
        .eq("id", data.id);
      if (error) throw new Error(error.message);
      return { id: data.id };
    } else {
      const { id, ...insert } = payload;
      const { data: row, error } = await supabaseAdmin
        .from("payment_methods")
        .insert(insert)
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      return { id: row.id };
    }
  });

export const adminDeletePaymentMethod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: { id: string }) => data)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("payment_methods").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
