/**
 * Formatting helpers: money (BDT ৳), dates, phone numbers.
 *
 * Shared TypeScript module.
 */
/**
 * Currency symbol used by every money label on the site. Admin →
 * Settings → Store & Invoicing owns the value; `ThemeApplier` pushes it
 * here once site settings resolve so the synchronous formatter below
 * stays cheap (it is called thousands of times per render pass).
 */
let CURRENCY_SYMBOL = "৳";

export function setCurrencySymbol(symbol: string | null | undefined) {
  const next = (symbol ?? "").trim();
  if (next) CURRENCY_SYMBOL = next;
}

export function getCurrencySymbol(): string {
  return CURRENCY_SYMBOL;
}

export function formatBDT(amount: number | null | undefined): string {
  const n = typeof amount === "number" && !Number.isNaN(amount) ? amount : 0;
  return `${CURRENCY_SYMBOL}${n.toLocaleString("en-BD")}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export const DELIVERY_FEES = { dhaka: 70, outside: 130 } as const;
export type DeliveryArea = keyof typeof DELIVERY_FEES;
