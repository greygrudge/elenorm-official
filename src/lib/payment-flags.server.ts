/**
 * Feature-flag gating for payment methods.
 *
 * The `payment_methods` table stays the single source of truth for payment
 * CONFIG (account numbers, instructions, ordering, enabled state). These flags
 * are an additive kill-switch layer on top of it: they let staff pull a whole
 * payment family out of checkout instantly — without editing the locked
 * payment configuration — and are enforced both when listing methods and when
 * an order is actually placed.
 *
 *   cash_on_delivery  -> `cod`
 *   bkash_payments    -> every manual-verification wallet (bkash, nagad, rocket…)
 *
 * Server-only module.
 */
import { isFlagOn } from "./feature-flags.server";

/** Wallet codes covered by the manual-verification (`bkash_payments`) flag. */
const MANUAL_WALLET_CODES = new Set(["bkash", "nagad", "rocket", "upay", "manual"]);

export function paymentFlagForCode(code: string): string | null {
  const c = (code || "").trim().toLowerCase();
  if (c === "cod" || c === "cash_on_delivery") return "cash_on_delivery";
  if (MANUAL_WALLET_CODES.has(c)) return "bkash_payments";
  return null; // Unknown/custom method: no flag gate, config alone decides.
}

/** True when the method's governing flag is ON (or it has no flag). */
export async function isPaymentMethodAllowed(code: string): Promise<boolean> {
  const flag = paymentFlagForCode(code);
  if (!flag) return true;
  return await isFlagOn(flag);
}

/**
 * Filter a list of configured methods down to the flag-allowed ones.
 * Resolves each distinct flag once (the flag reader is cached anyway).
 */
export async function filterAllowedPaymentMethods<T extends { code: string }>(
  methods: T[],
): Promise<T[]> {
  const flags = new Map<string, boolean>();
  for (const m of methods) {
    const f = paymentFlagForCode(m.code);
    if (f && !flags.has(f)) flags.set(f, await isFlagOn(f));
  }
  return methods.filter((m) => {
    const f = paymentFlagForCode(m.code);
    return !f || flags.get(f) !== false;
  });
}
