/**
 * Session-scoped promo code persistence shared between Cart Drawer and Checkout.
 * Allows shoppers to preview a discount in CartDrawer and carry the code cleanly
 * into /checkout where it is re-validated server-side.
 */

const PROMO_SESSION_KEY = "elenorm_pending_promo";

export type SavedPromoSession = {
  code: string;
  discount: number;
  message: string;
};

export function readPendingPromo(): SavedPromoSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(PROMO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPromoSession>;
    if (typeof parsed.code === "string" && parsed.code.trim()) {
      return {
        code: parsed.code.trim(),
        discount: typeof parsed.discount === "number" ? parsed.discount : 0,
        message: typeof parsed.message === "string" ? parsed.message : "",
      };
    }
  } catch {
    /* sessionStorage unavailable */
  }
  return null;
}

export function writePendingPromo(promo: SavedPromoSession | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!promo) {
      window.sessionStorage.removeItem(PROMO_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(PROMO_SESSION_KEY, JSON.stringify(promo));
    }
  } catch {
    /* sessionStorage unavailable */
  }
}
