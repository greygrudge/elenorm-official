/**
 * Shared CSV export helpers.
 *
 * Every admin CSV export MUST route cell values through `csvCell` so values
 * supplied by shoppers (names, emails, review text, device fields) can never
 * be interpreted as spreadsheet formulas when staff open the file in Excel,
 * Google Sheets, or Numbers.
 */

const FORMULA_PREFIX = /^[\s]*[=+\-@]/;

/**
 * Neutralize a single CSV cell:
 *  - prefix values that start with =, +, -, @ (after whitespace) with a
 *    single quote so spreadsheet apps treat them as text
 *  - double internal quotes and wrap in quotes
 */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return `""`;
  let s = typeof value === "object" ? JSON.stringify(value) : String(value);
  if (FORMULA_PREFIX.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** Serialize rows of cells into a CSV document. */
export function csvRows(rows: unknown[][]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}
