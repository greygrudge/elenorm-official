/**
 * Command-palette-style global search (Ctrl+K) that finds products, collections, and admin pages.
 *
 * UI component. Import it from anywhere with:
 *   import { ... } from "@/components/global-search";
 */
// Phase 3B — Global search overlay + autocomplete.
// Accessible combobox (ARIA), keyboard navigation, grouped results,
// debounced/cancellable requests, recent + trending searches, and
// full analytics integration.

import { Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X, TrendingUp, Clock, Package, Layers, Tag } from "lucide-react";
import { BrandLoader } from "@/components/ui/brand-loader";
import {
  searchSuggest,
  getTrendingSearches,
  logSearchQuery,
  addRecentSearch,
  listRecentSearches,
  clearRecentSearches,
} from "@/lib/search.functions";
import {
  trackSearchClick,
  trackSearchImpression,
  addLocalRecent,
  getLocalRecent,
  clearLocalRecent,
} from "@/lib/search-analytics";
import { trackSearch } from "@/lib/analytics/track";
import { DEFAULT_SEARCH_PAGE_SEARCH } from "@/lib/route-search-defaults";
import { supabase } from "@/integrations/supabase/client";
import { formatBDT } from "@/lib/format";
import type { GroupedResults, SearchHit } from "@/lib/search.functions";

type FlatItem = { hit: SearchHit; rank: number };

function useDebounced<T>(value: T, delay = 180): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}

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

export function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [input, setInput] = useState("");
  const debounced = useDebounced(input, 180);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const navigate = useNavigate();
  const signedIn = useSignedIn();
  const impressionFiredRef = useRef<Set<string>>(new Set());

  const suggest = useServerFn(searchSuggest);
  const trending = useServerFn(getTrendingSearches);
  const logQuery = useServerFn(logSearchQuery);
  const addRecent = useServerFn(addRecentSearch);
  const serverRecent = useServerFn(listRecentSearches);
  const serverClear = useServerFn(clearRecentSearches);

  const term = debounced.trim();
  const searchQ = useQuery<GroupedResults>({
    queryKey: ["search-suggest", term],
    queryFn: async () => {
      const started = Date.now();
      const res = await suggest({ data: { q: term, limit: 6 } });
      // Fire-and-forget analytics log (queries with results and non-trivial length).
      if (term.length >= 2) {
        void logQuery({
          data: {
            query: term,
            results_count: res.total,
            latency_ms: Date.now() - started,
          },
        }).catch(() => {});
      }
      return res;
    },
    enabled: term.length >= 1,
    staleTime: 30_000,
    retry: 0,
  });

  const trendingQ = useQuery({
    queryKey: ["search-trending"],
    queryFn: () => trending({ data: { period: "week", limit: 8 } }),
    staleTime: 5 * 60_000,
    retry: 0,
    enabled: open,
  });

  const serverRecentQ = useQuery({
    queryKey: ["search-recent-user"],
    queryFn: () => serverRecent(),
    enabled: open && signedIn,
    staleTime: 30_000,
    retry: 0,
  });

  const [localRecent, setLocalRecent] = useState<string[]>([]);
  useEffect(() => {
    if (open) setLocalRecent(getLocalRecent());
  }, [open]);

  const recentList: string[] = useMemo(() => {
    if (signedIn && serverRecentQ.data) return serverRecentQ.data.map((r) => r.query);
    return localRecent;
  }, [signedIn, serverRecentQ.data, localRecent]);

  // Flatten hits for keyboard navigation (products → collections → categories)
  const flat: FlatItem[] = useMemo(() => {
    const d = searchQ.data;
    if (!d) return [];
    let i = 0;
    const list: FlatItem[] = [];
    for (const h of d.products ?? []) list.push({ hit: h, rank: i++ });
    for (const h of d.categories ?? []) list.push({ hit: h, rank: i++ });

    return list;
  }, [searchQ.data]);

  useEffect(() => {
    setActiveIdx(0);
  }, [term]);

  // Fire impression events (once per query+hit pair)
  useEffect(() => {
    if (!flat.length || !term) return;
    for (const f of flat) {
      const key = `${term}::${f.hit.entity_type}::${f.hit.entity_id}`;
      if (impressionFiredRef.current.has(key)) continue;
      impressionFiredRef.current.add(key);
      trackSearchImpression({
        query: term,
        rank: f.rank,
        entity_type: f.hit.entity_type,
        entity_id: f.hit.entity_id,
        entity_slug: f.hit.slug,
      });
    }
  }, [flat, term]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const finalize = useCallback(
    (queryOrHit: string | FlatItem) => {
      if (typeof queryOrHit === "string") {
        const q = queryOrHit.trim();
        if (!q) return;
        addLocalRecent(q);
        if (signedIn) void addRecent({ data: { query: q } }).catch(() => {});
        onClose();
        void navigate({ to: "/search", search: { ...DEFAULT_SEARCH_PAGE_SEARCH, q } });
        return;
      }
      const { hit, rank } = queryOrHit;
      trackSearchClick({
        query: term,
        rank,
        entity_type: hit.entity_type,
        entity_id: hit.entity_id,
        entity_slug: hit.slug,
      });
      if (term) {
        addLocalRecent(term);
        if (signedIn) void addRecent({ data: { query: term } }).catch(() => {});
      }
      onClose();
      if (hit.entity_type === "product")
        void navigate({ to: "/product/$slug", params: { slug: hit.slug } });
      else void navigate({ to: "/search", search: { ...DEFAULT_SEARCH_PAGE_SEARCH, q: hit.name } });
    },
    [term, signedIn, addRecent, onClose, navigate],
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (flat.length) setActiveIdx((i) => Math.min(flat.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        if (flat.length && flat[activeIdx]) finalize(flat[activeIdx]);
        else if (term.length) finalize(term);
      }
    },
    [flat, activeIdx, term, finalize, onClose],
  );

  const hasQuery = term.length > 0;
  const isLoading = searchQ.isFetching && hasQuery;
  const noResults = hasQuery && !searchQ.isFetching && flat.length === 0;
  const zeroResultTrackedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !noResults || !searchQ.data) return;
    if (zeroResultTrackedRef.current === term) return;
    zeroResultTrackedRef.current = term;
    trackSearch(term, 0);
  }, [open, noResults, searchQ.data, term]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center bg-black/55 backdrop-blur-sm pt-[10vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Search"
    >
      <button
        type="button"
        aria-label="Close search"
        className="absolute inset-0"
        onClick={onClose}
        tabIndex={-1}
      />
      <div className="uiverse-command-dialog relative w-full max-w-2xl border border-border bg-background shadow-2xl animate-in fade-in slide-in-from-top-4 duration-150">
        <div className="uiverse-search-field flex items-center gap-3 border-b border-border px-4 py-3">
          <Search size={18} className="text-muted-foreground shrink-0" />
          <input
            ref={inputRef}
            data-clarity-mask="true"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search products and categories…"
            className="w-full bg-transparent text-sm outline-none focus-visible:ring-1 focus-visible:ring-foreground placeholder:text-muted-foreground"
            aria-label="Search"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={flat[activeIdx] ? `${listId}-${activeIdx}` : undefined}
            aria-expanded={hasQuery}
            role="combobox"
            autoComplete="off"
          />
          {isLoading ? (
            <BrandLoader size="sm" label="Searching" className="shrink-0 text-muted-foreground" />
          ) : null}
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center -mr-2 text-muted-foreground hover:text-foreground touch-manipulation"
          >
            <X size={18} />
          </button>
        </div>

        <div id={listId} role="listbox" className="max-h-[70vh] overflow-y-auto">
          {!hasQuery ? (
            <div data-clarity-unmask="true" className="p-4 space-y-6">
              {recentList.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                      <Clock size={11} /> Recent
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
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
                      className="inline-flex min-h-[44px] items-center text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground sm:min-h-0"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {recentList.map((q) => (
                      <button
                        type="button"
                        key={q}
                        onClick={() => finalize(q)}
                        className="uiverse-chip inline-flex min-h-[44px] items-center border border-border px-3 py-1 text-xs hover:bg-muted sm:min-h-0"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {(trendingQ.data?.length ?? 0) > 0 && (
                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    <TrendingUp size={11} /> Trending this week
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {trendingQ.data!.map((t) => (
                      <button
                        type="button"
                        key={t.query}
                        onClick={() => finalize(t.query)}
                        className="uiverse-chip inline-flex min-h-[44px] items-center border border-border bg-muted/50 px-3 py-1 text-xs hover:bg-muted sm:min-h-0"
                      >
                        {t.query}
                        <span className="ml-1.5 text-muted-foreground">· {t.hits}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {recentList.length === 0 && !trendingQ.data?.length && (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Start typing to search products, fits, and categories.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { label: "All Products", to: "/shop" as const },
                      { label: "Track Order", to: "/track-order" as const },
                      { label: "Our Story", to: "/about" as const },
                    ].map((item) => (
                      <Link
                        key={item.to}
                        to={item.to}
                        onClick={onClose}
                        className="uiverse-chip inline-flex min-h-[44px] items-center border border-border bg-muted/40 px-3 py-1 text-xs hover:bg-muted sm:min-h-0"
                      >
                        {item.label}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : searchQ.isError ? (
            <div className="p-6 text-center space-y-3">
              <p className="text-sm text-muted-foreground">
                Couldn't load search results. Please try again.
              </p>
              <button
                type="button"
                onClick={() => searchQ.refetch()}
                className="uiverse-chip inline-flex min-h-[44px] items-center border border-border px-3 py-1 text-xs hover:bg-muted sm:min-h-0"
              >
                Retry
              </button>
            </div>
          ) : !searchQ.data ? (
            <div className="flex items-center justify-center gap-3 p-8 text-xs text-muted-foreground">
              <span className="uiverse-dots-loader" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span>Searching…</span>
            </div>
          ) : noResults ? (
            <div data-clarity-unmask="true" className="p-6 text-center space-y-4">
              <p className="text-sm text-muted-foreground">
                No matches for <span className="font-medium text-foreground">"{term}"</span>.
              </p>
              {(trendingQ.data?.length ?? 0) > 0 && (
                <div className="mt-4">
                  <p className="mb-2 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    Try trending
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {trendingQ.data!.slice(0, 6).map((t) => (
                      <button
                        type="button"
                        key={t.query}
                        onClick={() => finalize(t.query)}
                        className="uiverse-chip inline-flex min-h-[44px] items-center border border-border px-3 py-1 text-xs hover:bg-muted sm:min-h-0"
                      >
                        {t.query}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="pt-2 border-t border-border/70">
                <p className="mb-2 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  Explore categories
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    { label: "All Products", to: "/shop" as const, search: undefined },
                    {
                      label: "Drop Shoulders",
                      to: "/shop" as const,
                      search: { category: "Drop Shoulders" },
                    },
                    {
                      label: "T-Shirts",
                      to: "/shop" as const,
                      search: { category: "T-Shirts" },
                    },
                    { label: "Contact Us", to: "/contact" as const, search: undefined },
                  ].map((item) => (
                    <Link
                      key={item.label}
                      to={item.to}
                      search={item.search}
                      onClick={onClose}
                      className="uiverse-chip inline-flex min-h-[44px] items-center border border-border bg-muted/40 px-3 py-1 text-xs hover:bg-muted sm:min-h-0"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <ResultGroups
              data={searchQ.data}
              activeIdx={activeIdx}
              listId={listId}
              onPick={finalize}
              onHover={setActiveIdx}
            />
          )}
        </div>

        {hasQuery && flat.length > 0 && (
          <div className="border-t border-border px-4 py-2 text-[10px] uppercase tracking-[0.2em] text-muted-foreground flex items-center justify-between">
            <span>
              {searchQ.data?.total ?? 0} results · {searchQ.data?.latency_ms ?? 0}ms
            </span>
            <button
              type="button"
              onClick={() => finalize(term)}
              className="inline-flex min-h-[44px] items-center hover:text-foreground sm:min-h-0"
            >
              See all →
            </button>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-border bg-muted/30 px-4 py-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
          <span>↑↓ Navigate · ↵ Search</span>
          <span>ESC Close</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function ResultGroups({
  data,
  activeIdx,
  listId,
  onPick,
  onHover,
}: {
  data: GroupedResults;
  activeIdx: number;
  listId: string;
  onPick: (f: FlatItem) => void;
  onHover: (i: number) => void;
}) {
  let idx = 0;
  const products = data?.products ?? [];
  const categories = data?.categories ?? [];
  return (
    <div data-clarity-unmask="true" className="py-2">
      {products.length > 0 && (
        <Section label="Products" icon={<Package size={11} />}>
          {products.map((h) => {
            const my = idx++;
            return (
              <Row
                key={`p-${h.entity_id}`}
                id={`${listId}-${my}`}
                active={my === activeIdx}
                onSelect={() => onPick({ hit: h, rank: my })}
                onHover={() => onHover(my)}
              >
                <span className="flex items-center gap-3">
                  {h.image_url ? (
                    <img
                      src={h.image_url}
                      alt=""
                      className="h-10 w-10 shrink-0 object-cover bg-muted"
                      loading="lazy"
                    />
                  ) : (
                    <span className="block h-10 w-10 shrink-0 bg-muted" aria-hidden="true" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{h.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {h.subtitle ?? "—"}
                    </span>
                  </span>
                  <span className="text-right text-xs">
                    {h.compare_at_price_bdt ? (
                      <span className="mr-1 text-muted-foreground line-through">
                        {formatBDT(h.compare_at_price_bdt)}
                      </span>
                    ) : null}
                    {h.price_bdt != null && <span>{formatBDT(h.price_bdt)}</span>}
                    {h.featured && (
                      <span className="ml-1 border border-border px-1 text-[9px] uppercase">★</span>
                    )}
                  </span>
                </span>
              </Row>
            );
          })}
        </Section>
      )}
      {categories.length > 0 && (
        <Section label="Categories" icon={<Tag size={11} />}>
          {categories.map((h) => {
            const my = idx++;
            return (
              <Row
                key={`k-${h.entity_id}`}
                id={`${listId}-${my}`}
                active={my === activeIdx}
                onSelect={() => onPick({ hit: h, rank: my })}
                onHover={() => onHover(my)}
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center bg-muted">
                    <Tag size={14} className="text-muted-foreground" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{h.name}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {h.product_count ?? 0} products
                    </span>
                  </span>
                </span>
              </Row>
            );
          })}
        </Section>
      )}
    </div>
  );
}

function Section({
  label,
  icon,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="mb-1">
      <p className="flex items-center gap-1.5 px-4 pb-1 pt-2 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
        {icon}
        {label}
      </p>
      <div>{children}</div>
    </div>
  );
}

function Row({
  id,
  active,
  onSelect,
  onHover,
  children,
}: {
  id: string;
  active: boolean;
  onSelect: () => void;
  onHover: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      id={id}
      role="option"
      aria-selected={active}
      onMouseEnter={onHover}
      onClick={onSelect}
      className={`uiverse-search-row block min-h-[44px] w-full cursor-pointer rounded-none px-4 py-2 text-left transition-colors ${active ? "bg-muted" : "hover:bg-muted/60"}`}
    >
      {children}
    </button>
  );
}

// Trigger button (usable in header / drawer). Renders the overlay when opened.
export function GlobalSearchTrigger({
  className,
  iconOnly = false,
}: {
  className?: string;
  iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [shortcutMod, setShortcutMod] = useState<string>("Ctrl");
  useEffect(() => {
    if (/(Mac|iPhone|iPad|iPod)/i.test(navigator.platform || navigator.userAgent)) {
      setShortcutMod("⌘");
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(true);
      } else if (
        e.key === "/" &&
        (document.activeElement?.tagName ?? "").toLowerCase() !== "input" &&
        (document.activeElement?.tagName ?? "").toLowerCase() !== "textarea"
      ) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button
        type="button"
        aria-label="Search"
        onClick={() => setOpen(true)}
        className={
          className ??
          "uiverse-search-trigger flex items-center gap-2 text-foreground/80 hover:text-foreground"
        }
      >
        <Search size={17} aria-hidden="true" className="shrink-0" />
        {iconOnly ? (
          <span className="uiverse-search-label hidden whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.14em]">
            Search
          </span>
        ) : (
          <span className="hidden whitespace-nowrap text-xs uppercase tracking-[0.15em] md:inline">
            Search
          </span>
        )}
        <kbd
          aria-hidden="true"
          className="uiverse-kbd-pill pointer-events-none hidden shrink-0 items-center justify-center gap-1 px-2 py-1 font-mono text-[10px] font-medium leading-none tracking-[0.04em]"
        >
          <span>{shortcutMod}</span>
          <span>K</span>
        </kbd>
      </button>
      <GlobalSearch open={open} onClose={() => setOpen(false)} />
    </>
  );
}

// Convenience Link fallback if search overlay is disabled somewhere:
export const SearchFallbackLink = ({ className }: { className?: string }) => (
  <Link to="/search" search={DEFAULT_SEARCH_PAGE_SEARCH} className={className} aria-label="Search">
    <Search size={20} aria-hidden="true" />
  </Link>
);
