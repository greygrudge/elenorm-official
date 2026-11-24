/**
 * Server-only PWA settings, drafts, history rollback, shortcuts/screenshots,
 * analytics aggregation, and web-push broadcast logic invoked by `src/lib/pwa.functions.ts`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { PwaSettingsInput } from "./pwa.functions";

type PwaContext = {
  userId: string;
  supabase: SupabaseClient<Database>;
};

let cachedPwaSettings: { data: unknown; expiresAt: number } | null = null;

async function assertSettingsAccess(context: PwaContext, mode: "read" | "write") {
  const { data: ok } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "settings",
    _mode: mode,
  });
  if (!ok) throw new Error("Forbidden");
}

async function isStaff(context: PwaContext): Promise<boolean> {
  const { data } = await context.supabase.rpc("is_staff", { _user_id: context.userId });
  return !!data;
}

export async function getPwaSettingsServer() {
  const now = Date.now();
  if (cachedPwaSettings && cachedPwaSettings.expiresAt > now) {
    return cachedPwaSettings.data;
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("pwa_settings" as never)
    .select("*")
    .eq("id", "singleton")
    .maybeSingle();
  if (error) throw new Error(error.message);
  cachedPwaSettings = { data, expiresAt: now + 60_000 };
  return data;
}

export async function adminGetPwaSettingsServer(context: PwaContext) {
  await assertSettingsAccess(context, "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("pwa_settings" as never)
    .select("*")
    .eq("id", "singleton")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function adminUpdatePwaSettingsServer(context: PwaContext, data: PwaSettingsInput) {
  await assertSettingsAccess(context, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin
    .from("pwa_settings" as never)
    .update({ ...data, updated_by: context.userId } as never)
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
  } catch {
    // audit log best-effort
  }
  return { ok: true };
}

export async function adminPublishPwaServer(
  context: PwaContext,
  data: { note?: string; origin?: string; skip_verification?: boolean },
) {
  await assertSettingsAccess(context, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: live } = await supabaseAdmin
    .from("pwa_settings" as never)
    .select("*")
    .eq("id", "singleton")
    .maybeSingle();
  if (live) {
    await supabaseAdmin.from("pwa_settings_history" as never).insert({
      snapshot: live,
      note: data.note ?? null,
      published_by: context.userId,
    } as never);
  }

  const { data: draft } = await supabaseAdmin
    .from("pwa_settings_draft" as never)
    .select("data")
    .eq("id", "singleton")
    .maybeSingle();
  const draftData = (draft as { data?: Record<string, unknown> } | null)?.data;
  if (draftData && Object.keys(draftData).length > 0) {
    const patch = { ...draftData };
    delete patch.id;
    delete patch.updated_at;
    delete patch.updated_by;
    await supabaseAdmin
      .from("pwa_settings" as never)
      .update({ ...patch, updated_by: context.userId } as never)
      .eq("id", "singleton");
  }

  const now = new Date().toISOString();
  const { error } = await supabaseAdmin
    .from("pwa_settings" as never)
    .update({ last_published_at: now, updated_by: context.userId } as never)
    .eq("id", "singleton");
  if (error) throw new Error(error.message);
  cachedPwaSettings = null;

  let verification: {
    ok: boolean;
    errors: string[];
    warnings: string[];
    checks: unknown[];
    manifest: unknown;
    manifestUrl: string;
    fetchedAt: string;
  } | null = null;
  if (!data.skip_verification && data.origin) {
    const { verifyManifest } = await import("@/lib/pwa-verify.server");
    try {
      verification = await verifyManifest(data.origin);
    } catch (e) {
      verification = {
        ok: false,
        errors: [(e as Error)?.message ?? "Verification threw"],
        warnings: [],
        checks: [],
        manifest: null,
        manifestUrl: `${data.origin}/manifest.webmanifest`,
        fetchedAt: new Date().toISOString(),
      };
    }

    if (!verification.ok && live) {
      const restore = { ...(live as Record<string, unknown>) };
      delete restore.id;
      delete restore.updated_at;
      await supabaseAdmin
        .from("pwa_settings" as never)
        .update({ ...restore, updated_by: context.userId } as never)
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
  } catch {
    // audit log best-effort
  }

  if (verification && !verification.ok) {
    return {
      ok: false,
      published_at: null,
      rolled_back: true,
      verification,
    };
  }
  return { ok: true, published_at: now, rolled_back: false, verification };
}

export async function adminVerifyPwaManifestServer(context: PwaContext, origin: string) {
  await assertSettingsAccess(context, "read");
  const { verifyManifest } = await import("@/lib/pwa-verify.server");
  return verifyManifest(origin);
}

export async function adminGetPwaDraftServer(context: PwaContext) {
  await assertSettingsAccess(context, "read");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("pwa_settings_draft" as never)
    .select("*")
    .eq("id", "singleton")
    .maybeSingle();
  return data ?? null;
}

export async function adminSavePwaDraftServer(context: PwaContext, data: PwaSettingsInput) {
  await assertSettingsAccess(context, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin
    .from("pwa_settings_draft" as never)
    .upsert({ id: "singleton", data, updated_by: context.userId } as never);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function adminDiscardPwaDraftServer(context: PwaContext) {
  await assertSettingsAccess(context, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: live } = await supabaseAdmin
    .from("pwa_settings" as never)
    .select("*")
    .eq("id", "singleton")
    .maybeSingle();
  await supabaseAdmin
    .from("pwa_settings_draft" as never)
    .upsert({ id: "singleton", data: live ?? {}, updated_by: context.userId } as never);
  return { ok: true };
}

export async function adminListPwaHistoryServer(context: PwaContext) {
  if (!(await isStaff(context))) throw new Error("Forbidden");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("pwa_settings_history" as never)
    .select("id, note, published_by, published_at")
    .order("published_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function adminGetPwaHistoryEntryServer(context: PwaContext, id: string) {
  if (!(await isStaff(context))) throw new Error("Forbidden");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: row, error } = await supabaseAdmin
    .from("pwa_settings_history" as never)
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return row;
}

export async function adminRollbackPwaServer(context: PwaContext, id: string) {
  await assertSettingsAccess(context, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: entry } = await supabaseAdmin
    .from("pwa_settings_history" as never)
    .select("snapshot")
    .eq("id", id)
    .maybeSingle();
  if (!entry) throw new Error("Snapshot not found");
  const snap = { ...(entry as { snapshot: Record<string, unknown> }).snapshot };
  delete snap.updated_at;
  delete snap.updated_by;

  const { data: live } = await supabaseAdmin
    .from("pwa_settings" as never)
    .select("*")
    .eq("id", "singleton")
    .maybeSingle();
  if (live) {
    await supabaseAdmin.from("pwa_settings_history" as never).insert({
      snapshot: live,
      note: `Auto-snapshot before rollback to ${id}`,
      published_by: context.userId,
    } as never);
  }

  const { error } = await supabaseAdmin
    .from("pwa_settings" as never)
    .update({
      ...snap,
      updated_by: context.userId,
      last_published_at: new Date().toISOString(),
    } as never)
    .eq("id", "singleton");
  if (error) throw new Error(error.message);
  cachedPwaSettings = null;
  try {
    const { logAdminActivity } = await import("@/lib/admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "pwa.rollback",
      entity: "pwa_settings_history",
      entity_id: id,
    });
  } catch {
    // audit log best-effort
  }
  return { ok: true };
}

export async function listPwaTableServer(table: "pwa_shortcuts" | "pwa_screenshots") {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from(table as never)
    .select("*")
    .order("sort_order", { ascending: true });
  return data ?? [];
}

export async function upsertPwaTableRowServer(
  context: PwaContext,
  table: "pwa_shortcuts" | "pwa_screenshots",
  data: Record<string, unknown>,
) {
  await assertSettingsAccess(context, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.from(table as never).upsert(data as never);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function deletePwaTableRowServer(
  context: PwaContext,
  table: "pwa_shortcuts" | "pwa_screenshots",
  id: string,
) {
  await assertSettingsAccess(context, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin
    .from(table as never)
    .delete()
    .eq("id", id);
  if (error) throw new Error(error.message);
  return { ok: true };
}

export async function reorderPwaTableRowsServer(
  context: PwaContext,
  table: "pwa_shortcuts" | "pwa_screenshots",
  order: string[],
) {
  await assertSettingsAccess(context, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  for (let i = 0; i < order.length; i++) {
    await supabaseAdmin
      .from(table as never)
      .update({ sort_order: i } as never)
      .eq("id", order[i]);
  }
  return { ok: true };
}

export async function recordPwaInstallEventServer(data: {
  event: string;
  ua?: string;
  meta?: Record<string, unknown>;
}) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin.from("pwa_install_events" as never).insert({
    event: data.event,
    ua: data.ua ?? null,
    meta: data.meta ?? null,
  } as never);
  return { ok: true };
}

export async function recordPwaPushEventServer(data: {
  event: string;
  meta?: Record<string, unknown>;
}) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin.from("pwa_push_events" as never).insert({
    event: data.event,
    meta: data.meta ?? null,
  } as never);
  return { ok: true };
}

export async function adminGetPwaAnalyticsServer(context: PwaContext, days: number) {
  if (!(await isStaff(context))) throw new Error("Forbidden");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const since = new Date(Date.now() - days * 86400_000).toISOString();

  const [installs, pushes] = await Promise.all([
    supabaseAdmin
      .from("pwa_install_events" as never)
      .select("event, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: true }),
    supabaseAdmin
      .from("pwa_push_events" as never)
      .select("event, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: true }),
  ]);

  function bucket(rows: { event: string; created_at: string }[] | null) {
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
    installs: bucket(installs.data as { event: string; created_at: string }[] | null),
    pushes: bucket(pushes.data as { event: string; created_at: string }[] | null),
    days,
  };
}

export async function adminBroadcastPushNotificationServer(
  context: PwaContext,
  data: { title: string; body: string; url?: string; target: "all" | "customers" | "admins" },
) {
  if (!(await isStaff(context))) throw new Error("Forbidden");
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
    if (custSubs) subscriptions.push(...(custSubs as typeof subscriptions));
  }

  if (data.target === "all" || data.target === "admins") {
    const { data: adminSubs } = await supabaseAdmin
      .from("admin_push_subscriptions")
      .select("endpoint, p256dh, auth")
      .limit(200);
    if (adminSubs) subscriptions.push(...(adminSubs as typeof subscriptions));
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
      const built = await buildPushPayload({ data: payload, options: { ttl: 60 } }, pushSub, vapid);
      const res = await fetchWithTimeout(
        sub.endpoint,
        {
          method: built.method,
          headers: built.headers as Record<string, string>,
          body: built.body as BodyInit,
        },
        8000,
        "pwa.broadcast_push",
      );
      if (res.ok || res.status === 201) sent++;
      else failed++;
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
  } catch {
    // audit log best-effort
  }

  return { sent, failed, total: subscriptions.length };
}

export async function adminBumpPwaCacheVersionServer(context: PwaContext) {
  await assertSettingsAccess(context, "write");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: current } = await supabaseAdmin
    .from("pwa_settings")
    .select("version")
    .eq("id", "singleton")
    .maybeSingle();

  const currentVer = current?.version || "1.0.0";
  const parts = currentVer.split(".");
  const nextVer =
    parts.length >= 3 && !isNaN(Number(parts[2]))
      ? `${parts[0]}.${parts[1]}.${Number(parts[2]) + 1}`
      : `${currentVer}.${Date.now().toString().slice(-4)}`;

  const { error } = await supabaseAdmin
    .from("pwa_settings")
    .update({
      version: nextVer,
      last_published_at: new Date().toISOString(),
      updated_by: context.userId,
    })
    .eq("id", "singleton");
  if (error) throw new Error(error.message);
  cachedPwaSettings = null;

  try {
    const { logAdminActivity } = await import("@/lib/admin-log.server");
    await logAdminActivity({
      user_id: context.userId,
      action: "pwa.cache_version_bump",
      entity: "pwa_settings",
      entity_id: "singleton",
      meta: { previous: currentVer, next: nextVer },
    });
  } catch {
    // audit log best-effort
  }

  return { success: true, version: nextVer };
}
