/**
 * Server functions for newsletter subscribers.
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const subscribeSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  source: z.string().trim().max(80).optional(),
});

export const subscribeNewsletter = createServerFn({ method: "POST" })
  .validator((d: unknown) => subscribeSchema.parse(d))
  .handler(async ({ data }) => {
    // Admin kill-switches: the section flag and the signup-capture flag.
    const { isFlagOn } = await import("./feature-flags.server");
    if (!(await isFlagOn("newsletter")) || !(await isFlagOn("newsletter_signup"))) {
      throw new Error("Newsletter signups are currently closed.");
    }

    const { enforcePublicRateLimit } = await import("./public-rate-limit.server");
    await enforcePublicRateLimit("newsletter-sub", 10, 3600);

    const sb = createClient<Database>(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_PUBLISHABLE_KEY!,
      { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
    );
    const { error } = await sb
      .from("newsletter_signups")
      .insert({ email: data.email, source: data.source ?? null });
    if (error) {
      // Unique violation — treat as success (already subscribed) and skip welcome.
      if (error.code === "23505") return { ok: true, already: true };
      throw new Error("Could not subscribe. Try again.");
    }

    // Fire-and-forget welcome email. sendEmail logs its own failures.
    try {
      const { renderTemplate, sendEmail, makeUnsubscribeToken } = await import("./email.server");
      const token = await makeUnsubscribeToken(data.email);
      const unsubscribeUrl = `https://www.elenormbd.shop/unsubscribe?token=${encodeURIComponent(token)}`;
      const t = await renderTemplate("newsletter_welcome", {
        shop_url: "https://www.elenormbd.shop/shop",
        unsubscribe_url: unsubscribeUrl,
      });
      await sendEmail({
        to: data.email,
        subject: t.subject,
        html: t.html,
        event: "newsletter_welcome",
        triggered_by: `newsletter_subscribe:${data.source ?? "unknown"}`,
      });
    } catch (e) {
      console.warn("[newsletter-welcome] failed", (e as Error).message);
    }

    return { ok: true, already: false };
  });

async function assertAdmin(context: any, mode: "read" | "write" = "write") {
  const { data, error } = await context.supabase.rpc("has_area_access", {
    _user_id: context.userId,
    _area: "newsletter",
    _mode: mode,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden");
}

export const adminListNewsletter = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context, "read");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("newsletter_signups")
      .select("id, email, source, created_at")
      .order("created_at", { ascending: false })
      .limit(1000);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const adminDeleteNewsletter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: { id: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context, "write");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.from("newsletter_signups").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
