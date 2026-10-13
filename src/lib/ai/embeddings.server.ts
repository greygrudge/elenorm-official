/**
 * Server helper to generate vector embeddings for semantic search.
 *
 * Server-only module (never imported by the browser).
 */
// Embedding helper — uses Google Gemini text-embedding-004 (768 dims) to match
// the pgvector schema. Runs server-side only.

import { getApiKey } from "@/lib/api-keys.server";

const EMBEDDING_MODEL = "text-embedding-004";
const EMBEDDING_DIMS = 768;

export type EmbeddingResult = {
  embedding: number[];
  model: string;
};

export async function embedText(text: string): Promise<EmbeddingResult> {
  const key = await getApiKey("GEMINI_API_KEY");
  if (!key) throw new Error("GEMINI_API_KEY not configured");

  const trimmed = text.trim().slice(0, 8000);
  if (!trimmed) throw new Error("empty text");

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:embedContent?key=${key}`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        content: { parts: [{ text: trimmed }] },
      }),
      signal: AbortSignal.timeout(20000),
    },
  );
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Embedding failed (${res.status}): ${body.slice(0, 200)}`);
  }
  const json: any = await res.json();
  const values: number[] | undefined = json?.embedding?.values;
  if (!Array.isArray(values) || values.length !== EMBEDDING_DIMS) {
    throw new Error(
      `Embedding shape mismatch (got ${values?.length ?? 0}, expected ${EMBEDDING_DIMS})`,
    );
  }
  return { embedding: values, model: EMBEDDING_MODEL };
}

export function hashContent(s: string): string {
  // djb2 — good enough to detect content changes for embedding invalidation
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (h * 33) ^ s.charCodeAt(i);
  return String(h >>> 0);
}

export const EMBEDDING_MODEL_NAME = EMBEDDING_MODEL;
export const EMBEDDING_DIMENSIONS = EMBEDDING_DIMS;
