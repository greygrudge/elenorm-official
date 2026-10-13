/**
 * Server functions that power the admin AI chat assistant.
 *
 * Server function module.
 */
// AI Assistant server functions — user-facing features built on the Orchestrator.
// Every feature calls orchestrate(); no provider-specific code here.

import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import type { AiMessage } from "./providers/types";
import { extractJson } from "./json-extract";

async function requireProductWrite(supabase: any, userId: string) {
  const { data } = await supabase.rpc("has_area_access", {
    _user_id: userId,
    _area: "products",
    _mode: "write",
  });
  if (!data) throw new Error("Forbidden");
}
async function requireStaff(supabase: any, userId: string) {
  const { data } = await supabase.rpc("is_staff", { _user_id: userId });
  if (!data) throw new Error("Forbidden");
}

// ---- Generic run: for the Playground / prompt library. ----
export const runAiAssistant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        feature: z.string().min(1).max(80),
        systemPrompt: z.string().max(20000).optional(),
        userPrompt: z.string().min(1).max(20000),
        imageUrls: z
          .array(z.string().url().or(z.string().startsWith("data:")))
          .max(6)
          .optional(),
        temperature: z.number().min(0).max(2).optional(),
        maxTokens: z.number().int().min(64).max(32000).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireStaff(context.supabase, context.userId);
    const messages: AiMessage[] = [];
    // Only admins/owners may override the model's instructions; ordinary
    // staff prompts run under the server-owned default behavior.
    if (data.systemPrompt) {
      const { data: privileged } = await context.supabase.rpc("has_role", {
        _user_id: context.userId,
        _role: "admin",
      });
      const { data: isOwner } = await context.supabase.rpc("has_role", {
        _user_id: context.userId,
        _role: "owner",
      });
      if (!privileged && !isOwner) {
        throw new Error("Only admins can set custom AI instructions.");
      }
      messages.push({ role: "system", content: data.systemPrompt });
    }
    const userContent: any[] = [{ type: "text", text: data.userPrompt }];
    for (const url of data.imageUrls ?? []) {
      userContent.push({ type: "image_url", image_url: { url } });
    }
    messages.push({ role: "user", content: userContent });
    const { orchestrate } = await import("./orchestrator.server");
    const r = await orchestrate({
      feature: data.feature,
      userId: context.userId,
      messages,
      temperature: data.temperature,
      maxTokens: data.maxTokens,
    });
    return r;
  });

// ---- Product Assistant: full content pack. ----
const productAssistantSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().max(120).optional(),
  fabric: z.string().trim().max(120).optional(),
  gsm: z.string().trim().max(30).optional(),
  fit: z.string().trim().max(60).optional(),
  color: z.string().trim().max(80).optional(),
  keywords: z.string().trim().max(400).optional(),
  tone: z.string().trim().max(80).optional(),
  imageUrls: z
    .array(z.string().url().or(z.string().startsWith("data:")))
    .max(6)
    .optional(),
});

const productPackSchema = {
  name: "string",
  short_description: "string (30-40 words)",
  long_description: "string (80-120 words)",
  bullets: "string[] (4-6 concise selling points)",
  seo_title: "string (max 60 chars)",
  meta_description: "string (max 160 chars)",
  slug: "string (kebab-case, ascii)",
  tags: "string[] (5-10)",
  keywords: "string[] (5-10)",
  care_instructions: "string",
  material_details: "string",
  size_recommendation: "string",
  washing_instructions: "string",
};

export const generateProductAssistantPack = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) => productAssistantSchema.parse(d))
  .handler(async ({ data, context }) => {
    await requireProductWrite(context.supabase, context.userId);

    const tone = data.tone?.trim() || "confident, understated, premium";
    const brief = [
      `Product name: ${data.name}`,
      data.category && `Category: ${data.category}`,
      data.fabric && `Fabric: ${data.fabric}`,
      data.gsm && `GSM: ${data.gsm}`,
      data.fit && `Fit: ${data.fit}`,
      data.color && `Color: ${data.color}`,
      data.keywords && `Target keywords: ${data.keywords}`,
    ]
      .filter(Boolean)
      .join("\n");

    const systemPrompt =
      "You are a senior copywriter for ELENORM, a premium minimalist men's apparel brand from Bangladesh. " +
      "Write copy that is understated and confident. Never use exclamation marks, emojis, or hype words like 'amazing' or 'must-have'. " +
      "All output must be valid JSON matching the schema provided. Do not include markdown code fences.";

    const userText =
      `Brief:\n${brief}\n\nBrand tone: ${tone}.\n\n` +
      `Return a single JSON object with EXACTLY these keys and value types:\n` +
      `${JSON.stringify(productPackSchema, null, 2)}\n\n` +
      `Rules:\n- slug is kebab-case, lowercase, ascii only.\n- SEO title <= 60 chars.\n- Meta description <= 160 chars.\n- No markdown, no code fences, JSON only.`;

    const messages: AiMessage[] = [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: [
          { type: "text", text: userText },
          ...(data.imageUrls ?? []).map((url) => ({
            type: "image_url" as const,
            image_url: { url },
          })),
        ],
      },
    ];

    const { orchestrate } = await import("./orchestrator.server");
    const r = await orchestrate({
      feature: "product.assistant",
      userId: context.userId,
      messages,
      temperature: 0.7,
      maxTokens: 2400,
    });

    const parsed = extractJson<any>(r.text);
    if (!parsed) throw new Error("AI returned non-JSON output");
    return {
      pack: parsed,
      meta: {
        provider: r.provider,
        model: r.model,
        tokensInput: r.tokensInput,
        tokensOutput: r.tokensOutput,
        costUsd: r.costUsd,
        durationMs: r.durationMs,
        usedFallback: r.usedFallback,
      },
    };
  });

// ---- Image analysis: attribute detection. ----
export const analyzeProductImage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({
        imageUrls: z
          .array(z.string().url().or(z.string().startsWith("data:")))
          .min(1)
          .max(4),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireProductWrite(context.supabase, context.userId);

    const messages: AiMessage[] = [
      {
        role: "system",
        content:
          "You are an apparel product photo analyst. Return JSON only, no markdown. Use short strings.",
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text:
              "Analyze the attached product photo(s) and return a JSON object with EXACTLY these keys:\n" +
              JSON.stringify(
                {
                  clothing_type: "e.g. T-shirt, Polo, Shirt, Hoodie",
                  neck_style: "e.g. Crew, V-neck, Polo, None",
                  sleeve_style: "e.g. Short, Long, Sleeveless, Half",
                  color: "primary color (single word/short phrase)",
                  secondary_colors: "string[]",
                  pattern: "e.g. Solid, Striped, Printed, Graphic",
                  fit: "e.g. Regular, Slim, Oversized, Boxy",
                  material_estimate: "best-guess fabric based on drape/texture",
                  background_quality: "good | acceptable | needs-improvement",
                  notes: "1-2 short sentences",
                },
                null,
                2,
              ),
          },
          ...data.imageUrls.map((url) => ({ type: "image_url" as const, image_url: { url } })),
        ],
      },
    ];

    const { orchestrate } = await import("./orchestrator.server");
    const r = await orchestrate({
      feature: "product.image_analysis",
      userId: context.userId,
      messages,
      temperature: 0.2,
      maxTokens: 800,
    });
    const parsed = extractJson<any>(r.text);
    if (!parsed) throw new Error("AI returned non-JSON output");
    return {
      attributes: parsed,
      meta: {
        provider: r.provider,
        model: r.model,
        tokensInput: r.tokensInput,
        tokensOutput: r.tokensOutput,
        costUsd: r.costUsd,
        durationMs: r.durationMs,
      },
    };
  });
