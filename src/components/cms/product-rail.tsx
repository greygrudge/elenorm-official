/**
 * ProductRail — horizontal, snap-scrolling rail of ProductCards driven by
 * `getRailProducts`. Supports peek offsets (fractional cards-per-view),
 * arrows, progress indicator, autoscroll, and merchandising filters.
 *
 * Client component. Data is fetched via TanStack Query so it hydrates
 * predictably during SSR when the loader pre-warmed the cache, but also
 * works standalone in fully client-rendered pages.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ProductCard } from "@/components/product-card";
import { getRailProducts, type RailInput } from "@/lib/cms/rails.functions";
import type { ProductListItem } from "@/lib/products.functions";
import { useRecentlyViewed } from "@/lib/recently-viewed";

type Cfg = Record<string, unknown>;
const s = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const n = (v: unknown, d: number) => (typeof v === "number" && isFinite(v) ? v : d);
const b = (v: unknown, d = false) => (typeof v === "boolean" ? v : d);
const arr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];

const GAP: Record<string, string> = {
  sm: "gap-2 sm:gap-3",
  md: "gap-3 sm:gap-5",
  lg: "gap-4 sm:gap-8",
};

export function ProductRailBlock({
  cfg,
  initialProducts,
}: {
  cfg: Cfg;
  initialProducts?: ProductListItem[];
}) {
  const source = s(cfg.source_kind, "newest") as RailInput["source_kind"];
  const { ids: recent } = useRecentlyViewed();

  // For personalized sources, pull IDs from local state.
  const productIds = useMemo(() => {
    if (source === "recently_viewed") return recent;
    if (source === "manual" || source === "recommended") return arr(cfg.product_ids);
    return arr(cfg.product_ids);
  }, [source, cfg.product_ids, recent]);

  const input: RailInput = useMemo(
    () => ({
      source_kind: source,
      product_ids: productIds,
      category: s(cfg.category, ""),
      tag: s(cfg.tag, ""),
      limit: Math.max(1, Math.min(60, n(cfg.limit, 20))),
      pin_ids: arr(cfg.pin_ids),
      exclude_ids: arr(cfg.exclude_ids),
      exclude_out_of_stock: b(cfg.exclude_out_of_stock, false),
      only_on_sale: b(cfg.only_on_sale, false),
    }),
    [source, productIds, cfg],
  );

  // If the parent already resolved products server-side, render them
  // synchronously and skip the client fetch — critical for LCP/CLS on the
  // homepage rails (they used to pop in after hydration).
  const hasInitial = (initialProducts?.length ?? 0) > 0;

  const fetcher = useServerFn(getRailProducts);
  const q = useQuery({
    queryKey: ["cms-rail", input],
    queryFn: () => fetcher({ data: input }),
    staleTime: hasInitial ? 5 * 60_000 : 60_000,
    enabled: !hasInitial && (source !== "recently_viewed" || productIds.length > 0),
    initialData: hasInitial
      ? {
          products: initialProducts as ProductListItem[],
          total: (initialProducts as ProductListItem[]).length,
        }
      : undefined,
  });

  const products = q.data?.products ?? initialProducts ?? [];

  const cardsDesktop = Math.max(1, n(cfg.cards_desktop, 4));
  const cardsTablet = Math.max(1, n(cfg.cards_tablet, 3));
  const cardsMobile = Math.max(1, n(cfg.cards_mobile, 2.15));
  const gap = GAP[s(cfg.gap, "md")] ?? GAP.md;
  const showArrows = b(cfg.show_arrows, true);
  const showProgress = b(cfg.show_progress, true);
  const snap = b(cfg.snap, true);
  const autoscroll = b(cfg.autoscroll, false);
  const autoscrollInterval = Math.max(1500, n(cfg.autoscroll_interval_ms, 6000));

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);

  // Track scroll → progress + arrow state
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      const p = max > 0 ? el.scrollLeft / max : 0;
      setProgress(Math.min(1, Math.max(0, p)));
      setCanPrev(el.scrollLeft > 4);
      setCanNext(el.scrollLeft < max - 4);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [products.length]);

  // Autoscroll
  useEffect(() => {
    if (!autoscroll || products.length === 0) return;
    const el = scrollerRef.current;
    if (!el) return;
    const prefersReduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced) return;
    let paused = false;
    const pause = () => (paused = true);
    const resume = () => (paused = false);
    el.addEventListener("mouseenter", pause);
    el.addEventListener("mouseleave", resume);
    el.addEventListener("touchstart", pause, { passive: true });
    el.addEventListener("touchend", resume, { passive: true });
    const id = window.setInterval(() => {
      if (paused) return;
      const max = el.scrollWidth - el.clientWidth;
      const step = el.clientWidth * 0.85;
      const next = el.scrollLeft + step >= max - 4 ? 0 : el.scrollLeft + step;
      el.scrollTo({ left: next, behavior: "smooth" });
    }, autoscrollInterval);
    return () => {
      window.clearInterval(id);
      el.removeEventListener("mouseenter", pause);
      el.removeEventListener("mouseleave", resume);
      el.removeEventListener("touchstart", pause);
      el.removeEventListener("touchend", resume);
    };
  }, [autoscroll, autoscrollInterval, products.length]);

  function scrollBy(dir: 1 | -1) {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: "smooth" });
  }

  // Compute per-item width via CSS var — supports fractional peek on mobile.
  const styleVars = {
    // Consumed by children: width = calc((100% - (n-1)*gap) / n)
    ["--rail-cards-desktop" as any]: String(cardsDesktop),
    ["--rail-cards-tablet" as any]: String(cardsTablet),
    ["--rail-cards-mobile" as any]: String(cardsMobile),
  } as React.CSSProperties;

  return (
    <div className="mx-auto w-full max-w-7xl">
      {cfg.eyebrow || cfg.title || cfg.cta_label ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-x-4 gap-y-2 px-4 sm:px-6">
          <div className="min-w-0">
            {cfg.eyebrow ? (
              <div className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
                {s(cfg.eyebrow)}
              </div>
            ) : null}
            <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4">
              {cfg.title ? (
                <h2 className="truncate text-2xl font-medium tracking-tight md:text-3xl">
                  {s(cfg.title)}
                </h2>
              ) : (
                <span />
              )}
              {cfg.cta_label && cfg.cta_href ? (
                <a
                  href={s(cfg.cta_href)}
                  className="shrink-0 text-[11px] uppercase tracking-[0.2em] underline-offset-4 hover:underline sm:text-xs sm:tracking-[0.25em]"
                >
                  {s(cfg.cta_label)} <span aria-hidden>→</span>
                </a>
              ) : null}
            </div>
            {cfg.subtitle ? (
              <p className="mt-2 text-sm text-muted-foreground">{s(cfg.subtitle)}</p>
            ) : null}
          </div>

          {showArrows ? (
            <div className="hidden shrink-0 items-center gap-2 sm:flex">
              <button
                type="button"
                aria-label="Scroll previous"
                onClick={() => scrollBy(-1)}
                disabled={!canPrev}
                className="grid h-10 w-10 place-items-center border border-border bg-background transition disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Scroll next"
                onClick={() => scrollBy(1)}
                disabled={!canNext}
                className="grid h-10 w-10 place-items-center border border-border bg-background transition disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div
        ref={scrollerRef}
        className={`rail-scroller mt-4 flex overflow-x-auto scroll-smooth pb-4 pl-4 pr-4 sm:mt-6 sm:pl-6 sm:pr-6 ${gap} ${
          snap ? "snap-x snap-mandatory" : ""
        }`}
        style={{ ...styleVars, scrollbarWidth: "none" }}
      >
        {q.isLoading
          ? Array.from({ length: Math.ceil(cardsMobile) + 1 }).map((_, i) => (
              <div key={i} className="rail-item shrink-0 snap-start">
                <div className="skeleton-shimmer aspect-[4/5] w-full bg-muted" />
                <div className="skeleton-shimmer mt-3 h-3 w-3/4 bg-muted" />
                <div className="skeleton-shimmer mt-2 h-3 w-1/3 bg-muted" />
                <div className="skeleton-shimmer mt-3 h-9 w-full bg-muted" />
              </div>
            ))
          : products.map((p, i) => (
              <div
                key={p.id}
                className={`rail-item shrink-0 ${
                  snap ? (i === products.length - 1 ? "snap-end" : "snap-start") : ""
                }`}
              >
                <ProductCard product={p} priority={i < 2} />
              </div>
            ))}
      </div>

      {showProgress && products.length > 0 && (
        <div className="mx-auto mt-1 h-[2px] w-24 bg-muted sm:w-32">
          <div
            className="h-full bg-foreground transition-[width] duration-150"
            style={{ width: `${Math.round(progress * 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}
