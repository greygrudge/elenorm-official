/**
 * The shopping cart page (/cart). Lists items the user added, lets them change quantities, remove items, and go to checkout. Cart data lives in localStorage via src/lib/cart.tsx.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { Header, Footer } from "@/components/site-chrome";
import { useCart } from "@/lib/cart";
import { formatBDT } from "@/lib/format";
import { Minus, Plus, ShieldCheck, Truck, RotateCcw, X, ShoppingBag, Tag, ChevronDown } from "lucide-react";
import { ProductImage } from "@/components/product-image";
import { ProductCard } from "@/components/product-card";
import { CheckoutSteps } from "@/components/checkout-steps";
import { CartIssuesNotice } from "@/components/cart-issues";
import { useQuery } from "@tanstack/react-query";
import { settingsQueryOptions, shippingZonesQueryOptions } from "@/lib/settings";
import { formatPolicyReturnText, normalizePolicies, resolveZoneRates } from "@/lib/policies";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { useServerFn } from "@tanstack/react-start";
import { listCartUpsells } from "@/lib/products.functions";
import { resumeAbandonedCart } from "@/lib/abandoned-cart.functions";
import { validatePromoCode, type PromoValidationResult } from "@/lib/promo.functions";
import { readPendingPromo, writePendingPromo } from "@/lib/promo-session";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { trackViewCart } from "@/lib/analytics/track";
import { z } from "zod";

export const Route = createFileRoute("/cart")({
  // `?recover=<token>` comes from the abandoned-cart recovery email.
  validateSearch: z.object({ recover: z.string().max(128).optional() }),
  head: () => ({
    meta: [
      { title: "Cart — ELENORM" },
      {
        name: "description",
        content:
          "Review your ELENORM cart, adjust quantities or sizes, and continue to checkout with Cash on Delivery across Bangladesh.",
      },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: CartPage,
});

function CartPage() {
  const { items, subtotal, updateQty, removeItem, addItem, hydrated } = useCart();
  const { recover } = Route.useSearch();
  const navigate = Route.useNavigate();
  const itemCount = items.reduce((n, it) => n + it.qty, 0);
  const settingsQ = useQuery(settingsQueryOptions);
  const zonesQ = useQuery(shippingZonesQueryOptions);
  const policies = normalizePolicies(settingsQ.data?.policies);
  const zoneRates = resolveZoneRates(zonesQ.data ?? [], settingsQ.data?.delivery);
  // Per-line quantity ceiling from Settings → Store & Invoicing (0 = unlimited).
  const maxPerItem = settingsQ.data?.store?.max_qty_per_item ?? 0;
  const freeShippingProgressEnabled = useFeatureFlag("free_shipping_progress").enabled;
  const promoCodesEnabled = useFeatureFlag("promo_codes").enabled;
  const validatePromo = useServerFn(validatePromoCode);
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoInput, setPromoInput] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoResult, setPromoResult] = useState<PromoValidationResult | null>(null);
  const summaryCtaRef = useRef<HTMLAnchorElement | null>(null);
  const [summaryCtaVisible, setSummaryCtaVisible] = useState(false);

  useEffect(() => {
    const saved = readPendingPromo();
    if (saved) {
      setPromoInput(saved.code);
      setPromoOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!promoCodesEnabled || !promoResult?.ok || !promoResult.code) return;
    if (items.length === 0) {
      setPromoResult(null);
      writePendingPromo(null);
      return;
    }
    let cancelled = false;
    void validatePromo({ data: { code: promoResult.code, subtotal } })
      .then((res) => {
        if (cancelled) return;
        setPromoResult(res);
        if (res.ok)
          writePendingPromo({ code: res.code, discount: res.discount, message: res.message });
        else writePendingPromo(null);
      })
      .catch(() => {
        /* ignore background refresh error */
      });
    return () => {
      cancelled = true;
    };
  }, [promoCodesEnabled, promoResult?.ok, promoResult?.code, subtotal, items.length, validatePromo]);

  useEffect(() => {
    const el = summaryCtaRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entry]) => setSummaryCtaVisible(entry.isIntersecting),
      { threshold: 0.1 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hydrated, items.length]);

  async function handleApplyPromo(e: React.FormEvent) {
    e.preventDefault();
    const code = promoInput.trim();
    if (!code || promoBusy) return;
    setPromoBusy(true);
    try {
      const res = await validatePromo({ data: { code, subtotal } });
      setPromoResult(res);
      if (res.ok) {
        writePendingPromo({ code: res.code, discount: res.discount, message: res.message });
        toast.success(res.message);
      } else {
        writePendingPromo(null);
        toast.error(res.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not validate promo code.");
    } finally {
      setPromoBusy(false);
    }
  }

  function handleClearPromo() {
    setPromoResult(null);
    setPromoInput("");
    writePendingPromo(null);
  }

  const appliedDiscount =
    promoCodesEnabled && promoResult?.ok ? Math.min(promoResult.discount, subtotal) : 0;
  const estimatedTotal = Math.max(0, subtotal - appliedDiscount);
  const freeThreshold = zoneRates.sameFreeThreshold ?? zoneRates.dhakaFreeThreshold ?? 0;
  const showFreeShipping = freeShippingProgressEnabled && freeThreshold > 0 && itemCount > 0;
  const remainingToFree = Math.max(0, freeThreshold - subtotal);
  // Cart upsells (flag: cart_upsell) — real catalogue recommendations ranked
  // against the categories already in the bag; only in-stock products appear.
  const upsellEnabled = useFeatureFlag("cart_upsell").enabled;
  const fetchUpsells = useServerFn(listCartUpsells);
  const cartProductIds = items.map((i) => i.productId);
  const upsellQ = useQuery({
    queryKey: ["cart-upsells", cartProductIds.slice().sort().join(",")],
    queryFn: () => fetchUpsells({ data: { productIds: cartProductIds, limit: 4 } }),
    enabled: upsellEnabled && hydrated && items.length > 0,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const upsells = upsellQ.data ?? [];
  /**
   * Restore a cart from an abandoned-cart recovery email. Lines are re-priced
   * and re-stocked server-side, so a restored bag can never check out at a
   * stale price. Runs once per token, then strips it from the URL.
   */
  const restoredRef = useRef<string | null>(null);
  const resume = useServerFn(resumeAbandonedCart);
  useEffect(() => {
    if (!recover || !hydrated || restoredRef.current === recover) return;
    restoredRef.current = recover;
    void (async () => {
      try {
        const res = await resume({ data: { token: recover } });
        const existing = new Set(items.map((i) => i.variantId));
        const restored = (res.items ?? []).filter((i) => !existing.has(i.variantId));
        restored.forEach((i) => addItem(i));
        if (restored.length > 0) toast.success("Your saved cart has been restored.");
        else if ((res.items ?? []).length === 0)
          toast.error("Those items are no longer available.");
      } catch {
        /* invalid or expired link — the cart simply stays as-is */
      } finally {
        void navigate({ to: "/cart", search: {}, replace: true });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recover, hydrated]);

  // Measurement: view_cart once the bag has hydrated.
  const viewedCartRef = useRef(false);
  useEffect(() => {
    if (!hydrated || viewedCartRef.current || items.length === 0) return;
    viewedCartRef.current = true;
    trackViewCart(items);
  }, [hydrated, items]);

  const freePct =
    freeThreshold > 0 ? Math.min(100, Math.round((subtotal / freeThreshold) * 100)) : 0;

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-32 pt-10 sm:px-6 md:pb-16 md:py-16 animate-fade-in">
        <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Your Bag</p>
        <h1 className="mt-3 text-3xl font-medium">
          Cart
          {hydrated && itemCount > 0 && (
            <span className="ml-3 align-middle text-sm font-normal tabular-nums text-muted-foreground">
              {itemCount} {itemCount === 1 ? "item" : "items"}
            </span>
          )}
        </h1>
        <CheckoutSteps current="bag" />

        {!hydrated ? (
          <div
            className="mt-10 grid min-h-[380px] content-start gap-10 md:grid-cols-3"
            aria-busy="true"
            aria-label="Loading your cart"
          >
            <div className="md:col-span-2 divide-y divide-border border-y border-border">
              {[0, 1].map((i) => (
                <div key={i} className="flex gap-4 py-5">
                  <div className="h-24 w-20 flex-shrink-0 animate-pulse bg-muted" />
                  <div className="flex flex-1 flex-col justify-between">
                    <div className="space-y-2">
                      <div className="h-4 w-2/3 animate-pulse bg-muted" />
                      <div className="h-3 w-24 animate-pulse bg-muted" />
                    </div>
                    <div className="h-9 w-32 animate-pulse bg-muted" />
                  </div>
                </div>
              ))}
            </div>
            <aside className="hidden h-64 animate-pulse border border-border bg-muted md:block" />
          </div>
        ) : items.length === 0 ? (
          <div className="mt-16 flex min-h-[324px] flex-col items-center text-center">
            <div className="grid h-16 w-16 place-items-center border border-border bg-muted">
              <ShoppingBag size={24} className="text-muted-foreground" strokeWidth={1.4} aria-hidden="true" />
            </div>
            <p className="mt-6 text-sm text-muted-foreground">Your cart is empty.</p>
            <p className="mt-1 max-w-xs text-xs text-muted-foreground">
              Add something you love — we'll hold it here while you keep browsing.
            </p>
            <Link to="/shop" className="btn-elenorm mt-8">
              Continue Shopping
            </Link>
          </div>
        ) : (
          <div className="mt-10 grid gap-10 md:grid-cols-3">
            <div className="md:col-span-2">
              <CartIssuesNotice className="mb-6" />
              <div
                data-clarity-unmask="true"
                className="divide-y divide-border border-y border-border"
              >
                {items.map((item, idx) => {
                  const lowStock =
                    typeof item.maxStock === "number" && item.maxStock > 0 && item.maxStock <= 3;
                  return (
                    <div key={idx} className="flex gap-4 py-5 animate-fade-in">
                      <Link
                        to="/product/$slug"
                        params={{ slug: item.slug }}
                        className="w-20 flex-shrink-0"
                        aria-label={`View ${item.name}`}
                      >
                        <ProductImage src={item.image} alt={item.name} ratio="4/5" fit="contain" />
                      </Link>
                      <div className="flex flex-1 flex-col justify-between">
                        <div className="flex justify-between gap-4">
                          <div className="min-w-0">
                            <Link
                              to="/product/$slug"
                              params={{ slug: item.slug }}
                              className="text-sm font-medium hover:underline"
                            >
                              {item.name}
                            </Link>
                            <p className="mt-1 text-xs uppercase tracking-[0.1em] text-muted-foreground">
                              Size {item.size}
                              {item.color ? ` · ${item.color}` : ""}
                            </p>
                            {(item.customDesignUrl || item.customDesignFilePath) && (
                              <p className="mt-1 text-xs uppercase tracking-[0.1em] text-muted-foreground">
                                Custom design attached
                              </p>
                            )}
                            {item.note && (
                              <p
                                data-clarity-mask="true"
                                className="mt-1 line-clamp-2 text-xs italic text-muted-foreground"
                              >
                                “{item.note}”
                              </p>
                            )}
                            {lowStock && (
                              <p className="mt-1.5 text-[11px] uppercase tracking-[0.1em] text-foreground/80">
                                Only {item.maxStock} left
                              </p>
                            )}
                          </div>
                          <p className="shrink-0 text-sm tabular-nums">
                            {formatBDT(item.price * item.qty)}
                          </p>
                        </div>
                        <div className="mt-3 flex items-center justify-between">
                          <div className="flex items-center border border-border">
                            <button
                              onClick={() => updateQty(idx, item.qty - 1)}
                              disabled={item.qty <= 1}
                              className="motion-press motion-focus-ring grid h-11 w-11 place-items-center transition-opacity disabled:opacity-30 md:h-9 md:w-9"
                              aria-label="Decrease quantity"
                            >
                              <Minus size={14} />
                            </button>
                            <span
                              className="min-w-8 px-2 text-center text-sm tabular-nums"
                              aria-live="polite"
                            >
                              {item.qty}
                            </span>
                            <button
                              onClick={() => updateQty(idx, item.qty + 1)}
                              disabled={
                                item.qty >= item.maxStock ||
                                (maxPerItem > 0 && item.qty >= maxPerItem)
                              }
                              className="motion-press motion-focus-ring grid h-11 w-11 place-items-center transition-opacity disabled:opacity-30 md:h-9 md:w-9"
                              aria-label="Increase quantity"
                            >
                              <Plus size={14} />
                            </button>
                          </div>
                          <button
                            onClick={() => removeItem(idx)}
                            className="tap-target motion-press motion-focus-ring text-xs uppercase tracking-[0.15em] text-muted-foreground transition-colors hover:text-foreground"
                          >
                            <X size={14} className="inline" /> Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <aside
              data-clarity-unmask="true"
              className="border border-border p-6 md:sticky md:top-24 md:self-start"
            >
              <p className="text-xs uppercase tracking-[0.15em]">Summary</p>
              <div className="mt-6 space-y-3 text-sm" aria-live="polite">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{formatBDT(subtotal)}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>Delivery</span>
                  <span>Calculated at checkout</span>
                </div>
              </div>
              {showFreeShipping && (
                <div className="mt-5 border-t border-border pt-4">
                  <p className="text-xs text-muted-foreground">
                    {remainingToFree > 0 ? (
                      <>
                        Add{" "}
                        <span className="font-medium text-foreground tabular-nums">
                          {formatBDT(remainingToFree)}
                        </span>{" "}
                        more for free delivery.
                      </>
                    ) : (
                      <span className="font-medium text-foreground">
                        You&apos;ve unlocked free delivery.
                      </span>
                    )}
                  </p>
                  <div
                    className="mt-2 h-1.5 w-full bg-muted"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={freePct}
                    aria-label="Progress toward free delivery"
                  >
                    <div
                      className="h-full bg-foreground transition-[width] duration-300"
                      style={{ width: `${freePct}%` }}
                    />
                  </div>
                </div>
              )}
              {promoCodesEnabled && (
                <div className="mt-5 border-t border-border pt-4">
                  <button
                    type="button"
                    onClick={() => setPromoOpen((v) => !v)}
                    aria-expanded={promoOpen}
                    className="flex min-h-[44px] w-full items-center justify-between py-1 text-xs uppercase tracking-[0.15em] text-muted-foreground transition-colors hover:text-foreground sm:min-h-0"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Tag size={13} aria-hidden="true" />
                      <span>
                        {promoResult?.ok ? `Promo: ${promoResult.code}` : "Have a promo code?"}
                      </span>
                    </span>
                    <ChevronDown
                      size={14}
                      aria-hidden="true"
                      className={`transition-transform duration-150 ${promoOpen ? "rotate-180" : ""}`}
                    />
                  </button>
                  {promoOpen && (
                    <form onSubmit={handleApplyPromo} className="mt-2.5 space-y-2">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={promoInput}
                          onChange={(e) => setPromoInput(e.target.value)}
                          placeholder="Enter promo code"
                          aria-label="Promo code"
                          spellCheck={false}
                          autoComplete="off"
                          className="uiverse-input min-h-[44px] sm:min-h-0 sm:h-9 min-w-0 flex-1 border border-border bg-background px-2.5 text-xs uppercase tracking-wider focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
                        />
                        {promoResult?.ok ? (
                          <button
                            type="button"
                            onClick={handleClearPromo}
                            className="uiverse-btn-outline min-h-[44px] sm:min-h-0 shrink-0 border border-border px-3 text-[11px] uppercase tracking-[0.15em] transition-colors hover:bg-muted"
                          >
                            Remove
                          </button>
                        ) : (
                          <button
                            type="submit"
                            disabled={promoBusy || !promoInput.trim()}
                            className="uiverse-btn-primary inline-flex min-h-[44px] sm:min-h-0 shrink-0 items-center justify-center border border-foreground bg-foreground px-3.5 text-[11px] uppercase tracking-[0.15em] text-background transition-opacity hover:opacity-85 disabled:opacity-40"
                          >
                            {promoBusy ? "Checking…" : "Apply"}
                          </button>
                        )}
                      </div>
                      {promoResult && (
                        <p
                          role="status"
                          aria-live="polite"
                          className={`text-[11px] ${
                            promoResult.ok ? "font-medium text-foreground" : "text-destructive"
                          }`}
                        >
                          {promoResult.message}
                        </p>
                      )}
                    </form>
                  )}
                </div>
              )}
              {appliedDiscount > 0 && (
                <div className="mt-4 flex justify-between text-xs text-foreground">
                  <span>Promo ({promoResult?.code})</span>
                  <span className="font-medium tabular-nums">−{formatBDT(appliedDiscount)}</span>
                </div>
              )}
              <div className="mt-6 flex justify-between border-t border-border pt-4 text-base font-medium">
                <span>Total</span>
                <span className="tabular-nums">{formatBDT(estimatedTotal)}+</span>
              </div>
              <Link ref={summaryCtaRef} to="/checkout" className="btn-elenorm mt-6 w-full">
                Checkout
              </Link>
              <Link
                to="/shop"
                className="mt-3 block text-center text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
              >
                Continue shopping
              </Link>
              <p className="mt-3 text-center text-xs text-muted-foreground">Cash on Delivery</p>
              <ul className="mt-6 space-y-2.5 border-t border-border pt-5 text-xs text-muted-foreground">
                <li className="flex items-center gap-2">
                  <Truck size={13} className="shrink-0" strokeWidth={1.6} />
                  <span>
                    Nationwide delivery — {policies.delivery.dhaka.etaText} in Dhaka,{" "}
                    {policies.delivery.outside.etaText} outside.
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <ShieldCheck size={13} className="shrink-0" strokeWidth={1.6} />
                  <span>Cash on Delivery — inspect before you pay.</span>
                </li>
                <li className="flex items-center gap-2">
                  <RotateCcw size={13} className="shrink-0" strokeWidth={1.6} />
                  <span>
                    {formatPolicyReturnText(
                      policies.returns.summaryShort,
                      policies.returns.windowHours,
                    )}
                    .
                  </span>
                </li>
              </ul>
            </aside>
          </div>
        )}
        {upsellEnabled && hydrated && items.length > 0 && upsells.length > 0 && (
          <section className="mt-16 border-t border-border pt-10">
            <div className="mb-6 flex items-end justify-between gap-4">
              <h2 className="text-sm uppercase tracking-[0.2em]">Complete your order</h2>
              <Link
                to="/shop"
                className="text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
              >
                Shop all
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:gap-6 md:grid-cols-4">
              {upsells.map((u) => (
                <ProductCard key={u.id} product={u} listName="Cart upsells" />
              ))}
            </div>
          </section>
        )}
      </main>

      {hydrated && items.length > 0 && (
        <div
          aria-hidden={summaryCtaVisible}
          className={`fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur-sm transition-[transform,opacity] duration-200 md:hidden ${
            summaryCtaVisible
              ? "translate-y-full opacity-0 pointer-events-none"
              : "translate-y-0 opacity-100"
          }`}
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                Total ({itemCount})
              </p>
              <p className="truncate text-sm font-semibold tabular-nums">
                {formatBDT(estimatedTotal)}+
              </p>
            </div>
            <Link
              to="/checkout"
              tabIndex={summaryCtaVisible ? -1 : 0}
              className="btn-elenorm shrink-0 px-6"
              aria-label="Proceed to checkout"
            >
              Checkout
            </Link>
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
