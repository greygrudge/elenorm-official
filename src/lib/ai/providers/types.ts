/**
 * Shared TypeScript types for all AI providers.
 *
 * Shared TypeScript module.
 */
// Common provider adapter interface for the AI Orchestrator.
// Every provider (Gemini, OpenAI, Groq, OpenRouter, …) implements ProviderAdapter.
// Business logic never talks to a provider directly — only through the orchestrator.

export type AiContentBlock =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

export type AiMessage = {
  role: "system" | "user" | "assistant";
  content: string | AiContentBlock[];
};

export type AiCompletionRequest = {
  model: string;
  messages: AiMessage[];
  temperature?: number;
  maxTokens?: number;
};

export type AiCompletionResult = {
  text: string;
  tokensInput?: number;
  tokensOutput?: number;
  raw?: unknown;
};

export type ProviderId =
  | "lovable"
  | "gemini"
  | "openai"
  | "groq"
  | "openrouter"
  | "huggingface"
  | "custom";

export type ProviderAdapter = {
  id: ProviderId;
  label: string;
  keyEnvVar: string;
  models: string[];
  defaultModel: string;
  supportsImages: boolean;
  // Rough USD per 1K tokens for cost estimation. { in, out } per model, or a single fallback.
  pricing: Record<string, { in: number; out: number }>;
  complete(req: AiCompletionRequest, apiKey: string): Promise<AiCompletionResult>;
};

export function estimateCost(
  pricing: ProviderAdapter["pricing"],
  model: string,
  tokensIn: number,
  tokensOut: number,
): number {
  const p = pricing[model] ?? pricing["*"] ?? { in: 0, out: 0 };
  return (tokensIn / 1000) * p.in + (tokensOut / 1000) * p.out;
}
