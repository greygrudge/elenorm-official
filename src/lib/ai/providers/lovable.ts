/**
 * Lovable AI Gateway provider (free, no user key needed). Registered as `lovable`.
 *
 * Shared TypeScript module.
 */
// Lovable AI Gateway adapter — OpenAI-compatible endpoint that fans out
// to Google Gemini and OpenAI models with no user-provided keys.
// Docs: https://ai.gateway.lovable.dev/v1
import type { AiCompletionRequest, AiCompletionResult, AiMessage, ProviderAdapter } from "./types";

function convertMessages(msgs: AiMessage[]) {
  return msgs.map((m) => ({
    role: m.role,
    content:
      typeof m.content === "string"
        ? m.content
        : m.content.map((b) =>
            b.type === "text"
              ? { type: "text", text: b.text }
              : { type: "image_url", image_url: b.image_url },
          ),
  }));
}

async function callLovableGateway(
  apiKey: string,
  req: AiCompletionRequest,
): Promise<AiCompletionResult> {
  const body = {
    model: req.model,
    messages: convertMessages(req.messages),
    temperature: req.temperature ?? 0.7,
    max_tokens: req.maxTokens ?? 2048,
    stream: false,
  };
  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "Lovable-API-Key": apiKey,
      "X-Lovable-AIG-SDK": "lovable-orchestrator",
    },
    body: JSON.stringify(body),
  });
  const raw = await res.text();
  let json: any = {};
  try {
    json = raw ? JSON.parse(raw) : {};
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    if (res.status === 429) throw new Error("Lovable AI rate limit hit. Please try again shortly.");
    if (res.status === 402)
      throw new Error("Lovable AI credits exhausted. Top up in workspace billing.");
    const msg = json?.error?.message ?? json?.error ?? raw ?? `Lovable AI ${res.status}`;
    throw new Error(typeof msg === "string" ? msg : JSON.stringify(msg));
  }
  const text = json?.choices?.[0]?.message?.content ?? "";
  return {
    text: typeof text === "string" ? text : JSON.stringify(text),
    tokensInput: json?.usage?.prompt_tokens,
    tokensOutput: json?.usage?.completion_tokens,
    raw: json,
  };
}

export const lovableAdapter: ProviderAdapter = {
  id: "lovable",
  label: "Lovable AI (free)",
  keyEnvVar: "LOVABLE_API_KEY",
  models: [
    "google/gemini-2.5-flash",
    "google/gemini-2.5-flash-lite",
    "google/gemini-2.5-pro",
    "google/gemini-3-flash-preview",
    "openai/gpt-5-mini",
    "openai/gpt-5-nano",
    "openai/gpt-5",
  ],
  defaultModel: "google/gemini-2.5-flash",
  supportsImages: true,
  pricing: {
    // Billed in Lovable credits, not USD. Zero here so cost tracking doesn't skew reports.
    "*": { in: 0, out: 0 },
  },
  complete: (req, key) => callLovableGateway(key, req),
};
