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

function publicClient() {
  return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

let cachedSiteSettings: { data: SiteSettings; expiresAt: number } | null = null;

export const getSiteSettings = createServerFn({ method: "GET" }).handler(
  async (): Promise<SiteSettings> => {
    const now = Date.now();
    if (cachedSiteSettings && cachedSiteSettings.expiresAt > now) {
      return cachedSiteSettings.data;
    }
    const sb = publicClient();
    const { data, error } = await sb.from("site_settings").select("key, value");
    if (error) throw new Error(error.message);
    const out = { ...DEFAULT_SETTINGS } as any;
    for (const row of data ?? []) {
      out[row.key] = { ...(out[row.key] ?? {}), ...(row.value as any) };
    }
    const settings = out as SiteSettings;
    cachedSiteSettings = { data: settings, expiresAt: now + 60_000 };
    return settings;
  },
);

/**
 * Admin-only variant. The public site_settings SELECT policy only exposes a
 * whitelist of keys (brand, seo, etc). Non-public keys like `emails`, `pathao`,
 * `notifications` are invisible to the anon client, so an admin editor loading
 * via getSiteSettings sees blank defaults after every save. This fn uses the
 * authenticated Supabase client (RLS admin policy) to return the full row set.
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
    const { data, error } = await context.supabase.from("site_settings").select("key, value");
    if (error) throw new Error(error.message);
    const out = { ...DEFAULT_SETTINGS } as any;
    for (const row of data ?? []) {
      out[row.key] = { ...(out[row.key] ?? {}), ...(row.value as any) };
    }
    return out as SiteSettings;
  });

const updateSchema = z.object({
  key: z.string().min(1).max(64),
  value: z.any(),
});

export const adminUpdateSetting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((data: unknown) => updateSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");

    // Appearance overrides are serialised into a stylesheet at runtime, so the
    // free-text colour fields are validated server-side too: a hand-crafted
    // request can never persist anything but a plain colour literal.
    let value = data.value;
    if (data.key === "layout" && value && typeof value === "object") {
      const { sanitizeAppearanceOverride } = await import("@/lib/appearance/validate");
      const layout = { ...(value as Record<string, unknown>) };
      for (const k of ["appearance_overrides", "admin_appearance_overrides"]) {
        if (layout[k] != null) layout[k] = sanitizeAppearanceOverride(layout[k]);
      }
      value = layout;
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("site_settings")
      .upsert({ key: data.key, value }, { onConflict: "key" });
    if (error) throw new Error(error.message);

    cachedSiteSettings = null; // Bust in-memory server cache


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
