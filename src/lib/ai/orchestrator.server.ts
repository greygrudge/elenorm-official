// AI Orchestrator — the single entry point for every AI call in the admin panel.
// Reads AI config, picks provider, enforces rate limits, executes with automatic
// failover to a configured fallback, logs the request to ai_history.
//
// Callers pass a feature id and messages; they never touch a provider adapter directly.

import { getProvider, type ProviderId } from "./providers";
import type { AiMessage } from "./providers/types";
import { estimateCost } from "./providers/types";
import { checkRateLimit } from "@/lib/rate-limit.server";

type OrchestratorInput = {
  feature: string; // e.g. "product.description", "product.image_analysis"
  messages: AiMessage[];
  temperature?: number;
  maxTokens?: number;
  userId: string;
  // Override provider/model for this call (e.g. a "test connection" ping).
  overrideProvider?: ProviderId;
  overrideModel?: string;
};

export type OrchestratorResult = {
  text: string;
  provider: string;
  model: string;
  tokensInput: number;
  tokensOutput: number;
  costUsd: number;
  durationMs: number;
  usedFallback: boolean;
};

async function loadConfig() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("ai_config")
    .select("*")
    .eq("id", "singleton")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("AI config missing");
  return data;
}

async function logCall(row: {
  user_id: string;
  feature: string;
  provider: string;
  model: string;
  prompt: string;
  response: string | null;
  tokens_input: number | null;
  tokens_output: number | null;
  cost_estimate_usd: number | null;
  duration_ms: number;
  status: "ok" | "error";
  error?: string | null;
}) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin.from("ai_history").insert(row);
}

function promptSummary(messages: AiMessage[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") parts.push(`[${m.role}] ${m.content}`);
    else {
      const text = m.content.map((b) => (b.type === "text" ? b.text : `<image>`)).join(" ");
      parts.push(`[${m.role}] ${text}`);
    }
  }
  // Store first 4000 chars to keep the log light but useful.
  return parts.join("\n").slice(0, 4000);
}

async function runWith(
  providerId: string,
  model: string,
  input: OrchestratorInput,
  cfg: { temperature: number; max_tokens: number; logging_enabled: boolean },
): Promise<OrchestratorResult> {
  const provider = getProvider(providerId);
  const { getApiKey } = await import("@/lib/api-keys.server");
  const apiKey = await getApiKey(provider.keyEnvVar);
  if (!apiKey) {
    throw new Error(
      `${provider.label} is not configured. Add ${provider.keyEnvVar} in Admin → API Keys.`,
    );
  }
  const t0 = Date.now();
  const result = await provider.complete(
    {
      model,
      messages: input.messages,
      temperature: input.temperature ?? Number(cfg.temperature),
      maxTokens: input.maxTokens ?? cfg.max_tokens,
    },
    apiKey,
  );
  const durationMs = Date.now() - t0;
  const tokensIn = result.tokensInput ?? 0;
  const tokensOut = result.tokensOutput ?? 0;
  const costUsd = estimateCost(provider.pricing, model, tokensIn, tokensOut);
  return {
    text: result.text,
    provider: providerId,
    model,
    tokensInput: tokensIn,
    tokensOutput: tokensOut,
    costUsd,
    durationMs,
    usedFallback: false,
  };
}

/**
 * Maps an orchestrator `feature` key to the Admin feature flag that controls it.
 * Prefix match (longest wins) so "product.description" → ai_product_gen etc.
 * When the mapped flag is OFF the call short-circuits before any provider spend.
 */
const FEATURE_FLAG_MAP: Array<[prefix: string, flagKey: string]> = [
  ["support.chat", "support_chat"],
  ["support.", "support_chat"],
  ["search.semantic", "semantic_search"],
  ["product.image_analysis", "ai_image_analysis"],
  ["product.from_images", "ai_from_images"],
  ["product.seo", "ai_product_seo"],
  ["product.description", "ai_product_gen"],
  ["product.assistant", "ai_assistant"],
  ["site.seo", "ai_site_seo"],
  ["admin.", "ai_assistant"],
  ["insights.", "ai_insights"],
];

function flagForFeature(feature: string): string | null {
  let best: { len: number; key: string } | null = null;
  for (const [prefix, key] of FEATURE_FLAG_MAP) {
    if (feature === prefix || feature.startsWith(prefix)) {
      if (!best || prefix.length > best.len) best = { len: prefix.length, key };
    }
  }
  return best?.key ?? null;
}

export async function orchestrate(input: OrchestratorInput): Promise<OrchestratorResult> {
  // Global admin kill-switch. When OFF, every AI feature (support chat, semantic
  // search, product AI, SEO AI, image analysis, admin assistant) short-circuits.
  // Fails CLOSED — DB unreachable is treated as disabled for cost safety.
  const { isFlagOn } = await import("@/lib/feature-flags.server");
  if (!(await isFlagOn("ai_master_switch"))) {
    throw new Error("AI is disabled (master switch is off in Admin → Features).");
  }

  // Per-feature AI flag ("system.test" is intentionally unmapped so admins can
  // always smoke-test providers from Admin → AI → Settings).
  const subFlag = flagForFeature(input.feature);
  if (subFlag && !(await isFlagOn(subFlag))) {
    throw new Error(`This AI feature is turned off in Admin → Features (${subFlag}).`);
  }


  const cfg = await loadConfig();
  if (!cfg.enabled && !input.overrideProvider) {
    throw new Error("AI is disabled in settings.");
  }

  // Rate limit — per user, per minute.
  const limit = Math.max(1, Number(cfg.rate_limit_per_minute ?? 30));
  const ok = await checkRateLimit(`ai:${input.userId}`, limit, 60);
  if (!ok) throw new Error(`AI rate limit hit (${limit}/min). Try again in a moment.`);

  // Monthly cap for the Lovable AI Gateway. Lovable AI is billed in workspace
  // credits (with a small free monthly allowance) — once we hit the cap we
  // pause any call routed to Lovable so the workspace is never billed beyond
  // the configured budget. Configure the cap in Admin → AI → Settings.
  const lovableCap = Math.max(0, Number((cfg as any).lovable_monthly_cap ?? 0));
  async function assertLovableBudget(providerId: string) {
    if (providerId !== "lovable" || lovableCap === 0) return;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const { count } = await supabaseAdmin
      .from("ai_history")
      .select("id", { count: "exact", head: true })
      .eq("provider", "lovable")
      .eq("status", "ok")
      .gte("created_at", monthStart.toISOString());
    if ((count ?? 0) >= lovableCap) {
      throw new Error(
        `Lovable AI monthly cap reached (${count}/${lovableCap}). Paused to avoid extra charges — raise the cap in Admin → AI → Settings, or wait for the new month.`,
      );
    }
  }

  // Per-feature routing: cfg.feature_routes[input.feature] can override the
  // global active provider/model for a specific feature (e.g. support.chat
  // uses gemini-flash-lite while product.description uses gemini-pro).
  // Gated by the `ai_auto_route` flag — turning it off pins every feature to
  // the globally selected provider/model (useful during provider incidents).
  const autoRoute = await isFlagOn("ai_auto_route");
  const routes = (cfg.feature_routes ?? {}) as Record<
    string,
    { provider?: string; model?: string } | null
  >;
  const route = autoRoute ? (routes[input.feature] ?? null) : null;

  const primaryProvider =
    input.overrideProvider ?? route?.provider ?? (cfg.active_provider as string);
  const primaryModel = input.overrideModel ?? route?.model ?? (cfg.active_model as string);
  const runtimeCfg = {
    temperature: Number(cfg.temperature ?? 0.7),
    max_tokens: Number(cfg.max_tokens ?? 2048),
    logging_enabled: !!cfg.logging_enabled,
  };
  const prompt = promptSummary(input.messages);

  // ---------------------------------------------------------------------
  // Resilient provider chain.
  // Order: primary → configured fallback → every other configured provider.
  // The loop never stops at the first failure: a dead key, a 429, a provider
  // outage or a hung request all roll over to the next candidate so a
  // customer-facing feature (support chat) is never left without an answer.
  // ---------------------------------------------------------------------
  const ATTEMPT_TIMEOUT_MS = 25_000;

  async function runWithTimeout(providerId: string, model: string) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        runWith(providerId, model, input, runtimeCfg),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`${providerId} timed out after ${ATTEMPT_TIMEOUT_MS}ms`)),
            ATTEMPT_TIMEOUT_MS,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  type Candidate = { provider: string; model?: string };

  const candidates: Candidate[] = [{ provider: primaryProvider, model: primaryModel }];

  if (!input.overrideProvider) {
    const fbProvider = cfg.fallback_provider as string | null;
    const fbModel = (cfg.fallback_model as string | null) ?? undefined;
    if (fbProvider) candidates.push({ provider: fbProvider, model: fbModel });

    // Broad last-resort sweep — every other provider we support. Each hop is
    // skipped when its API key is missing, so this is free when unconfigured.
    for (const hop of [
      { provider: "lovable" },
      { provider: "openrouter", model: "google/gemini-2.5-flash" },
      { provider: "gemini", model: "gemini-2.5-flash" },
      { provider: "groq", model: "llama-3.3-70b-versatile" },
      { provider: "huggingface", model: "meta-llama/Llama-3.3-70B-Instruct" },
      { provider: "openai" },
      { provider: "openai-compat" },
      { provider: "custom" },
    ] as Candidate[]) {
      candidates.push(hop);
    }
  }

  // De-dupe on provider+model while preserving order.
  const seen = new Set<string>();
  const chain = candidates.filter((c) => {
    let known = true;
    try {
      getProvider(c.provider);
    } catch {
      known = false;
    }
    if (!known) return false;
    const key = `${c.provider}:${c.model ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const failures: string[] = [];

  for (let i = 0; i < chain.length; i++) {
    const hop = chain[i];
    const isPrimary = i === 0;
    const model = hop.model ?? getProvider(hop.provider).defaultModel;
    try {
      // Non-primary hops must have a key on file; primary reports its own
      // "not configured" error so admins see a precise message.
      if (!isPrimary && !(await isProviderConfigured(hop.provider))) continue;
      await assertLovableBudget(hop.provider);
      const r = await runWithTimeout(hop.provider, model);
      r.usedFallback = !isPrimary;
      if (runtimeCfg.logging_enabled) {
        await logCall({
          user_id: input.userId,
          feature: input.feature,
          provider: r.provider,
          model: r.model,
          prompt,
          response: r.text,
          tokens_input: r.tokensInput,
          tokens_output: r.tokensOutput,
          cost_estimate_usd: r.costUsd,
          duration_ms: r.durationMs,
          status: "ok",
          error: isPrimary ? null : `failover after: ${failures.join(" | ")}`,
        });
      }
      return r;
    } catch (err: any) {
      failures.push(`${hop.provider}: ${String(err?.message ?? err)}`);
    }
  }

  if (runtimeCfg.logging_enabled) {
    await logCall({
      user_id: input.userId,
      feature: input.feature,
      provider: primaryProvider,
      model: primaryModel,
      prompt,
      response: null,
      tokens_input: null,
      tokens_output: null,
      cost_estimate_usd: null,
      duration_ms: 0,
      status: "error",
      error: failures.join(" | ").slice(0, 4000),
    });
  }
  throw new Error(`AI failed on all providers. ${failures.join(" | ")}`);
}


export async function isProviderConfigured(providerId: string): Promise<boolean> {
  try {
    const p = getProvider(providerId);
    const { getApiKey } = await import("@/lib/api-keys.server");
    return !!(await getApiKey(p.keyEnvVar));
  } catch {
    return false;
  }
}
