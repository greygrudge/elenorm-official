/**
 * Pure isomorphic HTTP request & payload guards:
 * - Trusted proxy IP extraction (Vercel edge headers before XFF; never spoofable cf-connecting-ip)
 * - Bounded JSON parsing with byte-size and nesting-depth caps (anti-DoS)
 * - Bounded Zod record helper for arbitrary metadata blobs
 */
import { z } from "zod";

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g;
const textEncoder = new TextEncoder();

export function extractTrustedClientIp(
  headers: { get(name: string): string | null } | null | undefined,
): string {
  if (!headers) return "unknown";
  const raw =
    headers.get("x-vercel-forwarded-for")?.split(",")[0] ??
    headers.get("x-real-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0] ??
    "";
  const cleaned = raw.replace(CONTROL_CHARS_RE, "").trim().slice(0, 64);
  return cleaned || "unknown";
}

export function jsonDepthWithinLimit(value: unknown, maxDepth = 8): boolean {
  if (maxDepth < 1) return value === null || typeof value !== "object";
  const stack: Array<{ node: unknown; depth: number }> = [{ node: value, depth: 0 }];
  while (stack.length > 0) {
    const item = stack.pop()!;
    const { node, depth } = item;
    if (node === null || typeof node !== "object") continue;
    if (depth >= maxDepth) return false;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        const child = node[i];
        if (child !== null && typeof child === "object") {
          stack.push({ node: child, depth: depth + 1 });
        }
      }
    } else {
      for (const child of Object.values(node as Record<string, unknown>)) {
        if (child !== null && typeof child === "object") {
          stack.push({ node: child, depth: depth + 1 });
        }
      }
    }
  }
  return true;
}

export function jsonByteSizeWithinLimit(value: unknown, maxBytes: number): boolean {
  try {
    const serialized = JSON.stringify(value);
    if (serialized === undefined) return false;
    return textEncoder.encode(serialized).byteLength <= maxBytes;
  } catch {
    return false;
  }
}

export type BoundedJsonResult =
  | { ok: true; data: unknown; raw: string }
  | { ok: false; status: 400 | 413; error: string };

export function parseBoundedJson(
  raw: string,
  opts: { maxBytes: number; maxDepth?: number },
): BoundedJsonResult {
  if (textEncoder.encode(raw).byteLength > opts.maxBytes) {
    return { ok: false, status: 413, error: "payload_too_large" };
  }
  if (!raw.trim()) {
    return { ok: false, status: 400, error: "empty_body" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, status: 400, error: "bad_json" };
  }
  if (!jsonDepthWithinLimit(parsed, opts.maxDepth ?? 8)) {
    return { ok: false, status: 400, error: "payload_too_deep" };
  }
  return { ok: true, data: parsed, raw };
}

export async function readBoundedJson(
  request: Request,
  opts: { maxBytes: number; maxDepth?: number; allowEmpty?: boolean },
): Promise<BoundedJsonResult | { ok: true; empty: true; data: null; raw: "" }> {
  const clHeader = request.headers.get("content-length");
  if (clHeader) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > opts.maxBytes) {
      return { ok: false, status: 413, error: "payload_too_large" };
    }
  }
  const raw = await request.text();
  if (opts.allowEmpty && !raw) {
    return { ok: true, empty: true, data: null, raw: "" };
  }
  return parseBoundedJson(raw, opts);
}

export function boundedMetaRecord(maxBytes = 4096, maxDepth = 5) {
  return z
    .record(z.string().max(80), z.unknown())
    .refine(
      (v) => jsonDepthWithinLimit(v, maxDepth) && jsonByteSizeWithinLimit(v, maxBytes),
      "Metadata payload exceeds allowed size or depth",
    );
}
