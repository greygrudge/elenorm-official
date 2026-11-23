/**
 * Input sanitization & anti-XSS protection library.
 *
 * Strips script tags, HTML markup, executable protocols, and dangerous attributes
 * from user input before persistence.
 */

/** Strips all HTML tags and control sequences, returning clean plain text. */
export function sanitizePlainText(input: unknown): string {
  if (typeof input !== "string") return "";
  let clean = input.trim();
  // Strip control characters except newline and tab
  clean = clean.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  // Strip script and style tags completely including their inner text
  clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "");
  clean = clean.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "");
  // Repeatedly strip HTML tags to defeat nested/obfuscated vectors (e.g. <scr<script>ipt>)
  let prev = "";
  while (prev !== clean) {
    prev = clean;
    clean = clean.replace(/<[^>]*>?/gm, "");
  }
  // Strip javascript:, data:text/html, vbscript: schemes
  clean = clean.replace(/\b(javascript|vbscript|data):/gi, "");
  // Escape unescaped angle brackets and quotes
  clean = clean
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
  return clean.trim();
}

/** Soft sanitization: strips executable script tags and handlers, keeping human punctuation intact. */
export function stripHtmlTags(input: unknown): string {
  if (typeof input !== "string") return "";
  let clean = input.trim();
  // Strip null bytes
  clean = clean.replace(/\0/g, "");
  // Strip script and style tags completely including their inner text
  clean = clean.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "");
  clean = clean.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "");
  // Strip complete tags
  let prev = "";
  while (prev !== clean) {
    prev = clean;
    clean = clean.replace(/<[^>]*>?/gm, "");
  }
  // Strip event handler patterns
  clean = clean.replace(/on\w+\s*=/gi, "");
  // Strip javascript: / data: URI tricks
  clean = clean.replace(/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, "");
  return clean.trim();
}
