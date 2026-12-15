/**
 * Server functions to read/write site_settings (brand, layout, SEO, coming-soon).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import type { Database } from "@/integrations/supabase/types";
import { DEFAULT_SETTINGS, type SiteSettings } from "./settings";
import { normalizePolicies, policiesSettingsSchema } from "./policies";
import { isValidClarityId } from "./analytics/clarity";

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/**
 * Recursive plain-object deep merge so nested defaults (e.g. `policies.delivery.dhaka`,
 * `policies.delivery.dispatchCutoff`, `layout.storefront`, `cookie_consent.categories`)
 * are preserved without corrupting array-valued keys into plain objects.
 */
function mergeSettingValue(base: unknown, incoming: unknown): unknown {
  if (Array.isArray(incoming)) return incoming;
  if (!isPlainObject(base) || !isPlainObject(incoming)) return incoming ?? base;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(incoming)) {
    if (v === undefined) continue;
    out[k] =
      isPlainObject(base[k]) && isPlainObject(v) ? mergeSettingValue(base[k], v) : v;
  }
  return out;
}

const ALLOWED_SETTING_KEYS = new Set<string>([
  ...Object.keys(DEFAULT_SETTINGS),
  "shipping",
  "pathao",
  "notifications",
]);

let cachedSiteSettings: { data: SiteSettings; expiresAt: number } | null = null;

export function bustSiteSettingsCache() {
  cachedSiteSettings = null;
}

export const getSiteSettings = createServerFn({ method: "GET" }).handler(
  async (): Promise<SiteSettings> => {
    const now = Date.now();
    if (cachedSiteSettings && cachedSiteSettings.expiresAt > now) {
      return cachedSiteSettings.data;
    }
    const sb = publicClient();
    const { data, error } = await sb.from("site_settings").select("key, value");
    if (error) throw new Error(error.message);
    const out = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
    for (const row of data ?? []) {
      out[row.key] = mergeSettingValue(out[row.key], row.value);
    }
    out.policies = normalizePolicies(out.policies);
    const settings = out as unknown as SiteSettings;
    cachedSiteSettings = { data: settings, expiresAt: now + 60_000 };
    return settings;
  },
);

/**
 * Admin-only variant. The public site_settings SELECT policy only exposes a
 * whitelist of keys (brand, seo, etc). Non-public keys like `emails`, `pathao`,
 * `notifications`, `documents`, `admin_mobile`, `shipping` are invisible to the
 * anon client, so an admin editor loading via getSiteSettings sees blank
 * defaults after every save. This fn uses the authenticated Supabase client
 * (RLS admin policy) to return the full row set.
 */
export const getAdminSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SiteSettings> => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "read",
    });
    if (!ok) throw new Error("Forbidden");
    const { getUserRolesAdmin } = await import("./authz.server");
    const roles = await getUserRolesAdmin(context.userId);
    const isAdminOrOwner = roles.includes("admin") || roles.includes("owner");

    const { data, error } = await context.supabase.from("site_settings").select("key, value");
    if (error) throw new Error(error.message);
    const out = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
    const ADMIN_ONLY_SETTING_KEYS = new Set(["pathao", "pathao_token", "alerting"]);
    for (const row of data ?? []) {
      if (!isAdminOrOwner && ADMIN_ONLY_SETTING_KEYS.has(row.key)) continue;
      if (row.key === "analytics" && isPlainObject(row.value)) {
        const sanitizedAnalytics = { ...row.value };
        delete sanitizedAnalytics.meta_capi_token;
        out[row.key] = mergeSettingValue(out[row.key], sanitizedAnalytics);
        continue;
      }
      out[row.key] = mergeSettingValue(out[row.key], row.value);
    }
    out.policies = normalizePolicies(out.policies);
    return out as unknown as SiteSettings;
  });

const updateSchema = z.object({
  key: z.string().min(1).max(64),
  value: z.any(),
});

export const adminUpdateSetting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => updateSchema.parse(data))
  .handler(async ({ data, context }) => {
    if (!ALLOWED_SETTING_KEYS.has(data.key)) {
      throw new Error(`Unsupported settings key: ${data.key}`);
    }
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");

    // Appearance overrides, presets, color modes, history, and layout config
    // are serialised into stylesheets / storefront DOM at runtime, so every field
    // is strictly allow-list validated server-side.
    let value = data.value;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.key === "layout" && value && typeof value === "object") {
      const {
        sanitizeAppearanceHistory,
        sanitizeAppearanceOverride,
        sanitizeColorMode,
        sanitizeCustomPresets,
        sanitizeLayoutStorefrontConfig,
      } = await import("@/lib/appearance/validate");
      const layout = { ...(value as Record<string, unknown>) };
      for (const k of ["appearance_overrides", "admin_appearance_overrides"]) {
        if (layout[k] != null) layout[k] = sanitizeAppearanceOverride(layout[k]);
      }
      if (layout.color_mode != null) layout.color_mode = sanitizeColorMode(layout.color_mode);
      if (layout.admin_color_mode != null) {
        layout.admin_color_mode = sanitizeColorMode(layout.admin_color_mode);
      }
      if (layout.custom_presets != null) {
        layout.custom_presets = sanitizeCustomPresets(layout.custom_presets);
      }
      if (layout.storefront != null) {
        layout.storefront = sanitizeLayoutStorefrontConfig(layout.storefront);
      }

      // Record up to 10 appearance snapshots automatically on layout saves
      // (unless the caller already passed an updated history list, e.g. rollback).
      let history = sanitizeAppearanceHistory(layout.appearance_history);
      if (history.length === 0) {
        const { data: existingRow } = await supabaseAdmin
          .from("site_settings")
          .select("value")
          .eq("key", "layout")
          .maybeSingle();
        const prevLayout = (existingRow?.value ?? {}) as Record<string, unknown>;
        history = sanitizeAppearanceHistory(prevLayout.appearance_history);
      }

      const nextSnapshot = {
        id: `snap_${Date.now().toString(36)}`,
        timestamp: new Date().toISOString(),
        actor: context.userId,
        surface: "storefront" as const,
        theme: typeof layout.theme === "string" && layout.theme.trim() ? layout.theme : "classic",
        override: (layout.appearance_overrides as any) ?? {},
        storefront: (layout.storefront as any) ?? undefined,
      };
      const prevTop = history[0];
      const sameAsTop =
        prevTop &&
        prevTop.theme === nextSnapshot.theme &&
        JSON.stringify(prevTop.override ?? {}) === JSON.stringify(nextSnapshot.override) &&
        JSON.stringify(prevTop.storefront ?? {}) === JSON.stringify(nextSnapshot.storefront ?? {});
      if (!sameAsTop) {
        history = [nextSnapshot, ...history].slice(0, 10);
      }
      layout.appearance_history = history;
      value = layout;
    }

    if (data.key === "policies") {
      value = policiesSettingsSchema.parse(value);
    }

    if (data.key === "analytics" && isPlainObject(value)) {
      const nextAnalytics = { ...value };
      // Never persist secret tokens inside public `site_settings.analytics`.
      delete nextAnalytics.meta_capi_token;
      const rawClarity =
        typeof nextAnalytics.clarity_id === "string" ? nextAnalytics.clarity_id.trim() : "";
      if (rawClarity && !isValidClarityId(rawClarity)) {
        throw new Error(
          "Microsoft Clarity ID must be 6–20 alphanumeric characters (no spaces or symbols).",
        );
      }
      const { isSafeAnalyticsId } = await import("./ssrf-rules");
      for (const field of [
        "gtm_id",
        "ga4_measurement_id",
        "meta_pixel_id",
        "tiktok_pixel_id",
      ] as const) {
        const rawId = typeof nextAnalytics[field] === "string" ? nextAnalytics[field].trim() : "";
        if (!isSafeAnalyticsId(field, rawId)) {
          throw new Error(`Invalid analytics identifier format for ${field}.`);
        }
        nextAnalytics[field] = rawId;
      }
      nextAnalytics.clarity_id = rawClarity;
      value = nextAnalytics;
    }

    const { error } = await supabaseAdmin
      .from("site_settings")
      .upsert({ key: data.key, value }, { onConflict: "key" });
    if (error) throw new Error(error.message);

    // Keep legacy `returns.window_hours` and `policies.returns.windowHours` in sync.
    if (data.key === "policies") {
      const parsedPolicies = value as ReturnType<typeof policiesSettingsSchema.parse>;
      await supabaseAdmin
        .from("site_settings")
        .upsert(
          { key: "returns", value: { window_hours: parsedPolicies.returns.windowHours } },
          { onConflict: "key" },
        );
    } else if (data.key === "returns" && isPlainObject(value)) {
      const hours = Number(value.window_hours);
      if (Number.isFinite(hours) && hours >= 0) {
        const { data: existingPolicies } = await supabaseAdmin
          .from("site_settings")
          .select("value")
          .eq("key", "policies")
          .maybeSingle();
        const currentPolicies = normalizePolicies(existingPolicies?.value);
        currentPolicies.returns.windowHours = Math.min(720, Math.round(hours));
        await supabaseAdmin
          .from("site_settings")
          .upsert({ key: "policies", value: currentPolicies }, { onConflict: "key" });
      }
    }

    cachedSiteSettings = null; // Bust in-memory server cache

    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "settings.update",
        entity: "site_settings",
        entity_id: data.key,
        meta: { key: data.key },
      });
    } catch (e) {
      console.warn("[settings] activity log skipped:", (e as Error).message);
    }

    // System push: settings changed. Debounced per-key over 10 min so a burst
    // of edits on the same section collapses to one alert.
    try {
      const { sendNotification } = await import("./notifications.server");
      await sendNotification({
        category: "system",
        event_type: "settings.updated",
        title: `Settings updated · ${data.key}`,
        body: `The "${data.key}" settings were changed.`,
        url: `/admin/settings`,
        tag: `settings:${data.key}`,
        debounce_key: `settings:${data.key}:${context.userId}`,
        debounce_window_seconds: 600,
        debounce_summary: `${data.key} changed {count} times in the last 10 minutes.`,
        meta: { key: data.key, actor_user_id: context.userId },
      });
    } catch (e) {
      console.warn("[settings] update push skipped:", (e as Error).message);
    }
    return { ok: true };
  });
