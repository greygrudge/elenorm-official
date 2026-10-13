/**
 * Public server function returning the current visitor's server-side
 * profile signals (order count, VIP tier, customer groups, country).
 *
 * Anon-safe: returns zeros for guests. Signed-in callers get scoped
 * counts from their own orders via the authenticated Supabase client.
 * Country is read from the Cloudflare `cf-ipcountry` request header.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { EMPTY_SERVER_PROFILE, type VisitorServerProfile } from "./visitor-context";

const VIP_ORDER_THRESHOLD = 5;
const VIP_SPEND_THRESHOLD_BDT = 25000;
const RETURNING_ORDER_THRESHOLD = 2;

export const getVisitorProfile = createServerFn({ method: "GET" }).handler(
  async (): Promise<VisitorServerProfile> => {
    const req = getRequest();
    const country =
      req?.headers.get("cf-ipcountry")?.toUpperCase() ??
      req?.headers.get("x-vercel-ip-country")?.toUpperCase() ??
      null;

    const auth = req?.headers.get("authorization") ?? "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!token) return { ...EMPTY_SERVER_PROFILE, country };

    // Build an on-demand user-scoped client so RLS applies as the caller.
    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_PUBLISHABLE_KEY!,
      {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
      },
    );

    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user) return { ...EMPTY_SERVER_PROFILE, country };

    const { data: orders } = await supabase
      .from("orders")
      .select("total_bdt,status")
      .eq("user_id", userData.user.id);

    const paidOrders = (orders ?? []).filter(
      (o) => o.status !== "cancelled",
    );
    const orders_count = paidOrders.length;
    const total_spent_bdt = paidOrders.reduce(
      (sum, o) => sum + (Number(o.total_bdt) || 0),
      0,
    );

    // Customer groups come from any tags stored on the profile row (if present).
    let customer_groups: string[] = [];
    try {
      const { data: profile } = await supabase
        .from("profiles")
        .select("*")
        .eq("user_id", userData.user.id)
        .maybeSingle();
      const tags = (profile as { tags?: unknown } | null)?.tags;
      if (Array.isArray(tags)) customer_groups = tags.map(String);
    } catch {
      /* profile.tags column may not exist yet */
    }

    return {
      is_logged_in: true,
      orders_count,
      total_spent_bdt,
      is_returning: orders_count >= RETURNING_ORDER_THRESHOLD,
      is_vip:
        orders_count >= VIP_ORDER_THRESHOLD || total_spent_bdt >= VIP_SPEND_THRESHOLD_BDT,
      customer_groups,
      country,
    };
  },
);
