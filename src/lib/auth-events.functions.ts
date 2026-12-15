/**
 * Server hooks called when a user signs up / signs in (fire welcome email, attach guest orders).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const failureSchema = z.object({
  email: z.string().trim().min(1).max(200),
  reason: z.string().trim().max(200).optional(),
});

// Public — anyone can call. Records CLIENT-REPORTED failed sign-in attempts so
// admins have some signal, but every entry is explicitly tagged
// `client_reported: true` and rate-limited per-email + per-IP so the endpoint
// can't be abused to plant fabricated login-success records or bury real
// evidence in noise.
export const logAuthFailure = createServerFn({ method: "POST" })
  .validator((data: unknown) => failureSchema.parse(data))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();
    const ip = clientIpFromRequest(req);
    const ua = req?.headers.get("user-agent") ?? null;
    const emailKey = data.email.toLowerCase();

    // Two-dimensional rate limit: per IP (broad spam) and per email
    // (targeted noise against a specific account). Governed by the
    // `login_rate_limit` flag so admins can relax it during an incident
    // (e.g. a NAT'd office IP tripping the limiter) without a deploy.
    const { isFlagOn } = await import("./feature-flags.server");
    if (await isFlagOn("login_rate_limit")) {
      const ipOk = await checkRateLimit(`authlog:ip:${ip}`, 20, 60);
      if (!ipOk) return { ok: false };
      const emailOk = await checkRateLimit(`authlog:email:${emailKey}`, 5, 300);
      if (!emailOk) return { ok: false };
    }

    await supabaseAdmin.from("admin_activity_log").insert({
      user_id: null,
      action: "auth.login_failure",
      entity: "auth",
      entity_id: emailKey,
      meta: {
        ip,
        user_agent: ua,
        reason: data.reason ?? null,
        client_reported: true,
      },
    });

    // Unified security event stream (fire-and-forget).
    try {
      const { logSecurityEvent } = await import("./audit/logger.server");
      void logSecurityEvent({
        event_type: "auth.login_failure",
        event_category: "auth",
        severity: "warn",
        message: `Failed sign-in for ${emailKey}`,
        risk_level: "medium",
        meta: { email: emailKey, reason: data.reason ?? null },
      });
    } catch {
      /* ignore */
    }

    // Access-category push, debounced per-IP over 10 min so a burst of
    // failed attempts collapses to a single summary notification.
    try {
      const { sendNotification } = await import("./notifications.server");
      await sendNotification({
        category: "access",
        event_type: "auth.login_failure",
        title: "Security alert · failed sign-in",
        body: `Failed admin sign-in attempt for ${emailKey} from ${ip ?? "unknown IP"}.`,
        url: "/admin/errors",
        debounce_key: `login_failure:${ip ?? "unknown"}`,
        debounce_window_seconds: 600,
        debounce_summary: `{count} failed sign-in attempts in the last 10 minutes from ${ip ?? "unknown IP"}.`,
        tag: `login_failure:${ip ?? "unknown"}`,
        meta: { ip, email: emailKey, user_agent: ua },
      });
    } catch {
      /* never surface */
    }

    return { ok: true };
  });

// Authenticated — the middleware verifies the caller holds a valid session,
// so we log the ACTUAL signed-in user's id/email rather than trusting any
// client-supplied value. This is what prevents forged login-success rows.
export const logAuthSuccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();
    const ip = clientIpFromRequest(req);
    const ua = req?.headers.get("user-agent") ?? null;

    const { isFlagOn } = await import("./feature-flags.server");
    if (await isFlagOn("login_rate_limit")) {
      const ok = await checkRateLimit(`authlog:success:${context.userId}`, 10, 60);
      if (!ok) return { ok: false };
    }

    const email = (context.claims?.email as string | undefined)?.toLowerCase() ?? null;

    await supabaseAdmin.from("admin_activity_log").insert({
      user_id: context.userId,
      action: "auth.login_success",
      entity: "auth",
      entity_id: email ?? context.userId,
      meta: { ip, user_agent: ua, verified: true },
    });

    // Unified security event stream (fire-and-forget).
    try {
      const { logSecurityEvent } = await import("./audit/logger.server");
      void logSecurityEvent({
        event_type: "auth.login_success",
        event_category: "auth",
        severity: "info",
        user_id: context.userId,
        message: `Sign-in ${email ?? context.userId}`,
        risk_level: "low",
        meta: { email, verified: true },
      });
    } catch {
      /* ignore */
    }

    // Trusted-device fingerprint (flag-gated). Coarse UA+IP hash only — no
    // canvas/font fingerprinting — so it stays legally supportable.
    try {
      const { isFlagOn } = await import("./feature-flags.server");
      if (await isFlagOn("trusted_devices_tracking")) {
        const crypto = await import("node:crypto");
        const device_hash = crypto
          .createHash("sha256")
          .update(`${context.userId}|${ua ?? ""}|${(ip ?? "").split(".").slice(0, 2).join(".")}`)
          .digest("hex")
          .slice(0, 32);
        const label = (() => {
          if (!ua) return "Unknown device";
          if (/iPhone|iPad|iOS/i.test(ua)) return "iOS device";
          if (/Android/i.test(ua)) return "Android device";
          if (/Macintosh|Mac OS X/i.test(ua)) return "Mac";
          if (/Windows/i.test(ua)) return "Windows PC";
          if (/Linux/i.test(ua)) return "Linux device";
          return "Web browser";
        })();
        const admin: any = supabaseAdmin;
        const { data: existing } = await admin
          .from("trusted_devices")
          .select("id, login_count")
          .eq("user_id", context.userId)
          .eq("fingerprint", device_hash)
          .maybeSingle();
        if (existing?.id) {
          await admin
            .from("trusted_devices")
            .update({
              last_seen: new Date().toISOString(),
              last_ip: ip,
              login_count: (existing.login_count ?? 0) + 1,
            })
            .eq("id", existing.id);
        } else {
          await admin.from("trusted_devices").insert({
            user_id: context.userId,
            fingerprint: device_hash,
            device_hash,
            label,
            user_agent: ua,
            last_ip: ip,
            login_count: 1,
          });
        }
      }
    } catch {
      /* never surface */
    }

    // Only push if the caller is actually staff — regular customer sign-ins
    // are not admin-panel events. Notify every OTHER admin (skip self).
    try {
      const admin: any = supabaseAdmin;
      const { isStaffUserAdmin } = await import("./authz.server");
      const isStaff = await isStaffUserAdmin(context.userId);
      if (isStaff) {
        // Extract a short device label from the UA string.
        const device = (() => {
          if (!ua) return "unknown device";
          if (/iPhone|iPad|iOS/i.test(ua)) return "iOS";
          if (/Android/i.test(ua)) return "Android";
          if (/Macintosh|Mac OS X/i.test(ua)) return "macOS";
          if (/Windows/i.test(ua)) return "Windows";
          if (/Linux/i.test(ua)) return "Linux";
          return "web";
        })();
        const { data: rows } = await admin
          .from("user_roles")
          .select("user_id")
          .in("role", ["admin", "owner"]);
        const others = (rows ?? [])
          .map((r: any) => r.user_id as string)
          .filter((uid: string) => uid !== context.userId);
        const { sendNotification } = await import("./notifications.server");
        for (const uid of others) {
          await sendNotification({
            category: "access",
            event_type: "auth.login_success",
            title: "New sign-in to ELENORM Admin",
            body: `${email ?? "An admin"} signed in from ${ip ?? "unknown IP"} · ${device}.`,
            url: "/admin/admins",
            target_user_id: uid,
            tag: `login_success:${context.userId}`,
            meta: { actor_user_id: context.userId, actor_email: email, ip, user_agent: ua, device },
          });
        }
      }
    } catch {
      /* never surface */
    }

    return { ok: true };
  });
