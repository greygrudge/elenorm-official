/**
 * Registry that maps provider id -> provider adapter.
 *
 * Shared TypeScript module.
 */
import { lovableAdapter } from "./lovable";
import { geminiAdapter } from "./gemini";
import { openaiAdapter } from "./openai";
import { groqAdapter } from "./groq";
import { openrouterAdapter } from "./openrouter";
import { huggingfaceAdapter } from "./huggingface";
import { customOpenAiAdapter } from "./custom";
import type { ProviderAdapter, ProviderId } from "./types";

// Plugin-style registry. To add a new provider: create adapter, register here.
export const PROVIDERS: Record<ProviderId, ProviderAdapter> = {
  lovable: lovableAdapter,
  gemini: geminiAdapter,
  openai: openaiAdapter,
  groq: groqAdapter,
  openrouter: openrouterAdapter,
  huggingface: huggingfaceAdapter,
  custom: customOpenAiAdapter,
};

export const PROVIDER_LIST: ProviderAdapter[] = Object.values(PROVIDERS);

export function getProvider(id: string): ProviderAdapter {
  const p = PROVIDERS[id as ProviderId];
  if (!p) throw new Error(`Unknown AI provider: ${id}`);
  return p;
}

export type { ProviderAdapter, ProviderId } from "./types";
