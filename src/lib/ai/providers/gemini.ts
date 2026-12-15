/**
 * Google Gemini provider adapter.
 *
 * Shared TypeScript module.
 */
import type { AiContentBlock, AiMessage, ProviderAdapter } from "./types";
import { normalizeModelId } from "../normalize-model";

const MAX_INLINE_IMAGE_BYTES = 10 * 1024 * 1024;

// Fetch a remote image and return {mimeType, base64} for Gemini inline_data.
async function urlToInline(url: string): Promise<{ mimeType: string; data: string }> {
  if (url.startsWith("data:")) {
    const m = url.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i);
    if (!m) throw new Error("Invalid image data URL");
    return { mimeType: m[1], data: m[2] };
  }
  const { safeFetch } = await import("@/lib/ssrf.server");
  const res = await safeFetch(url, { maxBytes: MAX_INLINE_IMAGE_BYTES, timeoutMs: 10_000 });
  if (!res.ok) throw new Error(`Image fetch failed: ${res.status}`);
  const mimeType = res.headers.get("content-type") ?? "image/jpeg";
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > MAX_INLINE_IMAGE_BYTES) {
    throw new Error("Image exceeds maximum allowed size");
  }
  let bin = "";
  for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
  return { mimeType, data: btoa(bin) };
}

async function messageToParts(msg: AiMessage): Promise<any[]> {
  if (typeof msg.content === "string") return [{ text: msg.content }];
  const parts: any[] = [];
  for (const block of msg.content as AiContentBlock[]) {
    if (block.type === "text") parts.push({ text: block.text });
    else if (block.type === "image_url") {
      const { mimeType, data } = await urlToInline(block.image_url.url);
      parts.push({ inline_data: { mime_type: mimeType, data } });
    }
  }
  return parts;
}

export const geminiAdapter: ProviderAdapter = {
  id: "gemini",
  label: "Google Gemini",
  keyEnvVar: "GEMINI_API_KEY",
  models: [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.5-pro",
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
  ],
  defaultModel: "gemini-2.5-flash",
  supportsImages: true,
  pricing: {
    "gemini-2.5-flash": { in: 0.075, out: 0.3 },
    "gemini-2.5-flash-lite": { in: 0.0375, out: 0.15 },
    "gemini-2.5-pro": { in: 1.25, out: 10.0 },
    "gemini-2.0-flash": { in: 0.075, out: 0.3 },
    "gemini-2.0-flash-lite": { in: 0.0375, out: 0.15 },
    "*": { in: 0.1, out: 0.4 },
  },
  async complete(req, apiKey) {
    const systemMsgs = req.messages.filter((m) => m.role === "system");
    const rest = req.messages.filter((m) => m.role !== "system");
    const contents = await Promise.all(
      rest.map(async (m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: await messageToParts(m),
      })),
    );
    const body: any = {
      contents,
      generationConfig: {
        temperature: req.temperature ?? 0.7,
        maxOutputTokens: req.maxTokens ?? 2048,
      },
    };
    if (systemMsgs.length > 0) {
      const sysText = systemMsgs
        .map((m) => (typeof m.content === "string" ? m.content : ""))
        .join("\n\n");
      body.systemInstruction = { role: "system", parts: [{ text: sysText }] };
    }

    const model = normalizeModelId("gemini", req.model);
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json: any = await res.json();
    if (!res.ok) {
      throw new Error(json?.error?.message ?? `Gemini ${res.status}`);
    }
    const text =
      json?.candidates?.[0]?.content?.parts
        ?.map((p: any) => p.text)
        .filter(Boolean)
        .join("") ?? "";
    return {
      text,
      tokensInput: json?.usageMetadata?.promptTokenCount,
      tokensOutput: json?.usageMetadata?.candidatesTokenCount,
      raw: json,
    };
  },
};
