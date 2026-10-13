/**
 * Document numbering.
 *
 * A number format is a token string, e.g. `INV-{YYYY}-{SEQ:6}`. Tokens:
 *
 *   {PREFIX}   configured store invoice prefix (e.g. `INV-`)
 *   {YYYY}     4-digit year of the issue date
 *   {YY}       2-digit year
 *   {MM}       2-digit month
 *   {DD}       2-digit day
 *   {ORDER}    the source record's human number (e.g. `ELN-1042`)
 *   {SEQ}      numeric tail derived from the record number (stable, no counter)
 *   {SEQ:n}    same, zero-padded to n digits (n = 1..12)
 *   {ID}       first 8 chars of the record UUID, uppercased
 *
 * `{SEQ}` is intentionally derived from the record rather than a database
 * counter: reprinting an invoice must always yield the same number.
 *
 * Shared TypeScript module.
 */

export type NumberContext = {
  /** Human-readable record number, e.g. "ELN-1042". */
  recordNumber: string;
  /** Record UUID. */
  recordId: string;
  /** Issue date. */
  date: Date;
  /** Store-level prefix from Settings → Store. */
  prefix: string;
};

const pad = (n: number, len: number) => String(n).padStart(len, "0");

/** Digits found in the record number, else a stable hash of the UUID. */
function sequenceOf(ctx: NumberContext): string {
  const digits = (ctx.recordNumber || "").replace(/\D+/g, "");
  if (digits) return digits.replace(/^0+(?=\d)/, "");
  // Deterministic fallback: FNV-1a over the UUID, 6 digits.
  let h = 0x811c9dc5;
  for (const ch of ctx.recordId || "") {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return String(h % 1_000_000);
}

/** Render a number format against a record. Unknown tokens are left intact. */
export function formatDocumentNumber(format: string, ctx: NumberContext): string {
  const fmt = (format || "").trim() || "{PREFIX}{SEQ:6}";
  const d = isNaN(ctx.date.getTime()) ? new Date() : ctx.date;
  const seq = sequenceOf(ctx);
  return fmt.replace(/\{(PREFIX|YYYY|YY|MM|DD|ORDER|ID|SEQ)(?::(\d{1,2}))?\}/g, (_m, key, len) => {
    switch (key) {
      case "PREFIX":
        return ctx.prefix ?? "";
      case "YYYY":
        return String(d.getFullYear());
      case "YY":
        return pad(d.getFullYear() % 100, 2);
      case "MM":
        return pad(d.getMonth() + 1, 2);
      case "DD":
        return pad(d.getDate(), 2);
      case "ORDER":
        return ctx.recordNumber || "";
      case "ID":
        return (ctx.recordId || "").replace(/-/g, "").slice(0, 8).toUpperCase();
      case "SEQ": {
        const width = Math.min(12, Math.max(1, Number(len) || 0));
        return len ? seq.padStart(width, "0") : seq;
      }
      default:
        return _m;
    }
  });
}

/** Human-readable list of supported tokens, for the admin settings UI. */
export const NUMBER_TOKENS: { token: string; description: string }[] = [
  { token: "{PREFIX}", description: "Store invoice prefix (Settings → Store)" },
  { token: "{YYYY}", description: "Year, 4 digits" },
  { token: "{YY}", description: "Year, 2 digits" },
  { token: "{MM}", description: "Month, 2 digits" },
  { token: "{DD}", description: "Day, 2 digits" },
  { token: "{ORDER}", description: "Order number, e.g. ELN-1042" },
  { token: "{SEQ}", description: "Digits of the order number" },
  { token: "{SEQ:6}", description: "Same, zero-padded to 6" },
  { token: "{ID}", description: "First 8 characters of the record id" },
];
