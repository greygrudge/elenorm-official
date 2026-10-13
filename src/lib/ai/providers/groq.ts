/**
 * Groq provider adapter (fast Llama models).
 *
 * Shared TypeScript module.
 */
import type { ProviderAdapter } from "./types";
import { callOpenAiCompatible } from "./openai-compat";

export const groqAdapter: ProviderAdapter = {
  id: "groq",
  label: "Groq",
  keyEnvVar: "GROQ_API_KEY",
  models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "mixtral-8x7b-32768", "gemma2-9b-it"],
  defaultModel: "llama-3.3-70b-versatile",
  supportsImages: false,
  pricing: {
    "llama-3.3-70b-versatile": { in: 0.59, out: 0.79 },
    "llama-3.1-8b-instant": { in: 0.05, out: 0.08 },
    "mixtral-8x7b-32768": { in: 0.24, out: 0.24 },
    "gemma2-9b-it": { in: 0.2, out: 0.2 },
    "*": { in: 0.3, out: 0.4 },
  },
  complete: (req, key) =>
    callOpenAiCompatible(
      "https://api.groq.com/openai/v1",
      key,
      req,
      {},
      { normalizeModelFor: "groq" },
    ),
};
