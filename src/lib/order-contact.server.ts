/**
 * Shared ownership check for guest-facing order flows (tracking + returns).
 *
 * Server-only helper.
 *
 * Both surfaces let an unauthenticated visitor prove they own an order by
 * supplying the email or phone number on it. The phone comparison used to
 * accept ANY common suffix, so a 3-4 digit tail satisfied the check — a tiny
 * brute-force space that leaked order contents and allowed filing returns on
 * someone else's order. We now require the full national number (last 9
 * digits, which is the unique part of a Bangladeshi 01XXXXXXXXX mobile) so
 * country-code and leading-zero variations still match while partial guesses
 * do not.
 */

/** Minimum digits a caller must supply for a phone-based ownership match. */
export const MIN_PHONE_DIGITS = 9;

function digitsOnly(v: string): string {
  return v.replace(/\D+/g, "");
}

/**
 * True when `contact` is the email address on the order, or a phone number
 * that resolves to the same subscriber number.
 */
export function orderContactMatches(
  contact: string,
  orderEmail: string | null | undefined,
  orderPhone: string | null | undefined,
): boolean {
  const supplied = contact.trim().toLowerCase();
  if (!supplied) return false;

  const email = (orderEmail ?? "").trim().toLowerCase();
  if (email && email === supplied) return true;

  const orderDigits = digitsOnly(orderPhone ?? "");
  const suppliedDigits = digitsOnly(supplied);
  if (orderDigits.length < MIN_PHONE_DIGITS || suppliedDigits.length < MIN_PHONE_DIGITS) {
    return false;
  }
  return (
    orderDigits.slice(-MIN_PHONE_DIGITS) === suppliedDigits.slice(-MIN_PHONE_DIGITS)
  );
}
