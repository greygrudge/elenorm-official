/**
 * PWA settings — public read + admin read/update/publish server functions.
 *
 * Thin RPC layer; business logic resides in `src/lib/pwa.server.ts`.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { boundedMetaRecord } from "./request-guards";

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

const shortcutSchema = z.object({
  id: z.string().uuid().optional(),
  label: z.string().min(1).max(60),
  short_label: z.string().max(30).nullable().optional(),
  url: z.string().min(1).max(200),
  description: z.string().max(200).nullable().optional(),
  icon_url: optionalUrl,
  sort_order: z.number().int().min(0).default(0),
  enabled: z.boolean().default(true),
});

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

const broadcastSchema = z.object({
  title: z.string().min(1).max(80),
  body: z.string().min(1).max(250),
  url: z.string().max(300).optional(),
  target: z.enum(["all", "customers", "admins"]).default("all"),
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const getPwaSettings = createServerFn({ method: "GET" }).handler(async (): Promise<any> => {
  const { getPwaSettingsServer } = await import("./pwa.server");
  return getPwaSettingsServer();
});

export const adminGetPwaSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  .handler(async ({ context }): Promise<any> => {
    const { adminGetPwaSettingsServer } = await import("./pwa.server");
    return adminGetPwaSettingsServer(context);
  });

export const adminUpdatePwaSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { adminUpdatePwaSettingsServer } = await import("./pwa.server");
    return adminUpdatePwaSettingsServer(context, data);
  });

export const adminPublishPwa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        note: z.string().max(200).optional(),
        origin: z.string().url().optional(),
        skip_verification: z.boolean().optional(),
      })
      .default({})
      .parse(d ?? {}),
  )
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  .handler(async ({ data, context }): Promise<any> => {
    const { adminPublishPwaServer } = await import("./pwa.server");
    return adminPublishPwaServer(context, data);
  });

export const adminVerifyPwaManifest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ origin: z.string().url() }).parse(d))
  .handler(async ({ data, context }) => {
    const { adminVerifyPwaManifestServer } = await import("./pwa.server");
    return adminVerifyPwaManifestServer(context, data.origin);
  });

export const adminGetPwaDraft = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  .handler(async ({ context }): Promise<any> => {
    const { adminGetPwaDraftServer } = await import("./pwa.server");
    return adminGetPwaDraftServer(context);
  });

export const adminSavePwaDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { adminSavePwaDraftServer } = await import("./pwa.server");
    return adminSavePwaDraftServer(context, data);
  });

export const adminDiscardPwaDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { adminDiscardPwaDraftServer } = await import("./pwa.server");
    return adminDiscardPwaDraftServer(context);
  });

export const adminListPwaHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  .handler(async ({ context }): Promise<any[]> => {
    const { adminListPwaHistoryServer } = await import("./pwa.server");
    return adminListPwaHistoryServer(context);
  });

export const adminGetPwaHistoryEntry = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  .handler(async ({ data, context }): Promise<any> => {
    const { adminGetPwaHistoryEntryServer } = await import("./pwa.server");
    return adminGetPwaHistoryEntryServer(context, data.id);
  });

export const adminRollbackPwa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { adminRollbackPwaServer } = await import("./pwa.server");
    return adminRollbackPwaServer(context, data.id);
  });

export const listPwaShortcuts = createServerFn({ method: "GET" }).handler(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async (): Promise<any[]> => {
    const { listPwaTableServer } = await import("./pwa.server");
    return listPwaTableServer("pwa_shortcuts");
  },
);

export const adminUpsertShortcut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => shortcutSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { upsertPwaTableRowServer } = await import("./pwa.server");
    return upsertPwaTableRowServer(context, "pwa_shortcuts", data);
  });

export const adminDeleteShortcut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { deletePwaTableRowServer } = await import("./pwa.server");
    return deletePwaTableRowServer(context, "pwa_shortcuts", data.id);
  });

export const adminReorderShortcuts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ order: z.array(z.string().uuid()).max(50) }).parse(d))
  .handler(async ({ data, context }) => {
    const { reorderPwaTableRowsServer } = await import("./pwa.server");
    return reorderPwaTableRowsServer(context, "pwa_shortcuts", data.order);
  });

export const listPwaScreenshots = createServerFn({ method: "GET" }).handler(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async (): Promise<any[]> => {
    const { listPwaTableServer } = await import("./pwa.server");
    return listPwaTableServer("pwa_screenshots");
  },
);

export const adminUpsertScreenshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => screenshotSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { upsertPwaTableRowServer } = await import("./pwa.server");
    return upsertPwaTableRowServer(context, "pwa_screenshots", data);
  });

export const adminDeleteScreenshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { deletePwaTableRowServer } = await import("./pwa.server");
    return deletePwaTableRowServer(context, "pwa_screenshots", data.id);
  });

export const adminReorderScreenshots = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => z.object({ order: z.array(z.string().uuid()).max(50) }).parse(d))
  .handler(async ({ data, context }) => {
    const { reorderPwaTableRowsServer } = await import("./pwa.server");
    return reorderPwaTableRowsServer(context, "pwa_screenshots", data.order);
  });

export const recordPwaInstallEvent = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
    z
      .object({
        event: z.enum(["shown", "dismissed", "accepted", "installed", "uninstalled"]),
        ua: z.string().max(500).optional(),
        meta: boundedMetaRecord(2_048, 4).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
      const ip = clientIpFromRequest(getRequest());
      const ok = await checkRateLimit(`pwa-evt:ip:${ip}`, 60, 60);
      if (!ok) return { ok: true };
    } catch {
      /* fail open on telemetry rate limiter */
    }
    const { recordPwaInstallEventServer } = await import("./pwa.server");
    return recordPwaInstallEventServer(data);
  });

export const recordPwaPushEvent = createServerFn({ method: "POST" })
  .validator((d: unknown) =>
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
        meta: boundedMetaRecord(2_048, 4).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
      const ip = clientIpFromRequest(getRequest());
      const ok = await checkRateLimit(`pwa-evt:ip:${ip}`, 60, 60);
      if (!ok) return { ok: true };
    } catch {
      /* fail open on telemetry rate limiter */
    }
    const { recordPwaPushEventServer } = await import("./pwa.server");
    return recordPwaPushEventServer(data);
  });

export const adminGetPwaAnalytics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({ days: z.number().int().min(1).max(90).default(14) })
      .default({ days: 14 })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { adminGetPwaAnalyticsServer } = await import("./pwa.server");
    return adminGetPwaAnalyticsServer(context, data.days);
  });

export const adminBroadcastPushNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => broadcastSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { adminBroadcastPushNotificationServer } = await import("./pwa.server");
    return adminBroadcastPushNotificationServer(context, data);
  });

export const adminBumpPwaCacheVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { adminBumpPwaCacheVersionServer } = await import("./pwa.server");
    return adminBumpPwaCacheVersionServer(context);
  });
