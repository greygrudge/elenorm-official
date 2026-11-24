/**
 * React context for the shopping cart. Persists to localStorage. Exposes useCart() with add/remove/update/clear.
 *
 * Shared TypeScript module.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { trackAddToCart, trackRemoveFromCart } from "@/lib/analytics/track";


export type CartItem = {
  productId: string;
  variantId: string;
  slug: string;
  name: string;
  size: string;
  color?: string;
  price: number;
  qty: number;
  image?: string;
  maxStock: number;
  customDesignUrl?: string | null;
  customDesignFilePath?: string | null;
  note?: string | null;
};

/**
 * A correction applied to one cart line after reconciling against live
 * catalogue state (see cart-validate.functions.ts).
 */
export type CartFix = {
  index: number;
  remove?: boolean;
  qty?: number;
  price?: number;
  maxStock?: number;
};

type CartCtx = {
  items: CartItem[];
  addItem: (item: CartItem, options?: { openDrawer?: boolean }) => void;
  updateQty: (index: number, qty: number) => void;
  removeItem: (index: number) => void;
  applyFixes: (fixes: CartFix[]) => void;
  clear: () => void;
  subtotal: number;
  count: number;
  hydrated: boolean;
  isOpen: boolean;
  openCart: () => void;
  closeCart: () => void;
  toggleCart: () => void;
};

const Ctx = createContext<CartCtx | null>(null);
export const CART_STORAGE_KEY = "elenorm_cart";
const STORAGE_KEY = CART_STORAGE_KEY;

const num = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? v : fallback;

/**
 * Defensive rehydration: localStorage is user-writable and may hold data from
 * an older cart shape. Anything that isn't a well-formed line is dropped so a
 * single corrupt entry can never produce NaN totals or crash the cart page.
 */
function sanitize(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CartItem[] = [];
  for (const it of raw) {
    if (!it || typeof it !== "object") continue;
    const r = it as Record<string, unknown>;
    if (typeof r.variantId !== "string" || typeof r.productId !== "string") continue;
    const maxStock = Math.max(0, Math.floor(num(r.maxStock, 0)));
    const qty = Math.max(1, Math.floor(num(r.qty, 1)));
    out.push({
      productId: r.productId,
      variantId: r.variantId,
      slug: typeof r.slug === "string" ? r.slug : "",
      name: typeof r.name === "string" ? r.name : "",
      size: typeof r.size === "string" ? r.size : "",
      color: typeof r.color === "string" ? r.color : undefined,
      price: Math.max(0, num(r.price, 0)),
      qty: maxStock > 0 ? Math.min(qty, maxStock) : qty,
      image: typeof r.image === "string" ? r.image : undefined,
      maxStock,
      customDesignUrl: typeof r.customDesignUrl === "string" ? r.customDesignUrl : null,
      customDesignFilePath:
        typeof r.customDesignFilePath === "string" ? r.customDesignFilePath : null,
      note: typeof r.note === "string" ? r.note : null,
    });
  }
  return out;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const openCart = () => setIsOpen(true);
  const closeCart = () => setIsOpen(false);
  const toggleCart = () => setIsOpen((prev) => !prev);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setItems(sanitize(JSON.parse(raw)));
    } catch {
      /* corrupt or unavailable storage — start from an empty cart */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      /* quota exceeded / private mode — cart still works in memory */
    }
  }, [items, hydrated]);

  const addItem = (item: CartItem, options?: { openDrawer?: boolean }) => {
    // Measurement: one funnel event per add, regardless of which surface
    // (product page, quick view, cart restore) triggered it.
    trackAddToCart(item);
    // Never let a line drop to 0 (out-of-stock variants) — reconciliation
    // surfaces stock problems, but a 0-qty line renders as a broken row.
    const clamp = (qty: number, maxStock: number) =>
      Math.max(1, maxStock > 0 ? Math.min(qty, maxStock) : qty);
    setItems((prev) => {
      // Custom design or per-item note items are always a unique line.
      const isUnique = !!(
        item.customDesignUrl ||
        item.customDesignFilePath ||
        (item.note && item.note.trim())
      );
      if (isUnique) {
        return [...prev, { ...item, qty: clamp(item.qty, item.maxStock) }];
      }
      const existing = prev.find(
        (p) =>
          p.variantId === item.variantId &&
          !p.customDesignUrl &&
          !p.customDesignFilePath &&
          !p.note,
      );
      if (existing) {
        const nextQty = clamp(existing.qty + item.qty, item.maxStock);
        return prev.map((p) => (p === existing ? { ...p, qty: nextQty } : p));
      }
      return [...prev, { ...item, qty: clamp(item.qty, item.maxStock) }];
    });

    if (options?.openDrawer !== false) {
      setIsOpen(true);
    }
  };

  const updateQty = (index: number, qty: number) => {
    setItems((prev) =>
      prev.map((p, i) =>
        i === index
          ? { ...p, qty: Math.max(1, p.maxStock > 0 ? Math.min(qty, p.maxStock) : qty) }
          : p,
      ),
    );
  };

  const removeItem = (index: number) => {
    const line = items[index];
    if (line) trackRemoveFromCart(line);
    setItems((prev) => prev.filter((_, i) => i !== index));
  };

  /**
   * Apply reconciliation fixes in one state update. Removals are handled by
   * index in the original list so several corrections can never shift each
   * other's target line.
   */
  const applyFixes = (fixes: CartFix[]) => {
    if (fixes.length === 0) return;
    const removed = new Set(fixes.filter((f) => f.remove).map((f) => f.index));
    const patch = new Map(fixes.filter((f) => !f.remove).map((f) => [f.index, f]));
    setItems((prev) =>
      prev
        .map((p, i) => {
          if (removed.has(i)) return null;
          const fix = patch.get(i);
          if (!fix) return p;
          const maxStock = fix.maxStock ?? p.maxStock;
          const qty = Math.max(1, Math.min(fix.qty ?? p.qty, Math.max(1, maxStock)));
          return { ...p, maxStock, qty, price: fix.price ?? p.price };
        })
        .filter((p): p is CartItem => p !== null),
    );
  };

  const clear = () => setItems([]);

  const subtotal = items.reduce((sum, i) => sum + i.price * i.qty, 0);
  const count = items.reduce((sum, i) => sum + i.qty, 0);

  return (
    <Ctx.Provider
      value={{
        items,
        addItem,
        updateQty,
        removeItem,
        applyFixes,
        clear,
        subtotal,
        count,
        hydrated,
        isOpen,
        openCart,
        closeCart,
        toggleCart,
      }}
    >
      {children}
      {hydrated && (
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {count > 0 ? `Shopping bag updated: ${count} ${count === 1 ? "item" : "items"}.` : ""}
        </div>
      )}
    </Ctx.Provider>
  );
}

export function useCart() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
