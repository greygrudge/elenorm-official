/**
 * Custom OpenAI-compatible provider (user-supplied base URL).
 *
 * Shared TypeScript module.
 */
// Custom OpenAI-compatible endpoint adapter.
// Base URL + API key are runtime-configurable via api_keys table:
//   CUSTOM_OPENAI_BASE_URL   (e.g. https://my-vllm.example.com/v1)
//   CUSTOM_OPENAI_API_KEY    (bearer token; may be any string the server accepts)
//   CUSTOM_OPENAI_MODEL      (default model id served by the endpoint)
//
// Works with vLLM, LocalAI, LiteLLM, Together, Anyscale, self-hosted Ollama
// EXPOSED OVER PUBLIC HTTPS, and any other OpenAI-compatible /v1/chat/completions
// server. Cannot reach LAN-only Ollama from Cloudflare Workers.
import type { AiCompletionRequest, AiCompletionResult, ProviderAdapter } from "./types";
import { callOpenAiCompatible } from "./openai-compat";

async function callCustom(req: AiCompletionRequest, key: string): Promise<AiCompletionResult> {
  const { getApiKey } = await import("@/lib/api-keys.server");
  const baseUrl = (await getApiKey("CUSTOM_OPENAI_BASE_URL"))?.replace(/\/$/, "");
  if (!baseUrl) {
    throw new Error(
      "Custom endpoint is not configured. Set CUSTOM_OPENAI_BASE_URL in Admin → API Keys (public HTTPS URL ending in /v1).",
    );
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new Error("CUSTOM_OPENAI_BASE_URL must start with https:// (public URL, not LAN).");
  }
  return callOpenAiCompatible(baseUrl, key, req);
}

export const customOpenAiAdapter: ProviderAdapter = {
  id: "custom",
  label: "Custom (OpenAI-compatible)",
  keyEnvVar: "CUSTOM_OPENAI_API_KEY",
  // Model list is unknown at build time. Provide a common default; admin sets
  // the real id via CUSTOM_OPENAI_MODEL or the model field on the AI Settings page.
  models: [
    "gpt-4o-mini",
    "meta-llama/Llama-3.3-70B-Instruct",
    "mistralai/Mistral-7B-Instruct-v0.3",
    "qwen2.5-coder:32b",
  ],
  defaultModel: "gpt-4o-mini",
  supportsImages: true,
  pricing: { "*": { in: 0, out: 0 } },
  complete: (req, key) => callCustom(req, key),
};
