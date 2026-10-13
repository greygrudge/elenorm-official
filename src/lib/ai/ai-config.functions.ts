/**
 * Server functions to read/write global AI config (provider, model, rate limits).
 *
 * Server function module.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { PROVIDER_LIST, getProvider } from "./providers";

const providerIds = [
  "lovable",
  "gemini",
  "openai",
  "groq",
  "openrouter",
  "huggingface",
  "custom",
] as const;

const featureRouteSchema = z.record(
  z.string().min(1).max(80),
  z
    .object({
      provider: z.enum(providerIds),
      model: z.string().min(1).max(120),
    })
    .nullable(),
);

const updateSchema = z.object({
  enabled: z.boolean(),
  active_provider: z.enum(providerIds),
  active_model: z.string().min(1).max(120),
  temperature: z.number().min(0).max(2),
  max_tokens: z.number().int().min(64).max(32000),
  rate_limit_per_minute: z.number().int().min(1).max(1000),
  fallback_provider: z.enum(providerIds).nullable(),
  fallback_model: z.string().max(120).nullable(),
  logging_enabled: z.boolean(),
  lovable_monthly_cap: z.number().int().min(0).max(1000000).optional().default(500),
  feature_routes: featureRouteSchema.optional().default({}),
});

export const getAiConfig = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "read",
    });
    if (!allowed) throw new Error("Forbidden");
    const { data, error } = await context.supabase
      .from("ai_config")
      .select("*")
      .eq("id", "singleton")
      .maybeSingle();
    if (error) throw new Error(error.message);
    const { getApiKey } = await import("@/lib/api-keys.server");
    const providers = await Promise.all(
      PROVIDER_LIST.map(async (p) => ({
        id: p.id,
        label: p.label,
        keyEnvVar: p.keyEnvVar,
        models: p.models,
        defaultModel: p.defaultModel,
        supportsImages: p.supportsImages,
        configured: !!(await getApiKey(p.keyEnvVar)),
      })),
    );
    // Current-month Lovable AI usage — for the "monthly cap" widget.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const { count: lovableThisMonth } = await supabaseAdmin
      .from("ai_history")
      .select("id", { count: "exact", head: true })
      .eq("provider", "lovable")
      .eq("status", "ok")
      .gte("created_at", monthStart.toISOString());
    return { config: data, providers, lovableUsageThisMonth: lovableThisMonth ?? 0 };
  });

export const updateAiConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => updateSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    // Validate model belongs to provider.
    try {
      const p = getProvider(data.active_provider);
      if (!p.models.includes(data.active_model)) {
        // allow custom model but keep it typed as a string
      }
      if (data.fallback_provider) getProvider(data.fallback_provider);
    } catch (e: any) {
      throw new Error(e?.message ?? "Invalid provider");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("ai_config")
      .update({
        enabled: data.enabled,
        active_provider: data.active_provider,
        active_model: data.active_model,
        temperature: data.temperature,
        max_tokens: data.max_tokens,
        rate_limit_per_minute: data.rate_limit_per_minute,
        fallback_provider: data.fallback_provider,
        fallback_model: data.fallback_model,
        logging_enabled: data.logging_enabled,
        lovable_monthly_cap: data.lovable_monthly_cap,
        feature_routes: data.feature_routes ?? {},
      } as any)
      .eq("id", "singleton");
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// Test connection: pings the provider with a tiny prompt using the override.
export const testAiProvider = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        provider: z.enum(providerIds),
        model: z.string().min(1).max(120),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: ok } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "write",
    });
    if (!ok) throw new Error("Forbidden");
    const { orchestrate } = await import("./orchestrator.server");
    try {
      const r = await orchestrate({
        feature: "system.test",
        userId: context.userId,
        overrideProvider: data.provider,
        overrideModel: data.model,
        maxTokens: 32,
        messages: [{ role: "user", content: "Reply with the single word: pong" }],
      });
      return {
        ok: true,
        text: r.text,
        durationMs: r.durationMs,
        tokensInput: r.tokensInput,
        tokensOutput: r.tokensOutput,
      };
    } catch (e: any) {
      return { ok: false, error: String(e?.message ?? e) };
    }
  });

// AI feature audit: reports which AI features are currently usable given
// the active provider + configured keys. UI uses this to disable buttons
// with a clear reason instead of showing broken flows.
const AI_FEATURES = [
  { id: "product.description", label: "Product Description", requiresVision: false },
  { id: "product.seo", label: "Product SEO", requiresVision: false },
  { id: "site.seo", label: "Site SEO", requiresVision: false },
  { id: "product.assistant", label: "Product Content Pack", requiresVision: false },
  { id: "product.image_analysis", label: "Products from Images", requiresVision: true },
  { id: "support.chat", label: "Customer Support Chat", requiresVision: false },
  { id: "errors.analyze", label: "Error Incident Analysis", requiresVision: false },
  { id: "system.test", label: "Playground", requiresVision: false },
] as const;

export { AI_FEATURES };

export const getAiFeatureAudit = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: allowed } = await context.supabase.rpc("has_area_access", {
      _user_id: context.userId,
      _area: "settings",
      _mode: "read",
    });
    if (!allowed) throw new Error("Forbidden");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: cfg } = await supabaseAdmin
      .from("ai_config")
      .select("*")
      .eq("id", "singleton")
      .maybeSingle();
    if (!cfg) return { enabled: false, activeProvider: null, activeModel: null, features: [] };

    const { getApiKey } = await import("@/lib/api-keys.server");
    const routes = ((cfg as any).feature_routes ?? {}) as Record<
      string,
      { provider?: string; model?: string } | null
    >;
    const activeProviderId = cfg.active_provider as string;
    const fallbackProviderId = cfg.fallback_provider as string | null;
    const fallbackConfigured = fallbackProviderId
      ? !!(await getApiKey(getProvider(fallbackProviderId).keyEnvVar))
      : false;

    // Cache key lookups per provider id.
    const keyCache = new Map<string, boolean>();
    const isConfigured = async (pid: string) => {
      if (keyCache.has(pid)) return keyCache.get(pid)!;
      try {
        const p = getProvider(pid);
        const ok = !!(await getApiKey(p.keyEnvVar));
        keyCache.set(pid, ok);
        return ok;
      } catch {
        keyCache.set(pid, false);
        return false;
      }
    };

    const features = await Promise.all(
      AI_FEATURES.map(async (f) => {
        const route = routes[f.id] ?? null;
        const effProviderId = route?.provider ?? activeProviderId;
        const effProvider = getProvider(effProviderId);
        const effModel = route?.model ?? (cfg.active_model as string);
        const reasons: string[] = [];
        if (!cfg.enabled) reasons.push("AI master switch is off");
        const keyOk = await isConfigured(effProviderId);
        if (!keyOk) reasons.push(`${effProvider.label} key (${effProvider.keyEnvVar}) missing`);
        if (f.requiresVision && !effProvider.supportsImages) {
          if (!fallbackConfigured) {
            reasons.push(
              `${effProvider.label} does not support images; configure a vision-capable fallback`,
            );
          }
        }
        return {
          id: f.id,
          label: f.label,
          requiresVision: f.requiresVision,
          enabled: reasons.length === 0,
          reasons,
          effectiveProvider: effProviderId,
          effectiveProviderLabel: effProvider.label,
          effectiveModel: effModel,
          routed: !!route,
        };
      }),
    );

    const activeProvider = getProvider(activeProviderId);
    return {
      enabled: !!cfg.enabled,
      activeProvider: activeProvider.id,
      activeProviderLabel: activeProvider.label,
      activeModel: cfg.active_model as string,
      activeSupportsImages: activeProvider.supportsImages,
      fallbackConfigured,
      features,
    };
  });
