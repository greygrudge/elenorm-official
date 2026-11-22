/**
 * PWA settings — public read + admin read/update/publish server functions.
 * Powers the dynamic web app manifest, offline page, install prompt, and
 * notification branding. All controls in Admin → PWA map to real runtime
 * effects here.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

const hex = z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Must be a hex color");
const optionalUrl = z.string().url().or(z.literal("")).nullable().optional();

const updateSchema = z.object({
  app_name: z.string().min(1).max(80),
  short_name: z.string().min(1).max(24),
  description: z.string().min(1).max(400),
  lang: z.string().min(2).max(10),
  version: z.string().max(40).nullable().optional(),
  category: z.string().max(40).nullable().optional(),

  icon_src_url: optionalUrl,
  icon_192_url: optionalUrl,
  icon_512_url: optionalUrl,
  icon_maskable_url: optionalUrl,
  apple_touch_url: optionalUrl,
  notification_icon_url: optionalUrl,
  notification_badge_url: optionalUrl,
  favicon_url: optionalUrl,

  splash_bg: hex,
  splash_logo_url: optionalUrl,
  splash_text: z.string().max(120).nullable().optional(),
  splash_theme: z.enum(["light", "dark"]),

  theme_color: hex,
  background_color: hex,
  status_bar_color: hex,
  nav_bar_color: hex,
  theme_color_dark: hex,
  background_color_dark: hex,

  install_prompt_enabled: z.boolean(),
  install_banner_enabled: z.boolean(),
  prompt_after_first_visit: z.boolean(),
  prompt_after_first_order: z.boolean(),
  prompt_after_signin: z.boolean(),
  prompt_after_notifications: z.boolean(),

  notification_accent: hex,
  default_notification_title: z.string().min(1).max(60),
  notification_sound_url: optionalUrl,

  offline_logo_url: optionalUrl,
  offline_message: z.string().min(1).max(400),
  offline_retry_label: z.string().min(1).max(40),
  offline_illustration_url: optionalUrl,
  offline_bg: hex,
  offline_fg: hex,

  display: z.enum(["standalone", "minimal-ui", "fullscreen", "browser"]),
  orientation: z.enum(["portrait", "landscape", "any"]),
  start_url: z.string().min(1).max(200),
  scope: z.string().min(1).max(200),
});

export type PwaSettingsInput = z.infer<typeof updateSchema>;

let cachedPwaSettings: { data: any; expiresAt: number } | null = null;

/** Public read — used by the manifest route, offline page, install prompt. */
export const getPwaSettings = createServerFn({ method: "GET" }).handler(async () => {
  const now = Date.now();
  if (cachedPwaSettings && cachedPwaSettings.expiresAt > now) {
    return cachedPwaSettings.data;
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("pwa_settings" as any)
    .select("*")
    .eq("id", "singleton")
    .maybeSingle();
  if (error) throw new Error(error.message);
  cachedPwaSettings = { data, expiresAt: now + 60_000 };
  return data as any;
});

export const adminGetPwaSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "read",
    });
    if (!allowed) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("pwa_settings" as any)
      .select("*")
      .eq("id", "singleton")
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as any;
  });

export const adminUpdatePwaSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("pwa_settings" as any)
      .update({ ...data, updated_by: context.userId })
      .eq("id", "singleton");
    if (error) throw new Error(error.message);
    cachedPwaSettings = null;
    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "pwa.settings.update",
        entity: "pwa_settings",
        entity_id: "singleton",
      });
    } catch {}
    return { ok: true };
  });

export const adminPublishPwa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        note: z.string().max(200).optional(),
        origin: z.string().url().optional(),
        skip_verification: z.boolean().optional(),
      })
      .default({})
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Snapshot the current live settings BEFORE applying draft (used for rollback)
    const { data: live } = await supabaseAdmin
      .from("pwa_settings" as any)
      .select("*")
      .eq("id", "singleton")
      .maybeSingle();
    if (live) {
      await supabaseAdmin.from("pwa_settings_history" as any).insert({
        snapshot: live,
        note: data.note ?? null,
        published_by: context.userId,
      });
    }

    // If draft exists, apply it to live
    const { data: draft } = await supabaseAdmin
      .from("pwa_settings_draft" as any)
      .select("data")
      .eq("id", "singleton")
      .maybeSingle();
    if (draft && (draft as any).data && Object.keys((draft as any).data).length > 0) {
      const patch = { ...(draft as any).data };
      delete patch.id;
      delete patch.updated_at;
      delete patch.updated_by;
      await supabaseAdmin
        .from("pwa_settings" as any)
        .update({ ...patch, updated_by: context.userId })
        .eq("id", "singleton");
    }

    const now = new Date().toISOString();
    const { error } = await supabaseAdmin
      .from("pwa_settings" as any)
      .update({ last_published_at: now, updated_by: context.userId })
      .eq("id", "singleton");
    if (error) throw new Error(error.message);

    // End-to-end verification: fetch the live manifest and probe every icon.
    // If verification fails, restore the previous live snapshot so the
    // published state never diverges from a valid, browser-usable manifest.
    let verification: any = null;
    if (!data.skip_verification && data.origin) {
      const { verifyManifest } = await import("@/lib/pwa-verify.server");
      try {
        verification = await verifyManifest(data.origin);
      } catch (e: any) {
        verification = {
          ok: false,
          errors: [e?.message ?? "Verification threw"],
          warnings: [],
          checks: [],
          manifest: null,
          manifestUrl: `${data.origin}/manifest.webmanifest`,
          fetchedAt: new Date().toISOString(),
        };
      }

      if (!verification.ok && live) {
        const restore = { ...(live as any) };
        delete restore.id;
        delete restore.updated_at;
        await supabaseAdmin
          .from("pwa_settings" as any)
          .update({ ...restore, updated_by: context.userId })
          .eq("id", "singleton");
      }
    }

    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: verification && !verification.ok ? "pwa.publish.rolled_back" : "pwa.publish",
        entity: "pwa_settings",
        entity_id: "singleton",
      });
    } catch {}

    if (verification && !verification.ok) {
      return {
        ok: false,
        published_at: null,
        rolled_back: true,
        verification,
      };
    }
    return { ok: true, published_at: now, rolled_back: false, verification };
  });

export const adminVerifyPwaManifest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ origin: z.string().url() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "read",
    });
    if (!allowed) throw new Error("Forbidden");
    const { verifyManifest } = await import("@/lib/pwa-verify.server");
    return verifyManifest(data.origin);
  });

// ── Draft workflow ─────────────────────────────────────────────────────────

export const adminGetPwaDraft = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "read",
    });
    if (!allowed) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("pwa_settings_draft" as any)
      .select("*")
      .eq("id", "singleton")
      .maybeSingle();
    return (data as any) ?? null;
  });

export const adminSavePwaDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("pwa_settings_draft" as any)
      .upsert({ id: "singleton", data, updated_by: context.userId });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adminDiscardPwaDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Reset draft to mirror live
    const { data: live } = await supabaseAdmin
      .from("pwa_settings" as any)
      .select("*")
      .eq("id", "singleton")
      .maybeSingle();
    await supabaseAdmin
      .from("pwa_settings_draft" as any)
      .upsert({ id: "singleton", data: live ?? {}, updated_by: context.userId });
    return { ok: true };
  });

// ── History + rollback ────────────────────────────────────────────────────

export const adminListPwaHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await isStaff(context))) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("pwa_settings_history" as any)
      .select("id, note, published_by, published_at")
      .order("published_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    return (data ?? []) as any[];
  });

export const adminGetPwaHistoryEntry = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    if (!(await isStaff(context))) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row, error } = await supabaseAdmin
      .from("pwa_settings_history" as any)
      .select("*")
      .eq("id", data.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return row as any;
  });

export const adminRollbackPwa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Fetch snapshot
    const { data: entry } = await supabaseAdmin
      .from("pwa_settings_history" as any)
      .select("snapshot")
      .eq("id", data.id)
      .maybeSingle();
    if (!entry) throw new Error("Snapshot not found");
    const snap = { ...(entry as any).snapshot };
    delete snap.updated_at;
    delete snap.updated_by;

    // Snapshot current live first
    const { data: live } = await supabaseAdmin
      .from("pwa_settings" as any)
      .select("*")
      .eq("id", "singleton")
      .maybeSingle();
    if (live) {
      await supabaseAdmin.from("pwa_settings_history" as any).insert({
        snapshot: live,
        note: `Auto-snapshot before rollback to ${data.id}`,
        published_by: context.userId,
      });
    }

    const { error } = await supabaseAdmin
      .from("pwa_settings" as any)
      .update({ ...snap, updated_by: context.userId, last_published_at: new Date().toISOString() })
      .eq("id", "singleton");
    if (error) throw new Error(error.message);
    cachedPwaSettings = null;
    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "pwa.rollback",
        entity: "pwa_settings_history",
        entity_id: data.id,
      });
    } catch {}
    return { ok: true };
  });

// ── Shortcuts ──────────────────────────────────────────────────────────────

const shortcutSchema = z.object({
  id: z.string().uuid().optional(),
  label: z.string().min(1).max(60),
  short_label: z.string().max(30).nullable().optional(),
  url: z.string().min(1).max(200),
  description: z.string().max(200).nullable().optional(),
  icon_url: z.string().url().or(z.literal("")).nullable().optional(),
  sort_order: z.number().int().min(0).default(0),
  enabled: z.boolean().default(true),
});

export const listPwaShortcuts = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("pwa_shortcuts" as any)
    .select("*")
    .order("sort_order", { ascending: true });
  return (data ?? []) as any[];
});

export const adminUpsertShortcut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => shortcutSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("pwa_shortcuts" as any).upsert(data);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adminDeleteShortcut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("pwa_shortcuts" as any).delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adminReorderShortcuts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ order: z.array(z.string().uuid()).max(50) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    for (let i = 0; i < data.order.length; i++) {
      await supabaseAdmin
        .from("pwa_shortcuts" as any)
        .update({ sort_order: i })
        .eq("id", data.order[i]);
    }
    return { ok: true };
  });

// ── Screenshots ────────────────────────────────────────────────────────────

const screenshotSchema = z.object({
  id: z.string().uuid().optional(),
  url: z.string().url(),
  form_factor: z.enum(["mobile", "desktop", "wide", "narrow"]).default("mobile"),
  orientation: z.enum(["portrait", "landscape", "any"]).default("portrait"),
  label: z.string().max(120).nullable().optional(),
  width: z.number().int().positive().nullable().optional(),
  height: z.number().int().positive().nullable().optional(),
  sort_order: z.number().int().min(0).default(0),
  enabled: z.boolean().default(true),
});

export const listPwaScreenshots = createServerFn({ method: "GET" }).handler(async () => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("pwa_screenshots" as any)
    .select("*")
    .order("sort_order", { ascending: true });
  return (data ?? []) as any[];
});

export const adminUpsertScreenshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => screenshotSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("pwa_screenshots" as any).upsert(data);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adminDeleteScreenshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("pwa_screenshots" as any).delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const adminReorderScreenshots = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ order: z.array(z.string().uuid()).max(50) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    for (let i = 0; i < data.order.length; i++) {
      await supabaseAdmin
        .from("pwa_screenshots" as any)
        .update({ sort_order: i })
        .eq("id", data.order[i]);
    }
    return { ok: true };
  });

// ── Analytics: install/push event capture (public insert) ─────────────────

export const recordPwaInstallEvent = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        event: z.enum(["shown", "dismissed", "accepted", "installed", "uninstalled"]),
        ua: z.string().max(500).optional(),
        meta: z.record(z.string(), z.any()).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("pwa_install_events" as any).insert({
      event: data.event,
      ua: data.ua ?? null,
      meta: data.meta ?? null,
    });
    return { ok: true };
  });

export const recordPwaPushEvent = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        event: z.enum([
          "permission_granted",
          "permission_denied",
          "subscribed",
          "unsubscribed",
          "failed",
          "sent",
          "opened",
          "dismissed",
        ]),
        meta: z.record(z.string(), z.any()).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("pwa_push_events" as any).insert({
      event: data.event,
      meta: data.meta ?? null,
    });
    return { ok: true };
  });

// ── Analytics: staff aggregations ──────────────────────────────────────────

async function isStaff(context: { userId: string; supabase: any }): Promise<boolean> {
  const { data } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
  return !!data;
}

export const adminGetPwaAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ days: z.number().int().min(1).max(90).default(14) }).default({ days: 14 }).parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    if (!(await isStaff(context))) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const since = new Date(Date.now() - data.days * 86400_000).toISOString();

    const [installs, pushes] = await Promise.all([
      supabaseAdmin
        .from("pwa_install_events" as any)
        .select("event, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: true }),
      supabaseAdmin
        .from("pwa_push_events" as any)
        .select("event, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: true }),
    ]);

    function bucket(rows: any[] | null) {
      const totals: Record<string, number> = {};
      const daily: Record<string, Record<string, number>> = {};
      for (const r of rows ?? []) {
        totals[r.event] = (totals[r.event] ?? 0) + 1;
        const day = String(r.created_at).slice(0, 10);
        daily[day] ??= {};
        daily[day][r.event] = (daily[day][r.event] ?? 0) + 1;
      }
      return { totals, daily };
    }

    return {
      installs: bucket(installs.data as any[]),
      pushes: bucket(pushes.data as any[]),
      days: data.days,
    };
  });

// ── Web Push Broadcast Engine ───────────────────────────────────────────────

const broadcastSchema = z.object({
  title: z.string().min(1).max(80),
  body: z.string().min(1).max(250),
  url: z.string().max(300).optional(),
  target: z.enum(["all", "customers", "admins"]).default("all"),
});

export const adminBroadcastPushNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => broadcastSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: isStaffUser } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
    if (!isStaffUser) throw new Error("Forbidden");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getApiKey } = await import("./api-keys.server");
    const { normalizeVapidPrivateKey } = await import("./push.server");
    const { buildPushPayload } = await import("@block65/webcrypto-web-push");
    const { fetchWithTimeout } = await import("./http.server");

    const pub = await getApiKey("VAPID_PUBLIC_KEY");
    const priv = normalizeVapidPrivateKey(await getApiKey("VAPID_PRIVATE_KEY"));
    const subject = (await getApiKey("VAPID_SUBJECT")) ?? "mailto:hello@elenormbd.shop";

    if (!pub || !priv) {
      throw new Error("VAPID keys are not configured in api_keys or environment.");
    }

    const vapid = { subject, publicKey: pub, privateKey: priv };
    const subscriptions: Array<{ endpoint: string; p256dh: string; auth: string }> = [];

    if (data.target === "all" || data.target === "customers") {
      const { data: custSubs } = await supabaseAdmin
        .from("customer_push_subscriptions")
        .select("endpoint, p256dh, auth")
        .limit(1000);
      if (custSubs) subscriptions.push(...(custSubs as any[]));
    }

    if (data.target === "all" || data.target === "admins") {
      const { data: adminSubs } = await supabaseAdmin
        .from("admin_push_subscriptions")
        .select("endpoint, p256dh, auth")
        .limit(200);
      if (adminSubs) subscriptions.push(...(adminSubs as any[]));
    }

    let sent = 0;
    let failed = 0;

    const payload = JSON.stringify({
      title: data.title,
      body: data.body,
      url: data.url || "/",
      icon: "/pwa/icon-192.png",
      badge: "/pwa/badge.png",
    });

    for (const sub of subscriptions) {
      try {
        const pushSub = {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
          expirationTime: null,
        };
        const built = await buildPushPayload(
          { data: payload, options: { ttl: 60 } },
          pushSub,
          vapid,
        );
        const res = await fetchWithTimeout(
          sub.endpoint,
          {
            method: built.method,
            headers: built.headers as any,
            body: built.body as BodyInit,
          },
          8000,
          "pwa.broadcast_push",
        );
        if (res.ok || res.status === 201) {
          sent++;
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
    }

    await supabaseAdmin.from("pwa_push_events").insert({
      event: "sent",
      meta: {
        title: data.title,
        body: data.body,
        target: data.target,
        sent,
        failed,
        total: subscriptions.length,
      },
    });

    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "pwa.push_broadcast",
        entity: "pwa_push_events",
        meta: { title: data.title, target: data.target, sent, failed },
      });
    } catch {}

    return { sent, failed, total: subscriptions.length };
  });

export const adminBumpPwaCacheVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: current } = await supabaseAdmin
      .from("pwa_settings")
      .select("version")
      .eq("id", "singleton")
      .maybeSingle();

    const currentVer = current?.version || "1.0.0";
    const parts = currentVer.split(".");
    let nextVer = "";
    if (parts.length >= 3 && !isNaN(Number(parts[2]))) {
      nextVer = `${parts[0]}.${parts[1]}.${Number(parts[2]) + 1}`;
    } else {
      nextVer = `${currentVer}.${Date.now().toString().slice(-4)}`;
    }

    const { error } = await supabaseAdmin
      .from("pwa_settings")
      .update({
        version: nextVer,
        last_published_at: new Date().toISOString(),
        updated_by: context.userId,
      })
      .eq("id", "singleton");

    if (error) throw new Error(error.message);

    try {
      const { logAdminActivity } = await import("@/lib/admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "pwa.cache_version_bump",
        entity: "pwa_settings",
        entity_id: "singleton",
        meta: { previous: currentVer, next: nextVer },
      });
    } catch {}

    return { success: true, version: nextVer };
  });

