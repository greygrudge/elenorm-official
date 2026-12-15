/**
 * PostgREST filter safety.
 *
 * Free-text search terms are interpolated into `.or()` filter strings where
 * commas, parentheses, dots and backslashes have structural meaning. A term
 * containing them can alter the query shape. `safeOrTerm` strips every
 * character that is structural in PostgREST filter syntax (and LIKE
 * wildcards) so the caller's text is always matched literally.
 */
export function safeOrTerm(raw: string): string {
  return raw
    .replace(/[%,().\\_"'\*]/g, "")
    .trim()
    .slice(0, 200);
}
