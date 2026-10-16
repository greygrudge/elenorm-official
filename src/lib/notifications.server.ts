/**
 * Server helper that creates a notification row + fires a push if the admin has subscribed.
 *
 * Server-only module (never imported by the browser).
 */
// Server-only central notification dispatcher.
//
// Everything routes through sendNotification() so we get:
//  • per-admin category prefs (mute Access / Business / System independently)
//  • debounce/batching for burst-y events (failed logins, repeated errors)
//  • an audit trail row per outbound notification
//  • push delivery only to admins who registered a device
//
// Never throws — notification failures must not break the caller's real work.

import { fetchWithTimeout } from "./http.server";

// Best-effort delivery: a wedged push endpoint must not stall the caller.
const PUSH_TIMEOUT_MS = 8_000;

export type NotificationCategory = "access" | "business" | "system";

export type SendInput = {
  category: NotificationCategory;
  event_type: string;
  title: string;
  body: string;
  url?: string;
  // Optional dedupe key. When set, repeated calls with the same key inside
  // `debounce_window_seconds` are collapsed into one push whose body is
  // rewritten to a summary ("5 events in the last 10 minutes").
  debounce_key?: string;
  debounce_window_seconds?: number;
  // Summary template used when a debounced burst actually fires.
  // {count} placeholder is replaced.
  debounce_summary?: string;
  // Optional metadata stored on the audit-log row.
  meta?: Record<string, unknown>;
  // When set, only this user receives the push (still gated by their prefs).
  // Otherwise all admins with the category enabled receive it.
  target_user_id?: string | null;
  // Who should receive this when `target_user_id` is not set.
  //  • "admins" (default) — admin role only, historic behaviour
  //  • "staff"            — every operational staff role (admin/owner/manager/
  //    employee/staff), used for the shared support inbox so whoever is on
  //    shift is alerted, not just admins.
  audience?: "admins" | "staff";
  // Recipients to skip (e.g. the staff member who triggered the event).
  exclude_user_ids?: string[];
  // Optional per-notification icon/badge/tag overrides passed to the SW.
  icon?: string;
  badge?: string;
  tag?: string;
};

type DebounceDecision = { action: "send"; count: number } | { action: "suppress" };

async function debounce(admin: any, key: string, windowSeconds: number): Promise<DebounceDecision> {
  const now = new Date();
  const cutoff = new Date(now.getTime() - windowSeconds * 1000).toISOString();

  const { data: existing } = await admin
    .from("notification_debounce")
    .select("key, first_at, last_at, count, suppressed_count")
    .eq("key", key)
    .maybeSingle();

  // No prior row → send immediately, record it.
  if (!existing) {
    await admin.from("notification_debounce").upsert(
      {
        key,
        first_at: now.toISOString(),
        last_at: now.toISOString(),
        count: 1,
        suppressed_count: 0,
      },
      { onConflict: "key" },
    );
    return { action: "send", count: 1 };
  }

  // Prior row outside the window → reset and send.
  if (existing.last_at < cutoff) {
    await admin
      .from("notification_debounce")
      .update({
        first_at: now.toISOString(),
        last_at: now.toISOString(),
        count: 1,
        suppressed_count: 0,
      })
      .eq("key", key);
    return { action: "send", count: 1 };
  }

  // Prior row inside the window → suppress but bump the counter. On the
  // NEXT tick after `windowSeconds` elapses, the count is preserved and
  // sent as a summary. To avoid holding events indefinitely, we release
  // a summary whenever suppressed_count crosses 4 within-window.
  const nextCount = (existing.count ?? 1) + 1;
  const nextSuppressed = (existing.suppressed_count ?? 0) + 1;
  await admin
    .from("notification_debounce")
    .update({ last_at: now.toISOString(), count: nextCount, suppressed_count: nextSuppressed })
    .eq("key", key);

  if (nextSuppressed >= 5) {
    // Release a batched summary now.
    await admin.from("notification_debounce").update({ suppressed_count: 0 }).eq("key", key);
    return { action: "send", count: nextCount };
  }
  return { action: "suppress" };
}

// Roles that count as "on shift" for shared inboxes. Viewers are read-only
// observers, so they are deliberately excluded from operational pings.
const STAFF_NOTIFY_ROLES = ["admin", "owner", "manager", "employee", "staff"];

async function targetUserIds(admin: any, input: SendInput): Promise<string[]> {
  if (input.target_user_id) return [input.target_user_id];
  const roles = input.audience === "staff" ? STAFF_NOTIFY_ROLES : ["admin"];
  const { data: adminRows } = await admin.from("user_roles").select("user_id").in("role", roles);
  const excluded = new Set(input.exclude_user_ids ?? []);
  const adminIds: string[] = Array.from(
    new Set<string>((adminRows ?? []).map((r: any) => String(r.user_id))),
  ).filter((id) => !excluded.has(id));
  if (adminIds.length === 0) return [];

  const { data: prefs } = await admin
    .from("admin_notification_prefs")
    .select("user_id, enabled")
    .eq("category", input.category)
    .in("user_id", adminIds);
  const disabled = new Set(
    (prefs ?? []).filter((p: any) => p.enabled === false).map((p: any) => p.user_id),
  );
  return adminIds.filter((id) => !disabled.has(id));
}

async function sendPushToUserIds(
  userIds: string[],
  msg: { title: string; body: string; url?: string; icon?: string; badge?: string; tag?: string },
): Promise<{ sent: number; failed: number }> {
  if (userIds.length === 0) return { sent: 0, failed: 0 };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: subs } = await supabaseAdmin
    .from("admin_push_subscriptions")
    .select("id, endpoint, p256dh, auth, user_id")
    .in("user_id", userIds);

  if (!subs || subs.length === 0) return { sent: 0, failed: 0 };

  const { getApiKey } = await import("./api-keys.server");
  const { normalizeVapidPrivateKey } = await import("./push.server");
  const pub = await getApiKey("VAPID_PUBLIC_KEY");
  const priv = normalizeVapidPrivateKey(await getApiKey("VAPID_PRIVATE_KEY"));
  const subject = (await getApiKey("VAPID_SUBJECT")) ?? "mailto:admin@elenorm.com";
  if (!pub || !priv) return { sent: 0, failed: subs.length };

  const { buildPushPayload } = await import("@block65/webcrypto-web-push");
  const vapid = { subject, publicKey: pub, privateKey: priv };

  let sent = 0;
  let failed = 0;
  const staleIds: string[] = [];

  await Promise.all(
    subs.map(async (s: any) => {
      try {
        const built = await buildPushPayload(
          { data: msg, options: { ttl: 60 } },
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth }, expirationTime: null },
          vapid,
        );
        const res = await fetchWithTimeout(
          s.endpoint,
          {
            method: built.method,
            headers: built.headers as any,
            body: built.body as BodyInit,
          },
          PUSH_TIMEOUT_MS,
          "notifications.push",
        );
        if (res.status === 200 || res.status === 201) {
          sent++;
          await supabaseAdmin
            .from("admin_push_subscriptions")
            .update({ last_used_at: new Date().toISOString() })
            .eq("id", s.id);
        } else if (res.status === 404 || res.status === 410) {
          staleIds.push(s.id);
          failed++;
        } else {
          failed++;
        }
      } catch {
        failed++;
      }
    }),
  );

  if (staleIds.length) {
    await supabaseAdmin.from("admin_push_subscriptions").delete().in("id", staleIds);
  }
  return { sent, failed };
}

export async function sendNotification(input: SendInput): Promise<{
  sent: number;
  failed: number;
  suppressed: boolean;
}> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin: any = supabaseAdmin;

    // Debounce first — cheapest path to bail out on burst.
    let effectiveBody = input.body;
    let debouncedCount = 1;
    if (input.debounce_key) {
      const window = input.debounce_window_seconds ?? 600;
      const decision = await debounce(admin, input.debounce_key, window);
      if (decision.action === "suppress") {
        // Still log the suppressed occurrence so the audit trail is honest.
        await admin.from("admin_notifications_log").insert({
          category: input.category,
          event_type: input.event_type,
          title: input.title,
          body: input.body,
          url: input.url ?? null,
          target_user_id: input.target_user_id ?? null,
          delivered_count: 0,
          failed_count: 0,
          skipped: true,
          meta: { ...(input.meta ?? {}), debounced: true, debounce_key: input.debounce_key },
        });
        return { sent: 0, failed: 0, suppressed: true };
      }
      debouncedCount = decision.count;
      if (input.debounce_summary && debouncedCount > 1) {
        effectiveBody = input.debounce_summary.replace("{count}", String(debouncedCount));
      }
    }

    const recipientIds = await targetUserIds(admin, input);

    const { sent, failed } = await sendPushToUserIds(recipientIds, {
      title: input.title,
      body: effectiveBody,
      url: input.url,
      icon: input.icon,
      badge: input.badge,
      tag: input.tag ?? `${input.category}:${input.event_type}`,
    });

    await admin.from("admin_notifications_log").insert({
      category: input.category,
      event_type: input.event_type,
      title: input.title,
      body: effectiveBody,
      url: input.url ?? null,
      target_user_id: input.target_user_id ?? null,
      delivered_count: sent,
      failed_count: failed,
      skipped: recipientIds.length === 0,
      meta: {
        ...(input.meta ?? {}),
        recipients: recipientIds.length,
        debounced_count: debouncedCount > 1 ? debouncedCount : undefined,
      },
    });

    return { sent, failed, suppressed: false };
  } catch (e) {
    // Never surface a notification failure to the caller.

    console.warn("[notifications] send failed:", (e as Error).message);
    return { sent: 0, failed: 0, suppressed: false };
  }
}

// Backwards-compat shim for the legacy call site in rules.server.ts.
// Now routes through the central dispatcher as a "business" notification.
export async function sendPushToAllAdminsCompat(msg: {
  title: string;
  body: string;
  url?: string;
  order_number?: string;
}) {
  return sendNotification({
    category: "business",
    event_type: "legacy",
    title: msg.title,
    body: msg.body,
    url: msg.url,
    tag: msg.order_number,
    meta: msg.order_number ? { order_number: msg.order_number } : undefined,
  });
}
