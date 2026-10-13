/**
 * Admin server functions for the email-provider management panel.
 *
 * Reads/writes the `providers` sub-object under site_settings.emails, exposes
 * per-provider health checks, and lets admins send a test email through a
 * specific provider without going through the normal category routing.
 */

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

async function assertAdmin(context: any, mode: "read" | "write" = "read") {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "settings",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

// ---------------------------------------------------------------------------
// GET: full providers config + per-provider health/configured flags
// ---------------------------------------------------------------------------

export const getEmailProviders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context, "read");
    const { loadProvidersConfig } = await import("./email.server");
    const { ADAPTERS, PROVIDER_META } = await import("./email/providers.server");
    const config = await loadProvidersConfig();

    const providers = await Promise.all(
      (Object.keys(ADAPTERS) as Array<keyof typeof ADAPTERS>).map(async (id) => {
        const adapter = ADAPTERS[id];
        const [configured, health] = await Promise.all([
          adapter.isConfigured(),
          adapter
            .isConfigured()
            .then((c) => (c ? adapter.healthCheck() : { ok: false, detail: "not configured" })),
        ]);
        return {
          id,
          label: PROVIDER_META[id].label,
          envKey: PROVIDER_META[id].envKey,
          docs: PROVIDER_META[id].docs,
          configured,
          enabled: config.enabled_providers[id] !== false,
          health,
        };
      }),
    );

    return { config, providers };
  });

// ---------------------------------------------------------------------------
// UPDATE providers config
// ---------------------------------------------------------------------------

const providerId = z.enum(["brevo", "resend"]);

const configSchema = z.object({
  enabled_providers: z.record(providerId, z.boolean()),
  default_primary: providerId,
  default_fallback: providerId.nullable(),
  failover_enabled: z.boolean(),
  retry_count: z.number().int().min(0).max(10),
  retry_delay_ms: z.number().int().min(0).max(60_000),
  timeout_ms: z.number().int().min(1000).max(120_000),
  category_overrides: z.record(
    z.string().max(64),
    z.object({
      primary: providerId.nullable().optional(),
      fallback: providerId.nullable().optional(),
    }),
  ),
});

export const updateEmailProviders = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => configSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Read current emails row, merge providers subtree, upsert back.
    const { data: current } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "emails")
      .maybeSingle();
    const value = { ...((current?.value as any) ?? {}), providers: data };
    const { error } = await supabaseAdmin
      .from("site_settings")
      .upsert({ key: "emails", value }, { onConflict: "key" });
    if (error) throw new Error(error.message);

    // Best-effort audit trail.
    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "email_providers.update",
        meta: { config: data },
      });
    } catch {
      /* non-fatal */
    }

    return { ok: true };
  });

// ---------------------------------------------------------------------------
// TEST send through a specific provider (bypasses routing)
// ---------------------------------------------------------------------------

const testSchema = z.object({
  provider: providerId,
  to: z.string().email().max(200),
});

export const testEmailProvider = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => testSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "write");
    const { getAdapter } = await import("./email/providers.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Resolve sender from stored email settings (falls back to Resend sandbox).
    const { data: es } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "emails")
      .maybeSingle();
    const s = (es?.value as any) ?? {};
    const fromName = s.from_name || "ELENORM";
    const fromAddress = s.from_address || "";
    const from = fromAddress ? `${fromName} <${fromAddress}>` : "ELENORM <onboarding@resend.dev>";

    const { assertOwnEmailRecipient } = await import("./email-test-guard.server");
    const to = await assertOwnEmailRecipient(supabaseAdmin, context.userId, data.to);
    const adapter = getAdapter(data.provider);
    if (!(await adapter.isConfigured())) {
      return { ok: false, error: `${data.provider} not configured` };
    }
    const res = await adapter.send(
      {
        to,
        subject: `[${data.provider.toUpperCase()} test] ELENORM email provider check`,
        html: `<p>This is a test email delivered directly via <strong>${data.provider}</strong>.</p><p>If you received this, the provider credentials and sender configuration are working correctly.</p>`,
        from,
        replyTo: s.reply_to || undefined,
      },
      15_000,
    );

    // Log the test send so it shows in the activity log too.
    try {
      await supabaseAdmin.from("email_send_log").insert({
        to_email: to,
        from_email: from,
        subject: `[${data.provider.toUpperCase()} test] provider check`,
        event: "test",
        status: res.ok ? "sent" : "failed",
        provider: data.provider,
        provider_id: res.ok ? (res.id ?? null) : null,
        attempts: 1,
        error: res.ok ? null : res.error.slice(0, 500),
        triggered_by: `admin_provider_test:${context.userId}`,
      });
    } catch {
      /* non-fatal */
    }

    return res.ok ? { ok: true, id: res.id } : { ok: false, error: res.error };
  });

// ---------------------------------------------------------------------------
// Provider health check (on-demand, no send)
// ---------------------------------------------------------------------------

export const checkEmailProviderHealth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { provider: "brevo" | "resend" }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "read");
    const { getAdapter } = await import("./email/providers.server");
    const adapter = getAdapter(data.provider);
    if (!(await adapter.isConfigured())) {
      return { ok: false, detail: "not configured" };
    }
    return adapter.healthCheck();
  });

// ---------------------------------------------------------------------------
// Live connectivity diagnostics (real provider account introspection)
// ---------------------------------------------------------------------------

export const getEmailDiagnostics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { force?: boolean } | undefined) => ({ force: !!d?.force }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "read");
    const { runDiagnostics } = await import("./email/connectivity.server");
    return runDiagnostics(data.force);
  });

export const resetEmailBreaker = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { provider?: "brevo" | "resend" } | undefined) => ({ provider: d?.provider }))
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "write");
    const { reset } = await import("./email/breaker.server");
    reset(data.provider);
    try {
      const { logAdminActivity } = await import("./admin-log.server");
      await logAdminActivity({
        user_id: context.userId,
        action: "email_providers.reset_breaker",
        meta: { provider: data.provider ?? "all" },
      });
    } catch {
      /* non-fatal */
    }
    return { ok: true };
  });
