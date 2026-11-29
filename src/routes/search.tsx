import { RouteNotFoundFallback } from "@/components/route-fallbacks";
/**
 * Search results page (/search?q=...). Shows products (and optionally collections) matching the search query.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
// Phase 3B — Unified search results page.
// One backend call (`searchAll`) returns grouped ranked hits across
// products, collections and categories. The page provides a type filter,
// pagination within the current type, and analytics wiring.

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery, queryOptions, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { Search as SearchIcon, Package, Layers, Tag, TrendingUp, Clock, X } from "lucide-react";
import { Header, Footer } from "@/components/site-chrome";
import { ProductCard } from "@/components/product-card";
import { Reveal, SearchPageSkeleton } from "@/components/motion";
import { BrandLoader } from "@/components/ui/brand-loader";

import {
  searchAll,
  getTrendingSearches,
  logSearchQuery,
  listRecentSearches,
  addRecentSearch,
  clearRecentSearches,
} from "@/lib/search.functions";
import { listProducts, type ProductListItem } from "@/lib/products.functions";
import { trackSearch, trackViewItemList } from "@/lib/analytics/track";
import {
  trackSearchClick,
  addLocalRecent,
  clearLocalRecent,
  getLocalRecent,
} from "@/lib/search-analytics";
import { supabase } from "@/integrations/supabase/client";
import type { GroupedResults, SearchHit } from "@/lib/search.functions";
import { socialImageMeta } from "@/lib/seo/engine";

const searchSchema = z.object({
  q: z.string().max(120).optional().default(""),
  type: z.enum(["all", "products", "categories"]).optional().default("all"),
  page: z.coerce.number().int().optional().default(1),
});

const productsOpts = queryOptions({
  queryKey: ["all-products"],
  // Resilience: never fail SSR when the catalog cannot be reached.
  queryFn: async () => {
    try {
      return await listProducts();
    } catch (e) {
      console.warn("[search] products unavailable:", (e as Error)?.message);
      return [] as Awaited<ReturnType<typeof listProducts>>;
    }
  },
});

export const Route = createFileRoute("/search")({
  head: () => ({
    meta: [
      { title: "Search — ELENORM" },
      {
        name: "description",
        content:
          "Search ELENORM's catalog of premium minimalist men's apparel — products and categories in one place.",
      },
      { name: "robots", content: "noindex,follow" },
      { property: "og:title", content: "Search — ELENORM" },
      {
        property: "og:description",
        content: "Find products and categories across the ELENORM store.",
      },
      { property: "og:url", content: "https://www.elenormbd.shop/search" },
      ...socialImageMeta(null, "Search — ELENORM"),
    ],
    links: [{ rel: "canonical", href: "https://www.elenormbd.shop/search" }],
  }),
  validateSearch: (s: unknown) => searchSchema.parse(s ?? {}),
  loader: ({ context }) => context.queryClient.ensureQueryData(productsOpts),
  component: SearchPage,
  pendingComponent: SearchPageSkeleton,
  errorComponent: ({ error, reset }) => (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center text-sm">
      <p className="text-muted-foreground">
        {error instanceof Error ? error.message : String(error)}
      </p>
      <button
        onClick={reset}
        className="mt-4 border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-muted"
      >
        Retry
      </button>
    </div>
  ),
  notFoundComponent: () => <RouteNotFoundFallback />,
});

const PAGE_SIZE = 24;

function useSignedIn(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => mounted && setOk(!!data.session));
    const sub = supabase.auth.onAuthStateChange((_e, s) => setOk(!!s));
    return () => {
      mounted = false;
      sub.data.subscription.unsubscribe();
    };
  }, []);
  return ok;
}

function SearchPage() {
  const { data: products } = useSuspenseQuery(productsOpts);
  const { q, type, page } = Route.useSearch();
  const navigate = useNavigate({ from: "/search" });
  const [input, setInput] = useState(q);
  const inputRef = useRef<HTMLInputElement>(null);
  const signedIn = useSignedIn();

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const run = useServerFn(searchAll);
  const logQuery = useServerFn(logSearchQuery);
  const trending = useServerFn(getTrendingSearches);
  const addRecent = useServerFn(addRecentSearch);
  const serverRecent = useServerFn(listRecentSearches);
  const serverClear = useServerFn(clearRecentSearches);

  // debounce URL sync
  useEffect(() => {
    const t = setTimeout(() => {
      const trimmed = input.trim();
      if (trimmed === q) return;
      void navigate({ search: { q: trimmed, type, page: 1 }, replace: true });
    }, 250);
    return () => clearTimeout(t);
  }, [input, navigate, q, type]);

  const term = q.trim();

  const resultsQ = useQuery<GroupedResults>({
    queryKey: ["search-all", term],
    queryFn: async () => {
      const started = Date.now();
      const res = await run({ data: { q: term, limit: 100 } });
      if (term.length >= 2) {
        void logQuery({
          data: {
            query: term,
            results_count: res.total,
            latency_ms: Date.now() - started,
          },
        }).catch(() => {});
        addLocalRecent(term);
        trackSearch(term, res.total);
        if (signedIn) void addRecent({ data: { query: term } }).catch(() => {});
      }
      return res;
    },
    enabled: term.length >= 1,
    staleTime: 30_000,
    retry: 0,
  });

  const trendingQ = useQuery({
    queryKey: ["search-trending"],
    queryFn: () => trending({ data: { period: "week", limit: 10 } }),
    staleTime: 5 * 60_000,
    retry: 0,
  });

  const serverRecentQ = useQuery({
    queryKey: ["search-recent-user"],
    queryFn: () => serverRecent(),
    enabled: signedIn,
    staleTime: 30_000,
    retry: 0,
  });

  const [localRecent, setLocalRecent] = useState<string[]>([]);
  useEffect(() => {
    setLocalRecent(getLocalRecent());
  }, [q]);

  const recentList: string[] = useMemo(() => {
    if (signedIn && serverRecentQ.data) return serverRecentQ.data.map((r) => r.query);
    return localRecent;
  }, [signedIn, serverRecentQ.data, localRecent]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const active = resultsQ.data;

  // Pagination on the active type
  const visible = useMemo(() => {
    if (!active) return { list: [] as SearchHit[], total: 0 };
    let list: SearchHit[] = [];
    if (type === "products") list = active.products;
    else if (type === "categories") list = active.categories;
    else list = [...active.products, ...active.categories];

    const total = list.length;
    const start = (page - 1) * PAGE_SIZE;
    return { list: list.slice(start, start + PAGE_SIZE), total };
  }, [active, type, page]);

  const totalPages = Math.max(1, Math.ceil(visible.total / PAGE_SIZE));

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 md:py-14 animate-fade-in">
        <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Search</p>
        <h1 className="mt-2 text-3xl font-medium md:text-4xl">
          {term ? `Results for "${term}"` : "Search ELENORM"}
        </h1>

        <div className="mt-6 flex items-center gap-2 border border-border bg-card px-3 py-2 focus-within:border-foreground">
          <SearchIcon size={18} className="text-muted-foreground" />
          <input
            ref={inputRef}
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Search products and categories… (Press / to focus)"
            aria-label="Search"
            className="w-full bg-transparent text-sm outline-none py-1.5"
          />
          {resultsQ.isFetching && term.length > 0 && (
            <BrandLoader size="sm" className="shrink-0 text-muted-foreground" />
          )}
          {input && (
            <button
              aria-label="Clear"
              onClick={() => {
                setInput("");
                inputRef.current?.focus();
              }}
              className="tap-target p-1.5 text-muted-foreground hover:text-foreground"
            >
              <X size={15} />
            </button>
          )}
        </div>

        {/* Empty state */}
        {!term ? (
          <EmptyState
            recentList={recentList}
            trending={trendingQ.data ?? []}
            onPickRecent={(t) => setInput(t)}
            onClearRecent={async () => {
              clearLocalRecent();
              setLocalRecent([]);
              if (signedIn) {
                try {
                  await serverClear();
                } catch {
                  /* best-effort */
                }
              }
            }}
          />
        ) : resultsQ.isFetching && !active ? (
          <div
            role="status"
            aria-live="polite"
            className="mt-10 flex items-center gap-3 text-sm text-muted-foreground"
          >
            <BrandLoader size="md" className="text-foreground" />
            <span>Searching…</span>
          </div>
        ) : !active || active.total === 0 ? (
          <NoResults
            term={term}
            trending={trendingQ.data ?? []}
            onPick={(t) => setInput(t)}
            recommendedProducts={products.slice(0, 4)}
          />
        ) : (
          <>
            <div className="mt-8 flex flex-wrap items-center gap-2 border-b border-border pb-3">
              <TypeTab
                label={`All · ${active.total}`}
                active={type === "all"}
                onClick={() => navigate({ search: { q, type: "all", page: 1 }, replace: true })}
              />
              <TypeTab
                label={`Products · ${active.products.length}`}
                active={type === "products"}
                onClick={() =>
                  navigate({ search: { q, type: "products", page: 1 }, replace: true })
                }
              />
              <TypeTab
                label={`Categories · ${active.categories.length}`}
                active={type === "categories"}
                onClick={() =>
                  navigate({ search: { q, type: "categories", page: 1 }, replace: true })
                }
              />
              <div className="ml-auto text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                {active.latency_ms}ms
              </div>
            </div>

            <div className="mt-8">
              {type === "products" ? (
                <ProductGrid
                  hits={visible.list.filter((h) => h.entity_type === "product")}
                  productMap={productMap}
                  term={term}
                  baseRank={(page - 1) * PAGE_SIZE}
                />
              ) : type === "categories" ? (
                <CategoryGrid
                  hits={visible.list.filter((h) => h.entity_type === "category")}
                  term={term}
                  baseRank={(page - 1) * PAGE_SIZE}
                />
              ) : (
                <MixedGrouped active={active} productMap={productMap} term={term} />
              )}
            </div>

            {type !== "all" && totalPages > 1 && (
              <Pagination
                page={page}
                totalPages={totalPages}
                onChange={(p) => navigate({ search: { q, type, page: p }, replace: true })}
              />
            )}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}

function TypeTab({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[38px] px-3.5 py-1.5 text-xs uppercase tracking-[0.15em] transition-colors ${
        active
          ? "border border-foreground bg-foreground text-background"
          : "border border-border text-foreground/80 hover:bg-muted hover:text-foreground"
      }`}
    >
      {label}
    </button>
  );
}

function EmptyState({
  recentList,
  trending,
  onPickRecent,
  onClearRecent,
}: {
  recentList: string[];
  trending: { query: string; hits: number }[];
  onPickRecent: (t: string) => void;
  onClearRecent: () => void;
}) {
  return (
    <div className="mt-10 space-y-8">
      {recentList.length > 0 && (
        <div>
          <div className="mb-3 flex items-center justify-between">
            <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              <Clock size={11} /> Recent Searches
            </p>
            <button
              onClick={onClearRecent}
              className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {recentList.map((r) => (
              <button
                key={r}
                onClick={() => onPickRecent(r)}
                className="tap-target min-h-[38px] border border-border bg-card px-3 py-1.5 text-xs hover:border-foreground transition-colors"
              >
                {r}
              </button>
            ))}
          </div>
        </div>
      )}
      {trending.length > 0 && (
        <div>
          <p className="mb-3 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            <TrendingUp size={11} /> Trending this week
          </p>
          <div className="flex flex-wrap gap-2">
            {trending.map((t) => (
              <button
                key={t.query}
                onClick={() => onPickRecent(t.query)}
                className="tap-target min-h-[38px] border border-border bg-muted/60 px-3.5 py-1.5 text-xs hover:bg-muted hover:border-foreground transition-colors"
              >
                {t.query} <span className="ml-1.5 text-muted-foreground">· {t.hits}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {recentList.length === 0 && trending.length === 0 && (
        <p className="text-sm text-muted-foreground">Type to search the catalog.</p>
      )}
    </div>
  );
}

function NoResults({
  term,
  trending,
  onPick,
  recommendedProducts,
}: {
  term: string;
  trending: { query: string; hits: number }[];
  onPick: (t: string) => void;
  recommendedProducts?: ProductListItem[];
}) {
  return (
    <div className="mt-10 space-y-12">
      <div className="border border-border bg-card p-8 md:p-12 text-center">
        <p className="text-base font-medium">
          No results found for <span className="underline">"{term}"</span>
        </p>
        <p className="mt-2 text-xs text-muted-foreground max-w-sm mx-auto">
          We couldn't find matching items. Check your spelling or try searching for more general
          terms like "t-shirt" or "oversized".
        </p>
        {trending.length > 0 && (
          <div className="mt-6 border-t border-border/70 pt-6">
            <p className="mb-3 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Popular searches
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {trending.slice(0, 8).map((t) => (
                <button
                  key={t.query}
                  onClick={() => onPick(t.query)}
                  className="tap-target min-h-[38px] border border-border bg-muted px-3.5 py-1.5 text-xs hover:border-foreground hover:bg-card transition-colors"
                >
                  {t.query}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {recommendedProducts && recommendedProducts.length > 0 && (
        <div>
          <div className="border-b border-border pb-3">
            <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Alternative Selections
            </p>
            <h4 className="text-lg font-medium">Curated Essentials</h4>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4 md:gap-6">
            {recommendedProducts.map((p, i) => (
              <ProductCard
                key={p.id}
                product={p}
                priority={i < 2}
                listName="Search Recommendations"
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ProductGrid({
  hits,
  productMap,
  term,
  baseRank,
}: {
  hits: SearchHit[];
  productMap: Map<string, ReturnType<Map<string, any>["get"]>>;
  term: string;
  baseRank: number;
}) {
  const impressionFired = useRef<Set<string>>(new Set());
  useEffect(() => {
    impressionFired.current.clear();
  }, [term]);
  const rows = hits.map((h) => productMap.get(h.entity_id)).filter(Boolean) as any[];
  // Measurement: one view_item_list per rendered result set (keyed by term +
  // ids so a re-render or Strict Mode double-effect can't duplicate it).
  const listKey = `${term}|${rows.map((p) => p.id).join(",")}`;
  const listSentRef = useRef<string | null>(null);
  useEffect(() => {
    if (rows.length === 0 || listSentRef.current === listKey) return;
    listSentRef.current = listKey;
    trackViewItemList(
      "Search Results",
      rows.map((p) => ({ productId: p.id, name: p.name, price: p.price_bdt, qty: 1 })),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey]);
  if (rows.length === 0)
    return <p className="text-sm text-muted-foreground">No product matches.</p>;

  return (
    <div className="grid grid-cols-2 gap-6 md:grid-cols-3 md:gap-8 lg:grid-cols-4">
      {rows.map((p, i) => (
        <Reveal
          key={p.id}
          index={i % 8}
          disabled={i < 4}
          className={i < 4 ? "h-full" : "h-full cv-card"}
        >
          <div
            className="h-full"
            onClick={() =>
              trackSearchClick({
                query: term,
                rank: baseRank + i,
                entity_type: "product",
                entity_id: p.id,
                entity_slug: p.slug,
              })
            }
          >
            <ProductCard product={p} />
          </div>
        </Reveal>
      ))}
    </div>
  );
}

function CategoryGrid({
  hits,
  term,
  baseRank,
}: {
  hits: SearchHit[];
  term: string;
  baseRank: number;
}) {
  if (hits.length === 0)
    return <p className="text-sm text-muted-foreground">No category matches.</p>;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
      {hits.map((h, i) => (
        <Link
          key={h.entity_id}
          to="/shop"
          search={{ category: h.name }}
          onClick={() =>
            trackSearchClick({
              query: term,
              rank: baseRank + i,
              entity_type: "category",
              entity_id: h.entity_id,
              entity_slug: h.slug,
            })
          }
          className="flex items-center gap-2 border border-border bg-background px-4 py-3 hover:bg-muted"
        >
          <Tag size={14} className="text-muted-foreground" />
          <span className="flex-1 truncate text-sm">{h.name}</span>
          <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
            {h.product_count ?? 0}
          </span>
        </Link>
      ))}
    </div>
  );
}

function MixedGrouped({
  active,
  productMap,
  term,
}: {
  active: GroupedResults;
  productMap: Map<string, any>;
  term: string;
}) {
  return (
    <div className="space-y-12">
      {active.products.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between border-b border-border pb-2">
            <h2 className="flex items-center gap-2 text-xs uppercase tracking-[0.2em]">
              <Package size={13} /> Products · {active.products.length}
            </h2>
          </div>
          <ProductGrid
            hits={active.products.slice(0, 8)}
            productMap={productMap}
            term={term}
            baseRank={0}
          />
        </section>
      )}
      {active.categories.length > 0 && (
        <section>
          <div className="mb-4 flex items-center justify-between border-b border-border pb-2">
            <h2 className="flex items-center gap-2 text-xs uppercase tracking-[0.2em]">
              <Tag size={13} /> Categories · {active.categories.length}
            </h2>
          </div>
          <CategoryGrid hits={active.categories} term={term} baseRank={0} />
        </section>
      )}
    </div>
  );
}

function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (p: number) => void;
}) {
  return (
    <nav aria-label="Pagination" className="mt-10 flex items-center justify-center gap-2">
      <button
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        className="tap-target border border-border px-3 py-1.5 text-xs uppercase tracking-[0.15em] disabled:opacity-40"
      >
        Prev
      </button>
      <span className="text-xs text-muted-foreground">
        {page} / {totalPages}
      </span>
      <button
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
        className="tap-target border border-border px-3 py-1.5 text-xs uppercase tracking-[0.15em] disabled:opacity-40"
      >
        Next
      </button>
    </nav>
  );
}
