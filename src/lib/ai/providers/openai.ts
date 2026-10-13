/**
 * OpenAI provider adapter.
 *
 * Shared TypeScript module.
 */
import type { ProviderAdapter } from "./types";
import { callOpenAiCompatible } from "./openai-compat";

export const openaiAdapter: ProviderAdapter = {
  id: "openai",
  label: "OpenAI",
  keyEnvVar: "OPENAI_API_KEY",
  models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
  defaultModel: "gpt-4o-mini",
  supportsImages: true,
  pricing: {
    "gpt-4o-mini": { in: 0.15, out: 0.6 },
    "gpt-4o": { in: 2.5, out: 10.0 },
    "gpt-4.1-mini": { in: 0.4, out: 1.6 },
    "gpt-4.1": { in: 2.0, out: 8.0 },
    "*": { in: 1.0, out: 4.0 },
  },
  complete: (req, key) =>
    callOpenAiCompatible(
      "https://api.openai.com/v1",
      key,
      req,
      {},
      { normalizeModelFor: "openai" },
    ),
};
