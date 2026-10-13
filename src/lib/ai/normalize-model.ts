/**
 * Normalizes model name strings across providers (e.g. 'gpt-4o' vs 'openai/gpt-4o').
 *
 * Shared TypeScript module.
 */
// Model ID normalization per provider.
// OpenRouter uses "vendor/model" ids (e.g. "google/gemini-2.5-flash").
// Native provider endpoints reject the "vendor/" prefix.
// This helper strips a leading vendor prefix for providers that call native APIs.

// Native providers reject a leading "vendor/" prefix. HuggingFace and Custom
// endpoints DO want the full repo id, so they are NOT in this set.
const NATIVE_PROVIDERS = new Set(["gemini", "openai", "groq"]);

export function normalizeModelId(providerId: string, model: string): string {
  if (!model) return model;
  if (!NATIVE_PROVIDERS.has(providerId)) return model;
  // Strip a single "vendor/" prefix. Never strip more (some HF models have "/" in id).
  const idx = model.indexOf("/");
  if (idx > 0) return model.slice(idx + 1);
  return model;
}
