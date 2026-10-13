/**
 * Hash function that groups identical errors so we don't get 1000 duplicate rows.
 *
 * Shared TypeScript module.
 */
// Deterministic incident fingerprinting shared between client + server.
// Groups an error stream into one incident when route + error-type + message
// shape + top stack frame match. Kept dependency-free.

export type FingerprintInput = {
  route: string | null;
  source: string | null;
  message: string;
  stack: string | null;
};

function normalizeMessage(msg: string): string {
  return (msg ?? "")
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(/\b[0-9a-fA-F]{8}-[0-9a-fA-F-]{27,}\b/g, "<uuid>")
    .replace(/\b\d{5,}\b/g, "<num>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200)
    .toLowerCase();
}

function topStackFrame(stack: string | null): string {
  if (!stack) return "";
  const line =
    stack
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l.startsWith("at ")) ?? "";
  return line
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(/:\d+:\d+/g, "")
    .slice(0, 200);
}

function extractErrorType(msg: string): string {
  const m = /^([A-Z][A-Za-z]*Error)\b/.exec(msg ?? "");
  return m ? m[1] : "Error";
}

// FNV-1a 32-bit hash, hex encoded.
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export function fingerprint(input: FingerprintInput): string {
  const parts = [
    input.route ?? "",
    extractErrorType(input.message),
    normalizeMessage(input.message),
    topStackFrame(input.stack),
  ];
  return hash(parts.join("|"));
}

// Whether a route is customer-facing (public storefront, checkout, auth,
// public APIs) vs internal admin/staff surface.
export function isCustomerFacingRoute(route: string | null): boolean {
  if (!route) return false;
  const r = route.toLowerCase();
  if (r.startsWith("/admin") || r.startsWith("/_authenticated/admin")) return false;
  if (r.startsWith("/api/public")) return true;
  if (
    r.startsWith("/checkout") ||
    r.startsWith("/cart") ||
    r.startsWith("/auth") ||
    r.startsWith("/reset-password") ||
    r.startsWith("/forgot-password") ||
    r.startsWith("/order") ||
    r.startsWith("/track-order") ||
    r.startsWith("/product") ||
    
    r.startsWith("/shop") ||
    r.startsWith("/search") ||
    r.startsWith("/account") ||
    r === "/" ||
    r.startsWith("/wishlist")
  ) {
    return true;
  }
  return false;
}

export const SEVERITY_RANK: Record<string, number> = {
  critical: 4,
  error: 3,
  warning: 2,
  info: 1,
};
