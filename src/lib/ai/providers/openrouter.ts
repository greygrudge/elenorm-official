/**
 * OpenRouter provider adapter (proxies dozens of models).
 *
 * Shared TypeScript module.
 */
import type { ProviderAdapter } from "./types";
import { callOpenAiCompatible } from "./openai-compat";

export const openrouterAdapter: ProviderAdapter = {
  id: "openrouter",
  label: "OpenRouter",
  keyEnvVar: "OPENROUTER_API_KEY",
  models: [
    "google/gemini-2.5-flash",
    "google/gemini-2.5-pro",
    "openai/gpt-4o-mini",
    "openai/gpt-4o",
    "anthropic/claude-3.5-sonnet",
    "meta-llama/llama-3.3-70b-instruct",
  ],
  defaultModel: "google/gemini-2.5-flash",
  supportsImages: true,
  pricing: {
    "google/gemini-2.5-flash": { in: 0.075, out: 0.3 },
    "google/gemini-2.5-pro": { in: 1.25, out: 10.0 },
    "openai/gpt-4o-mini": { in: 0.15, out: 0.6 },
    "openai/gpt-4o": { in: 2.5, out: 10.0 },
    "anthropic/claude-3.5-sonnet": { in: 3.0, out: 15.0 },
    "meta-llama/llama-3.3-70b-instruct": { in: 0.12, out: 0.3 },
    "*": { in: 1.0, out: 3.0 },
  },
  complete: (req, key) =>
    callOpenAiCompatible("https://openrouter.ai/api/v1", key, req, {
      "http-referer":
        process.env.PUBLIC_SITE_URL || process.env.SITE_URL || "https://elenormbd.shop",
      "x-title": "ELENORM Admin",
    }),
};
