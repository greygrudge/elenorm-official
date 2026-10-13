/**
 * HuggingFace Inference API provider adapter.
 *
 * Shared TypeScript module.
 */
// Hugging Face Inference API adapter.
// Supports Text Generation and Vision-Language models via the router endpoint.
// Docs: https://huggingface.co/docs/inference-providers/index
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

// HF router exposes an OpenAI-compatible chat completions endpoint that fans
// out to many hosted providers. Model ids are the full HF repo path
// (e.g. "meta-llama/Llama-3.3-70B-Instruct").
async function callHfChat(apiKey: string, req: AiCompletionRequest): Promise<AiCompletionResult> {
  const body = {
    model: req.model,
    messages: convertMessages(req.messages),
    temperature: req.temperature ?? 0.7,
    max_tokens: req.maxTokens ?? 2048,
    stream: false,
  };
  const res = await fetch("https://router.huggingface.co/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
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
    const msg = json?.error?.message ?? json?.error ?? raw ?? `Hugging Face ${res.status}`;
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

export const huggingfaceAdapter: ProviderAdapter = {
  id: "huggingface",
  label: "Hugging Face",
  keyEnvVar: "HUGGINGFACE_API_KEY",
  models: [
    "meta-llama/Llama-3.3-70B-Instruct",
    "meta-llama/Llama-3.1-8B-Instruct",
    "mistralai/Mistral-7B-Instruct-v0.3",
    "Qwen/Qwen2.5-72B-Instruct",
    "google/gemma-2-9b-it",
  ],
  defaultModel: "meta-llama/Llama-3.3-70B-Instruct",
  // Vision is model-dependent on HF; safest default is text-only. Admin can
  // still pick a VLM manually and it will work if the underlying provider
  // supports image_url content blocks.
  supportsImages: false,
  pricing: {
    // Best-effort — HF router pricing varies per hosted provider; treat as estimate.
    "*": { in: 0.2, out: 0.6 },
  },
  complete: (req, key) => callHfChat(key, req),
};
