/**
 * Product Quick Buy popup — full variant selection (size + color + qty) before adding to cart.
 *
 * Bottom-sheet on mobile, centered card on desktop. Sticky image column, scrollable info column,
 * sticky bottom action bar so Add-to-Cart and Buy-Now are always visible.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { X, ChevronLeft, ChevronRight, Minus, Plus, Upload, Truck } from "lucide-react";
import { toast } from "sonner";
import { formatBDT } from "@/lib/format";
import {
  getProductBySlug,
  type ProductDetail,
  type ProductListItem,
} from "@/lib/products.functions";
import { useCart } from "@/lib/cart";
import { useQuery } from "@tanstack/react-query";
import { settingsQueryOptions, DEFAULT_SETTINGS } from "@/lib/settings";
import { useDialogA11y } from "@/lib/focus-trap";
import {
  formatStockStatus,
  getAvailableSizes,
  sortCanonicalSizes,
} from "@/lib/inventory";
import { resolveProductPricing } from "@/lib/pricing";

type ContentType = "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "application/pdf";

function estimatedDelivery(): string {
  const d = new Date();
  d.setDate(d.getDate() + 4);
  const end = new Date();
  end.setDate(end.getDate() + 7);
  const fmt = (x: Date) => x.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${fmt(d)} – ${fmt(end)}`;
}

export function QuickViewModal({
  product,
  open,
  onClose,
  initialSize,
}: {
  product: ProductListItem | null;
  open: boolean;
  onClose: () => void;
  initialSize?: string | null;
}) {
  const fetchProduct = useServerFn(getProductBySlug);
  const { addItem } = useCart();
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [imgIdx, setImgIdx] = useState(0);
  const [size, setSize] = useState<string | null>(initialSize ?? null);
  const [color, setColor] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState("");
  const [designUrl, setDesignUrl] = useState("");
  const [designPath, setDesignPath] = useState<string | null>(null);
  const [designName, setDesignName] = useState<string | null>(null);
  const [uploadingDesign, setUploadingDesign] = useState(false);
  const [busy, setBusy] = useState<"add" | "buy" | null>(null);
  const [dragY, setDragY] = useState(0);
  const touchStartY = useRef<number | null>(null);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (!open || !product) return;
    setDetail(null);
    setImgIdx(0);
    setSize(initialSize ?? null);
    setColor(null);
    setQty(1);
    setNote("");
    setDesignUrl("");
    setDesignPath(null);
    setDesignName(null);
    setLoading(true);
    fetchProduct({ data: { slug: product.slug } })
      .then((p) => {
        setDetail(p);
        // Honor caller pre-selected size when in stock; otherwise fall back to first in-stock combo.
        const preferred =
          initialSize && p ? p.variants.find((v) => v.size === initialSize && v.stock > 0) : null;
        const firstStock = preferred ?? p?.variants.find((v) => v.stock > 0);
        if (firstStock) {
          setSize(firstStock.size);
          if (firstStock.color) setColor(firstStock.color);
        }
      })
      .catch(() => toast.error("Could not load product"))
      .finally(() => setLoading(false));
  }, [open, product, initialSize, fetchProduct]);

  useDialogA11y(open, dialogRef, onClose);

  const colors = useMemo(
    () =>
      detail
        ? Array.from(new Set(detail.variants.map((v) => v.color).filter(Boolean) as string[]))
        : [],
    [detail],
  );
  const hasColor = colors.length > 0;
  const sizes = useMemo(
    () => (detail ? getAvailableSizes(detail, hasColor ? color : undefined) : []),
    [detail, color, hasColor],
  );
  const sizesAll = useMemo(
    () => (detail ? sortCanonicalSizes(detail.variants.map((v) => v.size)) : []),
    [detail],
  );

  // Match variant honoring both size and color when colors exist.
  const variant = useMemo(() => {
    if (!detail || !size) return null;
    if (hasColor) {
      if (!color) return null;
      return detail.variants.find((v) => v.size === size && v.color === color) ?? null;
    }
    return detail.variants.find((v) => v.size === size) ?? null;
  }, [detail, size, color, hasColor]);

  const images = useMemo(() => {
    const list = detail?.images?.filter(Boolean) ?? [];
    if (list.length) return list;
    const single = detail?.image ?? product?.image ?? null;
    return single ? [single] : [];
  }, [detail, product]);

  const requiresDesign = !!detail?.allows_custom_design;
  const hasDesign = !!(designUrl.trim() || designPath);
  // Per-order ceiling from Admin → Settings → Store & Invoicing, capped
  // further by real stock for the selected variant.
  const settingsQ = useQuery(settingsQueryOptions);
  const perItemCap = Number(
    settingsQ.data?.store?.max_qty_per_item ?? DEFAULT_SETTINGS.store.max_qty_per_item,
  );
  const lowStockThreshold = Number(
    settingsQ.data?.store?.low_stock_threshold ?? DEFAULT_SETTINGS.store.low_stock_threshold,
  );
  const stockLeft = variant?.stock ?? 0;
  const maxStock =
    detail?.backorder && stockLeft < 1
      ? perItemCap > 0
        ? perItemCap
        : 10
      : perItemCap > 0
        ? Math.min(stockLeft, perItemCap)
        : stockLeft;
  const canProceed =
    !!variant && (variant.stock > 0 || !!detail?.backorder) && (!requiresDesign || hasDesign);
  const pricing = resolveProductPricing(detail ?? product ?? { price_bdt: 0 });
  const stockDisplay = variant
    ? formatStockStatus(variant.stock, lowStockThreshold, detail?.backorder)
    : null;

  async function handleDesignFile(files: FileList | null) {
    const file = files?.[0];
    if (!file || !detail) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("File too large (max 5MB).");
      return;
    }
    if (!/^(application\/pdf|image\/(png|jpeg|webp))$/.test(file.type)) {
      toast.error("Only PDF, PNG, JPG, or WebP.");
      return;
    }
    setUploadingDesign(true);
    try {
      const { uploadCustomDesign } = await import("@/lib/custom-designs.functions");
      const buf = await file.arrayBuffer();
      let binary = "";
      const bytes = new Uint8Array(buf);
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      const { path } = await uploadCustomDesign({
        data: {
          productSlug: detail.slug,
          filename: file.name,
          contentType: file.type as ContentType,
          dataBase64: btoa(binary),
        },
      });
      setDesignPath(path);
      setDesignName(file.name);
      toast.success("Design uploaded");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploadingDesign(false);
    }
  }

  function buildItem() {
    if (!detail || !variant) return null;
    return {
      productId: detail.id,
      variantId: variant.id,
      slug: detail.slug,
      name: detail.name,
      size: variant.size,
      color: variant.color || undefined,
      price: detail.price_bdt,
      qty: Math.max(1, Math.min(qty, maxStock || variant.stock)),
      image: detail.image ?? undefined,
      maxStock: maxStock || variant.stock,
      customDesignUrl: designUrl.trim() || null,
      customDesignFilePath: designPath,
      note: note.trim() || null,
    };
  }

  function validate(): boolean {
    if (!size) {
      toast.error("Please choose a size");
      return false;
    }
    if (hasColor && !color) {
      toast.error("Please choose a color");
      return false;
    }
    if (!variant || variant.stock <= 0) {
      toast.error("This combination is out of stock");
      return false;
    }
    if (requiresDesign && !hasDesign) {
      toast.error("Please attach your design (link or file)");
      return false;
    }
    return true;
  }

  async function handleAdd() {
    if (!validate()) return;
    const item = buildItem();
    if (!item) return;
    setBusy("add");
    try {
      addItem(item);
      toast.success("Added to cart");
      onClose();
    } finally {
      setBusy(null);
    }
  }

  async function handleBuy() {
    if (!validate()) return;
    const item = buildItem();
    if (!item) return;
    setBusy("buy");
    try {
      addItem(item, { openDrawer: false });
      onClose();
      navigate({ to: "/checkout" });
    } finally {
      setBusy(null);
    }
  }

  if (!open || !product) return null;
  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="uiverse-modal-backdrop fixed inset-0 z-[100] flex items-end justify-center bg-black/60 backdrop-blur-sm animate-modal-backdrop-in sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Quick view: ${product.name}`}
        tabIndex={-1}
        style={{
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: dragY > 0 ? "none" : "transform 200ms ease-out",
        }}
        className="uiverse-modal-card relative flex max-h-[94dvh] w-full flex-col overflow-hidden bg-background shadow-2xl outline-none focus-visible:ring-2 focus-visible:ring-foreground animate-modal-sheet-in sm:max-h-[90vh] sm:max-w-4xl sm:flex-row sm:animate-modal-card-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle — drag down to close */}
        <div
          className="flex shrink-0 cursor-grab justify-center py-2.5 touch-none sm:hidden"
          onTouchStart={(e) => {
            touchStartY.current = e.touches[0]?.clientY ?? null;
          }}
          onTouchMove={(e) => {
            if (touchStartY.current == null) return;
            const dy = (e.touches[0]?.clientY ?? 0) - touchStartY.current;
            if (dy > 0) setDragY(Math.min(dy, 400));
          }}
          onTouchEnd={() => {
            if (dragY > 120) onClose();
            setDragY(0);
            touchStartY.current = null;
          }}
        >
          <span
            aria-hidden="true"
            className="uiverse-grab-pill h-1.5 w-12 rounded-none bg-border"
          />
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="uiverse-icon-btn absolute right-2.5 top-2.5 z-20 grid h-11 w-11 min-h-[44px] min-w-[44px] place-items-center bg-background/95 shadow-sm hover:bg-muted touch-manipulation"
        >
          <X size={18} />
        </button>

        {/* Image column — bounded on mobile so options are visible; sticky on desktop */}
        <div className="relative shrink-0 bg-muted animate-modal-content-in sm:sticky sm:top-0 sm:h-auto sm:w-[45%] sm:shrink sm:self-start">
          {images.length > 0 ? (
            <div
              className="relative h-[30dvh] max-h-[280px] w-full sm:h-auto sm:max-h-none sm:aspect-[4/5]"
              onTouchStart={(e) => {
                touchStartX.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                if (touchStartX.current == null || images.length <= 1) return;
                const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
                if (dx > 50) setImgIdx((i) => (i - 1 + images.length) % images.length);
                else if (dx < -50) setImgIdx((i) => (i + 1) % images.length);
                touchStartX.current = null;
              }}
            >
              <img
                src={images[imgIdx] ?? ""}
                alt={product.name}
                className="absolute inset-0 h-full w-full object-contain"
                draggable={false}
              />
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setImgIdx((i) => (i - 1 + images.length) % images.length)}
                    aria-label="Previous image"
                    className="uiverse-icon-btn absolute left-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center bg-background/90 shadow-sm hover:bg-background sm:grid"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setImgIdx((i) => (i + 1) % images.length)}
                    aria-label="Next image"
                    className="uiverse-icon-btn absolute right-2 top-1/2 hidden h-9 w-9 -translate-y-1/2 place-items-center bg-background/90 shadow-sm hover:bg-background sm:grid"
                  >
                    <ChevronRight size={18} />
                  </button>
                  <div className="absolute bottom-0 left-1/2 flex -translate-x-1/2 gap-1.5 sm:bottom-2">
                    {images.map((_, i) => (
                      <button
                        key={i}
                        type="button"
                        aria-label={`Image ${i + 1}`}
                        onClick={() => setImgIdx(i)}
                        className="inline-flex h-11 min-w-[36px] items-center justify-center bg-transparent px-1 sm:h-6 sm:min-w-0"
                      >
                        <span
                          aria-hidden="true"
                          className={`uiverse-carousel-dot block h-1.5 transition-[transform,opacity,background-color] ${
                            i === imgIdx ? "w-5 bg-foreground" : "w-1.5 bg-foreground/30"
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                  <div className="pointer-events-none absolute right-2 top-2 bg-background/90 px-2 py-0.5 text-[10px] tabular-nums text-foreground sm:hidden">
                    {imgIdx + 1}/{images.length}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="h-[30dvh] max-h-[280px] w-full sm:aspect-[4/5] sm:h-auto sm:max-h-none" />
          )}
        </div>

        {/* Info column — scrollable, with sticky action bar at bottom */}
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
            <div
              data-clarity-unmask="true"
              className="animate-modal-content-in"
              style={{ "--modal-content-delay": "60ms" } as React.CSSProperties}
            >
              {product.category && (
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  {product.category}
                </p>
              )}
              <h2 className="mt-1 text-xl font-medium leading-tight">{product.name}</h2>
              <div className="mt-2 flex items-baseline gap-3">
                <span className="text-lg tabular-nums">{formatBDT(pricing.priceBdt)}</span>
                {pricing.isOnSale && pricing.compareAtPriceBdt && (
                  <span className="text-sm tabular-nums text-muted-foreground line-through">
                    {formatBDT(pricing.compareAtPriceBdt)}
                  </span>
                )}
                {pricing.isOnSale && pricing.discountPercent != null && (
                  <span className="uiverse-badge uiverse-badge-sale bg-foreground px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-background">
                    −{pricing.discountPercent}%
                  </span>
                )}
              </div>
            </div>

            {loading ? (
              <p className="mt-6 text-sm text-muted-foreground">Loading…</p>
            ) : detail ? (
              <div
                className="mt-6 space-y-6 animate-modal-content-in"
                style={{ "--modal-content-delay": "100ms" } as React.CSSProperties}
              >
                {/* Color */}
                {hasColor && (
                  <div data-clarity-unmask="true">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-medium uppercase tracking-[0.2em]">
                        Color {color && <span className="text-muted-foreground">· {color}</span>}
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {colors.map((c) => {
                        const anyStock = detail.variants.some((v) => v.color === c && v.stock > 0);
                        const active = color === c;
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setColor(c)}
                            disabled={!anyStock}
                            aria-pressed={active}
                            className={`uiverse-chip min-h-11 border px-3 py-2 text-xs uppercase tracking-[0.15em] transition-colors ${
                              !anyStock
                                ? "cursor-not-allowed border-border text-muted-foreground line-through opacity-50"
                                : active
                                  ? "border-foreground bg-foreground text-background"
                                  : "border-border hover:bg-muted"
                            }`}
                          >
                            {c}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Size */}
                <div data-clarity-unmask="true">
                  <p className="text-[11px] font-medium uppercase tracking-[0.2em]">
                    Size {size && <span className="text-muted-foreground">· {size}</span>}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {sizes.length === 0 && sizesAll.length > 0 ? (
                      <p className="text-xs text-muted-foreground">Sold out</p>
                    ) : (
                      sizes.map((sz) => {
                        const active = size === sz;
                        return (
                          <button
                            key={sz}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setSize(sz)}
                            className={`uiverse-chip min-h-11 min-w-11 border px-3 py-2 text-xs uppercase tracking-[0.15em] transition-colors ${
                              active
                                ? "border-foreground bg-foreground text-background"
                                : "border-border hover:bg-muted"
                            }`}
                          >
                            {sz}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Quantity */}
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.2em]">Quantity</p>
                  <div data-clarity-unmask="true" className="mt-3 inline-flex items-center border border-border">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      disabled={qty <= 1}
                      aria-label="Decrease quantity"
                      className="grid h-11 w-11 place-items-center hover:bg-muted disabled:opacity-40"
                    >
                      <Minus size={14} />
                    </button>
                    <span
                      aria-live="polite"
                      className="min-w-10 border-x border-border px-2 text-center text-sm tabular-nums"
                    >
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setQty((q) => (maxStock > 0 ? Math.min(maxStock, q + 1) : q + 1))
                      }
                      disabled={maxStock > 0 && qty >= maxStock}
                      aria-label="Increase quantity"
                      className="grid h-11 w-11 place-items-center hover:bg-muted disabled:opacity-40"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                  {stockDisplay && stockDisplay.state !== "in_stock" && (
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {stockDisplay.label}
                    </p>
                  )}
                </div>

                {/* Estimated delivery */}
                <div className="flex items-center gap-2 border-y border-border py-3 text-xs text-muted-foreground">
                  <Truck size={14} aria-hidden="true" />
                  <span>
                    Estimated delivery{" "}
                    <span className="text-foreground">{estimatedDelivery()}</span>
                  </span>
                </div>

                {/* Custom design (if applicable) */}
                {requiresDesign && (
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-[0.2em]">
                      Your design <span className="text-muted-foreground">(required)</span>
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      Attach a link or upload (PDF, PNG, JPG, WebP · max 5MB).
                    </p>
                    <input
                      type="url"
                      value={designUrl}
                      onChange={(e) => setDesignUrl(e.target.value)}
                      placeholder="https://…"
                      className="uiverse-input mt-2 h-11 w-full border border-border bg-background px-3 text-base outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground sm:h-10 sm:text-xs"
                    />
                    <label className="uiverse-chip mt-2 flex min-h-[44px] cursor-pointer items-center justify-between gap-2 border border-border px-3 text-xs hover:bg-muted sm:h-10 sm:min-h-0">
                      <span className="flex items-center gap-2 truncate text-muted-foreground">
                        <Upload size={12} />
                        <span className="truncate">{designName ?? "Choose file…"}</span>
                      </span>
                      <span className="shrink-0 text-[10px] uppercase tracking-[0.15em]">
                        {uploadingDesign ? "Uploading…" : designPath ? "Replace" : "Upload"}
                      </span>
                      <input
                        type="file"
                        className="sr-only"
                        accept="application/pdf,image/png,image/jpeg,image/webp"
                        onChange={(e) => handleDesignFile(e.target.files)}
                      />
                    </label>
                  </div>
                )}

                {/* Special request */}
                <div>
                  <label
                    htmlFor="qv-note"
                    className="text-[11px] font-medium uppercase tracking-[0.2em]"
                  >
                    Special request <span className="text-muted-foreground">(optional)</span>
                  </label>
                  <textarea
                    id="qv-note"
                    value={note}
                    onChange={(e) => setNote(e.target.value.slice(0, 500))}
                    rows={2}
                    maxLength={500}
                    placeholder="Notes for this item (size tweaks, gift wrap, printing…)"
                    className="uiverse-input mt-2 w-full resize-none border border-border bg-background px-3 py-2 text-base outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground sm:text-xs"
                  />
                  <p className="mt-1 text-right text-[10px] text-muted-foreground">
                    {note.length}/500
                  </p>
                </div>

                {/* View full details link mirrored in sticky footer for immediate access */}
              </div>
            ) : (
              <p className="mt-6 text-sm text-muted-foreground">Not available.</p>
            )}
          </div>

          {/* Sticky action bar */}
          <div
            data-clarity-unmask="true"
            className="uiverse-modal-footer border-t border-border bg-background px-4 pt-3 shadow-[0_-2px_12px_rgba(0,0,0,0.04)] animate-modal-content-in sm:p-4"
            style={
              {
                paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 0.75rem)",
                "--modal-content-delay": "140ms",
              } as React.CSSProperties
            }
          >
            {/* Mobile-only summary row */}
            <div className="mb-2 flex items-center justify-between gap-3 sm:hidden">
              <div className="min-w-0">
                <p className="truncate text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  {qty} × {size ?? "—"}
                  {color ? ` · ${color}` : ""}
                </p>
                <p className="text-sm font-medium tabular-nums">
                  {formatBDT((detail?.price_bdt ?? product.price_bdt) * qty)}
                </p>
              </div>
              {variant && variant.stock > 0 && variant.stock <= 5 && (
                <span className="uiverse-badge shrink-0 bg-foreground/90 px-1.5 py-0.5 text-[10px] tracking-wide text-background">
                  {variant.stock} left
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-row">
              <button
                type="button"
                disabled={!canProceed || busy !== null}
                onClick={handleAdd}
                className="btn-elenorm-outline min-h-11 flex-1 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy === "add" ? "Adding…" : "Add to Cart"}
              </button>
              <button
                type="button"
                disabled={!canProceed || busy !== null}
                onClick={handleBuy}
                className="btn-elenorm min-h-11 flex-1 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy === "buy" ? "…" : "Buy Now"}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate({ to: "/product/$slug", params: { slug: product.slug } });
              }}
              className="mt-2 inline-flex min-h-[36px] w-full items-center justify-center text-[11px] uppercase tracking-[0.15em] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              View full details →
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
