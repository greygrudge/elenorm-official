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

// In-memory LRU cache for query embeddings to avoid repeated Gemini API roundtrips
const queryEmbeddingCache = new Map<string, { embedding: number[]; model: string; exp: number }>();
const EMBEDDING_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_ENTRIES = 500;

export async function embedText(text: string): Promise<EmbeddingResult> {
  const trimmed = text.trim().slice(0, 8000);
  if (!trimmed) throw new Error("empty text");

  const cacheKey = trimmed.toLowerCase();
  const cached = queryEmbeddingCache.get(cacheKey);
  if (cached && cached.exp > Date.now()) {
    return { embedding: cached.embedding, model: cached.model };
  }

  const key = await getApiKey("GEMINI_API_KEY");
  if (!key) throw new Error("GEMINI_API_KEY not configured");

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

  if (queryEmbeddingCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = queryEmbeddingCache.keys().next().value;
    if (oldestKey) queryEmbeddingCache.delete(oldestKey);
  }
  queryEmbeddingCache.set(cacheKey, {
    embedding: values,
    model: EMBEDDING_MODEL,
    exp: Date.now() + EMBEDDING_CACHE_TTL_MS,
  });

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
