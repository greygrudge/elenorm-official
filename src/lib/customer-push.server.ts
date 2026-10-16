/**
 * Customer web-push sender.
 *
 * Server-only module — never import from browser code.
 * Reuses the same VAPID keys as admin push (`api_keys` table).
 */
import {
  buildPushPayload,
  type VapidKeys,
  type PushSubscription,
} from "@block65/webcrypto-web-push";
import { getApiKey } from "./api-keys.server";
import { fetchWithTimeout } from "./http.server";

const PUSH_TIMEOUT_MS = 8_000;

type PushMessage = {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  image?: string;
};

export async function sendPushToCustomer(args: {
  user_id: string;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  image?: string;
}): Promise<{ sent: number; failed: number; skipped: number }> {
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("customer_push_notifications"))) return { sent: 0, failed: 0, skipped: 1 };
  const { normalizeVapidPrivateKey } = await import("./push.server");
  const pub = await getApiKey("VAPID_PUBLIC_KEY");
  const priv = normalizeVapidPrivateKey(await getApiKey("VAPID_PRIVATE_KEY"));
  const subject = (await getApiKey("VAPID_SUBJECT")) ?? "mailto:hello@elenormbd.shop";
  if (!pub || !priv) {
    console.warn("[customer-push] VAPID keys missing; cannot send");
    return { sent: 0, failed: 0, skipped: 1 };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: subs } = await supabaseAdmin
    .from("customer_push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", args.user_id);

  if (!subs || subs.length === 0) return { sent: 0, failed: 0, skipped: 1 };

  const vapid: VapidKeys = { subject, publicKey: pub, privateKey: priv };
  const msg: PushMessage = {
    title: args.title,
    body: args.body,
    url: args.url,
    tag: args.tag,
    image: args.image,
  };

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
          "customer-push.send",
        );
        if (res.status === 201 || res.status === 200) {
          sent++;
          await supabaseAdmin
            .from("customer_push_subscriptions")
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
    await supabaseAdmin.from("customer_push_subscriptions").delete().in("id", staleIds);
  }
  return { sent, failed, skipped: 0 };
}
