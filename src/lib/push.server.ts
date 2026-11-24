/**
 * Web-push helper using VAPID keys.
 *
 * Server-only module (never imported by the browser).
 */
// Server-only web-push sender. Uses @block65/webcrypto-web-push which works
// on Cloudflare Workers via Web Crypto (no Node.js crypto polyfills required).
//
// NOTE: For new code, prefer `sendNotification` in notifications.server.ts —
// it adds per-admin category prefs, debouncing, and an audit trail.
// This module remains for the legacy broadcast path and internal test push.

import {
  buildPushPayload,
  type VapidKeys,
  type PushSubscription,
} from "@block65/webcrypto-web-push";
import { getApiKey } from "./api-keys.server";
import { fetchWithTimeout } from "./http.server";

// Push endpoints are third-party (FCM/Mozilla/Apple). Bound them hard: push is
// best-effort and must never hold a checkout or admin request open.
const PUSH_TIMEOUT_MS = 8_000;

type PushMessage = {
  title: string;
  body: string;
  url?: string;
  order_number?: string;
};

export function normalizeVapidPrivateKey(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const clean = raw.trim();
  if (clean.length === 43) return clean;
  if (clean.length > 50) {
    try {
      const buf = Buffer.from(clean, "base64");
      const idx = buf.indexOf(Buffer.from([0x04, 0x20]));
      if (idx !== -1 && idx + 2 + 32 <= buf.length) {
        return buf.subarray(idx + 2, idx + 2 + 32).toString("base64url");
      }
    } catch {
      /* best-effort */
    }
  }
  return clean;
}

export async function sendPushToAllAdmins(msg: PushMessage): Promise<{
  sent: number;
  failed: number;
  skipped: number;
}> {
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("push_notifications"))) return { sent: 0, failed: 0, skipped: 1 };
  const pub = await getApiKey("VAPID_PUBLIC_KEY");
  const priv = normalizeVapidPrivateKey(await getApiKey("VAPID_PRIVATE_KEY"));
  const subject = (await getApiKey("VAPID_SUBJECT")) ?? "mailto:admin@elenorm.com";
  if (!pub || !priv) {
    console.warn("[push] VAPID keys missing — skipping");
    return { sent: 0, failed: 0, skipped: 1 };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: subs } = await supabaseAdmin
    .from("admin_push_subscriptions")
    .select("id, endpoint, p256dh, auth");

  if (!subs || subs.length === 0) return { sent: 0, failed: 0, skipped: 0 };

  const vapid: VapidKeys = { subject, publicKey: pub, privateKey: priv };

  let sent = 0;
  let failed = 0;
  const staleIds: string[] = [];

  await Promise.all(
    subs.map(async (s: any) => {
      const sub: PushSubscription = {
        endpoint: s.endpoint,
        keys: { p256dh: s.p256dh, auth: s.auth },
        expirationTime: null,
      };
      try {
        const built = await buildPushPayload({ data: msg, options: { ttl: 60 } }, sub, vapid);
        const res = await fetchWithTimeout(
          s.endpoint,
          {
            method: built.method,
            headers: built.headers as any,
            body: built.body as BodyInit,
          },
          PUSH_TIMEOUT_MS,
          "push.send",
        );
        if (res.status === 201 || res.status === 200) {
          sent++;
          await supabaseAdmin
            .from("admin_push_subscriptions")
            .update({ last_used_at: new Date().toISOString() })
            .eq("id", s.id);
        } else if (res.status === 404 || res.status === 410) {
          staleIds.push(s.id);
          failed++;
        } else {
          console.warn("[push] send failed", res.status, await res.text().catch(() => ""));
          failed++;
        }
      } catch (e) {
        console.warn("[push] send error", e);
        failed++;
      }
    }),
  );

  if (staleIds.length) {
    await supabaseAdmin.from("admin_push_subscriptions").delete().in("id", staleIds);
  }
  return { sent, failed, skipped: 0 };
}
