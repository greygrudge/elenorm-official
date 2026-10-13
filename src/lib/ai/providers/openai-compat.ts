/**
 * Shared implementation for any OpenAI-compatible endpoint.
 *
 * Shared TypeScript module.
 */
// Shared OpenAI-compatible chat completions caller.
// Used by OpenAI, Groq, and OpenRouter adapters.
import type { AiCompletionRequest, AiCompletionResult, AiMessage } from "./types";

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

export async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  req: AiCompletionRequest,
  extraHeaders: Record<string, string> = {},
  opts: { normalizeModelFor?: string } = {},
): Promise<AiCompletionResult> {
  let model = req.model;
  if (opts.normalizeModelFor) {
    const { normalizeModelId } = await import("../normalize-model");
    model = normalizeModelId(opts.normalizeModelFor, req.model);
  }
  const body = {
    model,
    messages: convertMessages(req.messages),
    temperature: req.temperature ?? 0.7,
    max_tokens: req.maxTokens ?? 2048,
  };
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  });
  const json: any = await res.json();
  if (!res.ok) {
    throw new Error(json?.error?.message ?? `Provider ${res.status}`);
  }
  const text = json?.choices?.[0]?.message?.content ?? "";
  return {
    text: typeof text === "string" ? text : JSON.stringify(text),
    tokensInput: json?.usage?.prompt_tokens,
    tokensOutput: json?.usage?.completion_tokens,
    raw: json,
  };
}
