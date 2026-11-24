/**
 * Welcome offer — resolves the first-time-visitor discount that the
 * `welcome_discount` feature flag points at.
 *
 * The flag's JSON config carries `{ "code": "WELCOME10", "headline": "...",
 * "subline": "..." }`. The code is then verified against `promo_codes` so the
 * storefront never advertises a discount that checkout would reject: inactive,
 * expired, not-yet-started or fully-redeemed codes resolve to `enabled: false`.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";

export type WelcomeOffer = {
  enabled: boolean;
  code: string | null;
  headline: string;
  subline: string;
  discount_type: "fixed" | "percent" | null;
  discount_value: number | null;
  min_order_bdt: number | null;
  ends_at: string | null;
};

const DISABLED: WelcomeOffer = {
  enabled: false,
  code: null,
  headline: "",
  subline: "",
  discount_type: null,
  discount_value: null,
  min_order_bdt: null,
  ends_at: null,
};

export const getWelcomeOffer = createServerFn({ method: "GET" }).handler(
  async (): Promise<WelcomeOffer> => {
    const { isFlagOn } = await import("./feature-flags.server");
    // Both switches must be on: the offer itself, and the promo engine that
    // would have to honour the code at checkout.
    if (!(await isFlagOn("welcome_discount"))) return DISABLED;
    if (!(await isFlagOn("promo_codes"))) return DISABLED;

    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_PUBLISHABLE_KEY!,
      { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
    );
    const { data: flag } = await supabase
      .from("feature_flags_public")
      .select("config")
      .eq("key", "welcome_discount")
      .maybeSingle();

    const cfg = ((flag?.config ?? {}) as Record<string, unknown>) || {};
    const code = String(cfg.code ?? "")
      .trim()
      .toUpperCase();
    if (!code) return DISABLED;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: promo } = await supabaseAdmin
      .from("promo_codes")
      .select(
        "id, code, description, discount_type, discount_value, min_order_bdt, starts_at, ends_at, max_uses, active",
      )
      .ilike("code", code)
      .maybeSingle();
    if (!promo || !promo.active) return DISABLED;

    const now = Date.now();
    if (promo.starts_at && new Date(promo.starts_at).getTime() > now) return DISABLED;
    if (promo.ends_at && new Date(promo.ends_at).getTime() < now) return DISABLED;
    if (promo.max_uses) {
      const { count } = await supabaseAdmin
        .from("promo_redemptions")
        .select("id", { count: "exact", head: true })
        .eq("promo_code_id", promo.id);
      if ((count ?? 0) >= promo.max_uses) return DISABLED;
    }

    const value =
      promo.discount_type === "percent"
        ? `${promo.discount_value}% off`
        : `৳${promo.discount_value} off`;

    return {
      enabled: true,
      code: promo.code,
      headline: String(cfg.headline ?? `Take ${value} your first order`),
      subline: String(
        cfg.subline ?? promo.description ?? "Join the ELENORM list and use this code at checkout.",
      ),
      discount_type: promo.discount_type as "fixed" | "percent",
      discount_value: promo.discount_value,
      min_order_bdt: promo.min_order_bdt ?? null,
      ends_at: promo.ends_at ?? null,
    };
  },
);
