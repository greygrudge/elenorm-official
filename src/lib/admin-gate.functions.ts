/**
 * Server function `assertAdmin` — call at the top of any admin-only server function to reject non-staff.
 *
 * Server function module.
 */
// Public server functions for the admin subdomain gate.
// No `requireSupabaseAuth`: the gate runs before Supabase login by design.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const submitSchema = z.object({
  passphrase: z.string().min(1).max(1024),
});

export type SubmitGateResult =
  { ok: true } | { ok: false; reason: "invalid" | "locked" | "misconfigured" };

export const submitAdminGate = createServerFn({ method: "POST" })
  .validator((raw) => submitSchema.parse(raw))
  .handler(async ({ data }): Promise<SubmitGateResult> => {
    const { getApiKey } = await import("./api-keys.server");
    const expected = await getApiKey("ADMIN_SUBDOMAIN_ACCESS_KEY");
    if (!expected) {
      console.error("[admin-gate] ADMIN_SUBDOMAIN_ACCESS_KEY not configured");
      return { ok: false, reason: "misconfigured" };
    }

    const { timingSafeEqualString, writeGateCookie, logGateEvent, ADMIN_GATE_RATE_LIMIT } =
      await import("./admin-gate.server");
    const { checkRateLimit, clientIpFromRequest } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();
    const ip = clientIpFromRequest(req);

    const allowed = await checkRateLimit(
      `admin-gate:${ip}`,
      ADMIN_GATE_RATE_LIMIT.max,
      ADMIN_GATE_RATE_LIMIT.windowSeconds,
    );
    if (!allowed) {
      await logGateEvent("admin_subdomain_gate.lockout", {});
      return { ok: false, reason: "locked" };
    }

    if (!timingSafeEqualString(data.passphrase, expected)) {
      await logGateEvent("admin_subdomain_gate.failure", {});
      return { ok: false, reason: "invalid" };
    }

    // Optional User-Agent hash (not for validation — only for audit correlation)
    let uah: string | null = null;
    try {
      const ua = req?.headers.get("user-agent") ?? "";
      if (ua) {
        const h = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(ua) as unknown as BufferSource,
        );
        uah = Array.from(new Uint8Array(h).slice(0, 8))

          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
      }
    } catch {
      /* best-effort */
    }

    await writeGateCookie({ uah });
    await logGateEvent("admin_subdomain_gate.success", { uah });
    return { ok: true };
  });

export const clearAdminGate = createServerFn({ method: "POST" }).handler(async () => {
  const { clearGateCookie } = await import("./admin-gate.server");
  await clearGateCookie();
  return { ok: true as const };
});
