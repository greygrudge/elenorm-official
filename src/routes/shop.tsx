/**
 * The main shop page (/shop). Lists every active product with filters (size, price, color) and sorting. Uses TanStack Query to fetch and cache products.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { RouteErrorFallback, RouteNotFoundFallback } from "@/components/route-fallbacks";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery, useQuery, queryOptions } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { Header, Footer } from "@/components/site-chrome";
import { ProductCard } from "@/components/product-card";
import { trackViewItemList } from "@/lib/analytics/track";
import { ShopPageSkeleton } from "@/components/motion";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SlidersHorizontal, X, Grid2X2, LayoutGrid } from "lucide-react";

import { listProducts } from "@/lib/products.functions";
import { SIZE_ORDER, getAvailableSizes, isProductSoldOut } from "@/lib/inventory";
import { breadcrumbJsonLd } from "@/lib/seo/jsonld";
import { seoFlagsOpts } from "@/lib/seo-flags";
import { settingsQueryOptions, DEFAULT_SETTINGS } from "@/lib/settings";
import { buildSeo, safeJsonLdScript } from "@/lib/seo/build-seo";

const productsOpts = queryOptions({
  queryKey: ["all-products"],
  staleTime: 60_000,
  // Resilience: a database outage must render the empty-catalog state (HTTP 200)
  // instead of failing SSR and surfacing a hosting error page.
  queryFn: async () => {
    try {
      return await listProducts();
    } catch (e) {
      console.warn("[shop] products unavailable:", (e as Error)?.message);
      return [] as Awaited<ReturnType<typeof listProducts>>;
    }
  },
});

const SORT_VALUES = ["featured", "price-asc", "price-desc", "newest"] as const;
type SortKey = (typeof SORT_VALUES)[number];

const searchSchema = z.object({
  category: z.string().trim().min(1).max(80).optional().catch(undefined),
  size: z.enum(["S", "M", "L", "XL", "XXL"]).optional().catch(undefined),
  min: z.coerce.number().int().min(0).max(1000000).optional().catch(undefined),
  max: z.coerce.number().int().min(0).max(1000000).optional().catch(undefined),
  sort: z.enum(SORT_VALUES).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(500).optional().catch(undefined),
});

type ShopSearch = z.infer<typeof searchSchema>;

export const Route = createFileRoute("/shop")({
  validateSearch: (s) => searchSchema.parse(s),
  loaderDeps: ({ search }) => ({
    hasFilter: Boolean(
      search.category ||
        search.size ||
        search.min !== undefined ||
        search.max !== undefined ||
        search.sort ||
        (search.page && search.page > 1),
    ),
  }),
  loader: async ({ context, deps }): Promise<{
    jsonLd: boolean;
    isFiltered: boolean;
    brandName: string;
    ogImage: string | null;
  }> => {
    const [, seo, settings] = await Promise.all([
      context.queryClient.ensureQueryData(productsOpts),
      context.queryClient
        .ensureQueryData(seoFlagsOpts)
        .catch(() => ({ structuredData: true }) as { structuredData: boolean }),
      context.queryClient.ensureQueryData(settingsQueryOptions),
    ]);
    return {
      jsonLd: seo.structuredData !== false,
      isFiltered: deps.hasFilter,
      brandName: settings?.brand?.name || "ELENORM",
      ogImage: settings?.seo?.og_image_url || null,
    };
  },
  head: ({ loaderData }) => {
    const ld = loaderData as
      | { jsonLd?: boolean; isFiltered?: boolean; brandName?: string; ogImage?: string | null }
      | undefined;
    const brandName = ld?.brandName || "ELENORM";
    const seo = buildSeo({
      title: "Shop — Men's Apparel",
      description: `Browse the full ${brandName} catalog of premium minimalist men's t-shirts and apparel. Cash on Delivery across Bangladesh.`,
      path: "/shop",
      canonicalPath: "/shop",
      brandName,
      image: ld?.ogImage || null,
      imageAlt: `Shop — ${brandName}`,
      robots: ld?.isFiltered ? "noindex,follow" : undefined,
    });
    return {
      meta: seo.meta,
      links: seo.links,
      scripts:
        ld?.jsonLd === false
          ? []
          : [
              safeJsonLdScript({
                "@context": "https://schema.org",
                "@type": "CollectionPage",
                name: `Shop — ${brandName}`,
                description: `Full catalog of ${brandName} premium minimalist men's apparel.`,
                url: "https://www.elenormbd.shop/shop",
                isPartOf: {
                  "@type": "WebSite",
                  name: brandName,
                  url: "https://www.elenormbd.shop/",
                },
              }),
              breadcrumbJsonLd([
                { name: "Home", path: "/" },
                { name: "Shop", path: "/shop" },
              ]),
            ],
    };
  },
  component: ShopPage,
  pendingComponent: ShopPageSkeleton,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => <RouteNotFoundFallback />,
});

const ALL_SIZES = ["S", "M", "L", "XL", "XXL"] as const;

function ShopPage() {
  const { data: products } = useSuspenseQuery(productsOpts);
  const { data: siteSettings } = useQuery(settingsQueryOptions);
  // Storefront grid behaviour is admin-configurable (Settings → Catalog & Grid & Appearance).
  const catalog = siteSettings?.catalog ?? DEFAULT_SETTINGS.catalog;
  const storefrontCfg = {
    ...DEFAULT_SETTINGS.layout.storefront,
    ...(siteSettings?.layout?.storefront ?? {}),
  };
  const PAGE_SIZE = Math.min(96, Math.max(4, catalog.products_per_page || 24));
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/shop" });

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) if (p.category) set.add(p.category);
    return Array.from(set).sort();
  }, [products]);

  // Facet count computations using shared getAvailableSizes / isProductSoldOut
  const baseAvailableProducts = useMemo(() => {
    return catalog.hide_out_of_stock
      ? products.filter((p) => !isProductSoldOut(p))
      : products;
  }, [products, catalog.hide_out_of_stock]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of baseAvailableProducts) {
      if (p.category) {
        counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
      }
    }
    return counts;
  }, [baseAvailableProducts]);

  const sizeCounts = useMemo(() => {
    // If a category is selected, show size stock counts scoped to that category
    const scoped = search.category
      ? baseAvailableProducts.filter((p) => p.category === search.category)
      : baseAvailableProducts;
    const counts = new Map<string, number>();
    for (const p of scoped) {
      for (const sz of getAvailableSizes(p)) {
        counts.set(sz, (counts.get(sz) ?? 0) + 1);
      }
    }
    return counts;
  }, [baseAvailableProducts, search.category]);

  // SSR-safe: always initialize to "comfortable" to guarantee 0 hydration mismatch,
  // then sync saved density preference immediately on client mount.
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("elenorm_shop_density");
      if (saved === "compact" || saved === "comfortable") {
        setDensity(saved);
      }
    } catch {
      /* ignore unavailable storage */
    }
  }, []);

  const handleDensityChange = (newDensity: "comfortable" | "compact") => {
    setDensity(newDensity);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("elenorm_shop_density", newDensity);
      } catch {
        /* ignore unavailable storage */
      }
    }
  };

  const priceBounds = useMemo(() => {
    if (products.length === 0) return { min: 0, max: 0 };
    let min = Infinity,
      max = 0;
    for (const p of products) {
      if (p.price_bdt < min) min = p.price_bdt;
      if (p.price_bdt > max) max = p.price_bdt;
    }
    return { min: Math.floor(min), max: Math.ceil(max) };
  }, [products]);

  const filtered = useMemo(() => {
    let list = products.slice();
    if (catalog.hide_out_of_stock) list = list.filter((p) => !isProductSoldOut(p));
    if (search.category) list = list.filter((p) => p.category === search.category);
    if (search.size) list = list.filter((p) => getAvailableSizes(p).includes(search.size!));
    if (typeof search.min === "number") list = list.filter((p) => p.price_bdt >= search.min!);
    if (typeof search.max === "number") list = list.filter((p) => p.price_bdt <= search.max!);
    const sort: SortKey = search.sort ?? (catalog.default_sort as SortKey) ?? "featured";
    switch (sort) {
      case "price-asc":
        list.sort((a, b) => a.price_bdt - b.price_bdt);
        break;
      case "price-desc":
        list.sort((a, b) => b.price_bdt - a.price_bdt);
        break;
      case "newest":
        list.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
        break;
      case "featured":
      default:
        list.sort((a, b) => Number(b.featured) - Number(a.featured));
    }
    return list;
  }, [products, search, catalog.hide_out_of_stock, catalog.default_sort]);

  // Measurement: one view_item_list per rendered page of results. Keyed by
  // filters + page so a re-render (or Strict Mode double-effect) can't duplicate.
  const listKey = JSON.stringify({ ...search, n: filtered.length });
  const listSentRef = useRef<string | null>(null);
  useEffect(() => {
    if (filtered.length === 0 || listSentRef.current === listKey) return;
    listSentRef.current = listKey;
    const page = search.page ?? 1;
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const clamped = Math.min(page, pageCount);
    const visible = filtered.slice((clamped - 1) * PAGE_SIZE, clamped * PAGE_SIZE);
    trackViewItemList(
      "Shop",
      visible.map((p) => ({ productId: p.id, name: p.name, price: p.price_bdt, qty: 1 })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);

  function update(patch: Partial<ShopSearch>) {
    navigate({
      search: (prev: ShopSearch) => {
        const next = { ...prev, ...patch };
        (Object.keys(next) as (keyof ShopSearch)[]).forEach((k) => {
          const v = next[k];
          if (v === undefined || v === "" || (typeof v === "number" && Number.isNaN(v))) {
            delete next[k];
          }
        });
        return next;
      },
      replace: true,
    });
  }

  // Mobile filters live in a bottom sheet so the product grid is the first
  // thing a phone user sees instead of a full screen of filter controls.
  const [filtersOpen, setFiltersOpen] = useState(false);

  const activeCount =
    (search.category ? 1 : 0) +
    (search.size ? 1 : 0) +
    (typeof search.min === "number" ? 1 : 0) +
    (typeof search.max === "number" ? 1 : 0);

  const filterControls = (
    <div data-clarity-unmask="true" className="space-y-8">
      {categories.length > 0 && (
        <div>
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Category</p>
          <div className="mt-3 flex flex-col gap-1.5">
            <FilterChip
              active={!search.category}
              onClick={() => update({ category: undefined, page: undefined })}
            >
              <span className="flex items-center justify-between w-full">
                <span>All Categories</span>
                <span className="text-[10px] opacity-70">({baseAvailableProducts.length})</span>
              </span>
            </FilterChip>
            {categories.map((c) => {
              const count = categoryCounts.get(c) ?? 0;
              return (
                <FilterChip
                  key={c}
                  active={search.category === c}
                  onClick={() => update({ category: c, page: undefined })}
                >
                  <span className="flex items-center justify-between w-full">
                    <span>{c}</span>
                    <span className="text-[10px] opacity-70">({count})</span>
                  </span>
                </FilterChip>
              );
            })}
          </div>
        </div>
      )}

      <div>
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
          Size in stock
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <FilterChip
            active={!search.size}
            onClick={() => update({ size: undefined, page: undefined })}
          >
            Any <span className="opacity-70">({baseAvailableProducts.length})</span>
          </FilterChip>
          {SIZE_ORDER.map((s) => {
            const count = sizeCounts.get(s) ?? 0;
            return (
              <FilterChip
                key={s}
                active={search.size === s}
                onClick={() => update({ size: s, page: undefined })}
              >
                {s} <span className="text-[10px] opacity-70">({count})</span>
              </FilterChip>
            );
          })}
        </div>
      </div>

      <div>
        <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">Price (৳)</p>
        <div className="mt-3 flex items-center gap-2">
          <input
            type="number"
            min={0}
            aria-label="Minimum price in taka"
            placeholder={priceBounds.min ? String(priceBounds.min) : "Min"}
            value={search.min ?? ""}
            onChange={(e) =>
              update({
                min: e.target.value === "" ? undefined : Number(e.target.value),
                page: undefined,
              })
            }
            className="uiverse-input tap-target-h w-full border border-border bg-card px-2 py-1.5 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
          />
          <span className="text-xs text-muted-foreground">—</span>
          <input
            type="number"
            min={0}
            aria-label="Maximum price in taka"
            placeholder={priceBounds.max ? String(priceBounds.max) : "Max"}
            value={search.max ?? ""}
            onChange={(e) =>
              update({
                max: e.target.value === "" ? undefined : Number(e.target.value),
                page: undefined,
              })
            }
            className="uiverse-input tap-target-h w-full border border-border bg-card px-2 py-1.5 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
          />
        </div>
      </div>

      {activeCount > 0 && (
        <button
          type="button"
          onClick={() => navigate({ search: {}, replace: true })}
          className="uiverse-btn-outline tap-target w-full border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] transition-colors hover:bg-muted"
        >
          Clear filters ({activeCount})
        </button>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-[var(--ap-container-max)] flex-1 px-4 ap-section-y sm:px-6 animate-fade-in">
        <div
          data-clarity-unmask="true"
          className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6"
        >
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Catalog</p>
            <h1 className="mt-3 text-3xl font-medium md:text-4xl">
              {search.category ?? "Men's Apparel"}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground" aria-live="polite">
              {filtered.length} {filtered.length === 1 ? "product" : "products"}
              {activeCount > 0 ? " matching active filters" : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {/* Grid Density Switcher */}
            <div
              className="hidden sm:flex items-center rounded-[var(--ap-input-radius)] border border-border bg-card p-0.5"
              role="group"
              aria-label="Grid layout density"
            >
              <button
                type="button"
                onClick={() => handleDensityChange("comfortable")}
                title="Comfortable layout (3 columns)"
                aria-label="Comfortable layout"
                aria-pressed={density === "comfortable"}
                className={`!rounded-[var(--ap-radius-sm)] p-1.5 transition-colors ${
                  density === "comfortable"
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Grid2X2 size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleDensityChange("compact")}
                title="Compact layout (4 columns)"
                aria-label="Compact layout"
                aria-pressed={density === "compact"}
                className={`!rounded-[var(--ap-radius-sm)] p-1.5 transition-colors ${
                  density === "compact"
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <LayoutGrid size={16} aria-hidden="true" />
              </button>
            </div>

            <label data-clarity-unmask="true" className="flex items-center gap-2">
              <span className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                Sort
              </span>
              <select
                value={search.sort ?? catalog.default_sort}
                onChange={(e) => update({ sort: e.target.value as SortKey })}
                className="tap-target-h rounded-[var(--ap-input-radius)] border border-border bg-card px-3 py-1.5 text-sm focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
              >
                <option value="featured">Featured</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="newest">Newest</option>
              </select>
            </label>
          </div>
        </div>

        {/* Mobile Quick Size Filter Bar (desktop uses the sticky sidebar Size in stock) */}
        <div
          data-clarity-unmask="true"
          className="mt-4 flex flex-wrap items-center gap-2 border-b border-border/70 pb-4 md:hidden"
        >
          <span className="mr-1 text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            Size:
          </span>
          <button
            type="button"
            aria-pressed={!search.size}
            onClick={() => update({ size: undefined, page: undefined })}
            className={`tap-target uiverse-chip border px-3 py-1 text-xs uppercase tracking-wider transition-colors ${
              !search.size
                ? "border-foreground bg-foreground text-background"
                : "border-border bg-background text-foreground hover:bg-muted"
            }`}
          >
            All Sizes
          </button>
          {ALL_SIZES.map((sz) => {
            const count = sizeCounts.get(sz) ?? 0;
            return (
              <button
                key={sz}
                type="button"
                aria-pressed={search.size === sz}
                onClick={() =>
                  update({ size: search.size === sz ? undefined : sz, page: undefined })
                }
                className={`tap-target uiverse-chip border px-3 py-1 text-xs uppercase tracking-wider transition-colors ${
                  search.size === sz
                    ? "border-foreground bg-foreground text-background"
                    : count === 0
                      ? "border-border/40 text-muted-foreground/40 bg-muted/20"
                      : "border-border bg-background text-foreground hover:bg-muted"
                }`}
              >
                {sz} <span className="text-[10px] opacity-70">({count})</span>
              </button>
            );
          })}
        </div>

        {/* Active Filter Dismiss Tag Strip */}
        {activeCount > 0 && (
          <div
            data-clarity-unmask="true"
            className="flex flex-wrap items-center gap-2 border-b border-border/70 py-3 text-xs"
          >
            <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground mr-1">
              Active:
            </span>
            {search.category && (
              <button
                type="button"
                onClick={() => update({ category: undefined, page: undefined })}
                className="tap-target uiverse-chip inline-flex items-center gap-1.5 border border-border bg-card px-2.5 py-1 text-xs text-foreground transition-colors hover:border-foreground hover:bg-muted"
                title="Remove category filter"
              >
                <span>
                  Category: <strong className="font-medium">{search.category}</strong>
                </span>
                <X size={12} className="text-muted-foreground" aria-hidden />
              </button>
            )}
            {search.size && (
              <button
                type="button"
                onClick={() => update({ size: undefined, page: undefined })}
                className="tap-target uiverse-chip inline-flex items-center gap-1.5 border border-border bg-card px-2.5 py-1 text-xs text-foreground transition-colors hover:border-foreground hover:bg-muted"
                title="Remove size filter"
              >
                <span>
                  Size: <strong className="font-medium">{search.size}</strong>
                </span>
                <X size={12} className="text-muted-foreground" aria-hidden />
              </button>
            )}
            {(typeof search.min === "number" || typeof search.max === "number") && (
              <button
                type="button"
                onClick={() => update({ min: undefined, max: undefined, page: undefined })}
                className="tap-target uiverse-chip inline-flex items-center gap-1.5 border border-border bg-card px-2.5 py-1 text-xs text-foreground transition-colors hover:border-foreground hover:bg-muted"
                title="Remove price filter"
              >
                <span>
                  Price: ৳{search.min ?? priceBounds.min} – ৳{search.max ?? priceBounds.max}
                </span>
                <X size={12} className="text-muted-foreground" aria-hidden />
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate({ search: {}, replace: true })}
              className="tap-target ml-auto text-[11px] uppercase tracking-[0.15em] text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Reset all
            </button>
          </div>
        )}

        {/* Mobile: filters collapse into a bottom sheet, keeping the grid above the fold. */}
        <div className="mt-5 md:hidden">
          <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="uiverse-btn-outline tap-target motion-press w-full justify-center gap-2 border border-border px-4 py-3 text-[11px] uppercase tracking-[0.2em] transition-colors hover:bg-muted"
              >
                <SlidersHorizontal size={14} strokeWidth={2} aria-hidden />
                Filters{activeCount > 0 ? ` (${activeCount})` : ""}
              </button>
            </SheetTrigger>
            <SheetContent side="bottom" className="max-h-[85svh] overflow-y-auto">
              <SheetHeader>
                <SheetTitle className="text-[11px] uppercase tracking-[0.2em]">Filters</SheetTitle>
              </SheetHeader>
              <div className="px-4 pb-8">
                {filterControls}
                <button
                  type="button"
                  onClick={() => setFiltersOpen(false)}
                  className="uiverse-btn-primary tap-target motion-press mt-8 w-full justify-center border border-foreground bg-foreground px-4 py-3 text-[11px] uppercase tracking-[0.2em] text-background"
                >
                  View {filtered.length} {filtered.length === 1 ? "product" : "products"}
                </button>
              </div>
            </SheetContent>
          </Sheet>
        </div>

        <div className="mt-6 grid gap-8 md:grid-cols-[220px_1fr]">
          <aside className="hidden md:block md:sticky md:top-24 md:self-start">
            {filterControls}
          </aside>

          <div>
            {filtered.length === 0 ? (
              <div className="space-y-12">
                <div className="rounded-[var(--ap-card-radius)] border border-[var(--ap-card-border)] bg-[var(--ap-card-bg)] p-8 text-center shadow-[var(--ap-card-shadow)] md:p-12">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[var(--ap-card-radius)] border border-border bg-muted">
                    <SlidersHorizontal size={20} className="text-muted-foreground" />
                  </div>
                  <h3 className="mt-4 text-base font-medium tracking-tight">
                    No Products Match Your Filter
                  </h3>
                  <p className="mt-2 text-xs text-muted-foreground max-w-md mx-auto">
                    We couldn't find any items matching your current criteria. Try adjusting your
                    price range, choosing another size, or clearing your active filters.
                  </p>
                  {activeCount > 0 && (
                    <div className="mt-6">
                      <button
                        type="button"
                        onClick={() => navigate({ search: {}, replace: true })}
                        className="uiverse-btn-primary min-h-[44px] border border-foreground bg-foreground text-background px-5 py-2.5 text-[11px] uppercase tracking-[0.18em] transition-colors hover:opacity-90"
                      >
                        Reset All Filters
                      </button>
                    </div>
                  )}
                </div>

                {/* Curated Recommendations when 0 matches found */}
                {products.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between border-b border-border pb-3">
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                          Alternative Selections
                        </p>
                        <h4 className="text-lg font-medium">Curated Essentials</h4>
                      </div>
                    </div>
                    <div className="mt-6 grid grid-cols-2 gap-6 md:grid-cols-4 md:gap-6">
                      {products.slice(0, 4).map((p, i) => (
                        <ProductCard
                          key={p.id}
                          product={p}
                          priority={i < 2}
                          listName="Shop Fallback Recommendations"
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              (() => {
                const page = search.page ?? 1;
                const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
                const clamped = Math.min(page, pageCount);
                const paged = filtered.slice((clamped - 1) * PAGE_SIZE, clamped * PAGE_SIZE);
                const mobileCols = storefrontCfg.grid_cols_mobile === 1 ? "grid-cols-1" : "grid-cols-2";
                const desktopCols =
                  density === "compact"
                    ? "sm:grid-cols-3 lg:grid-cols-4 md:gap-5"
                    : storefrontCfg.grid_cols_desktop === 2
                      ? "md:grid-cols-2 md:gap-8 lg:grid-cols-2"
                      : storefrontCfg.grid_cols_desktop === 4
                        ? "sm:grid-cols-3 lg:grid-cols-4 md:gap-6"
                        : "md:grid-cols-2 md:gap-8 lg:grid-cols-3";
                return (
                  <>
                    <div
                      className={`grid ${mobileCols} gap-3 sm:gap-5 ${desktopCols}`}
                    >
                      {paged.map((p, i) => (
                        <div key={p.id} className="h-full">
                          <ProductCard product={p} priority={i < 4} listName="Shop" />
                        </div>
                      ))}
                    </div>

                    {pageCount > 1 && (
                      <nav
                        className="mt-12 flex items-center justify-between border-t border-border pt-6 text-xs uppercase tracking-[0.15em]"
                        aria-label="Pagination"
                      >
                        <button
                          type="button"
                          onClick={() => update({ page: clamped > 2 ? clamped - 1 : undefined })}
                          disabled={clamped <= 1}
                          className="tap-target uiverse-btn-outline border border-border px-4 py-2 hover:bg-muted disabled:opacity-40"
                        >
                          ← Prev
                        </button>
                        <span className="text-muted-foreground">
                          Page {clamped} of {pageCount}
                        </span>
                        <button
                          type="button"
                          onClick={() => update({ page: clamped + 1 })}
                          disabled={clamped >= pageCount}
                          className="tap-target uiverse-btn-outline border border-border px-4 py-2 hover:bg-muted disabled:opacity-40"
                        >
                          Next →
                        </button>
                      </nav>
                    )}
                  </>
                );
              })()
            )}
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`tap-target uiverse-chip border px-3 py-1.5 text-left text-[11px] uppercase tracking-[0.15em] transition-colors ${
        active ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted"
      }`}
    >
      {children}
    </button>
  );
}
