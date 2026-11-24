/**
 * Mobile Products — expandable product cards with server-side paging, search,
 * filter drawer and quick actions. Presentation + client state only; all writes
 * go through the existing admin server functions (RBAC + audit intact).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowUpDown,
  ChevronDown,
  Filter,
  Pencil,
  RefreshCw,
  Share2,
  ShieldAlert,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { useCan } from "@/hooks/use-admin-caps";
import { adminMobileFacets, adminMobileListProducts } from "@/lib/admin-mobile.functions";
import { formatBDT } from "@/lib/format";
import type { AdminMobileSettings } from "@/lib/settings";
import { MobileAdminShell } from "./mobile-admin-shell";
import { MobileCreateMenu } from "./mobile-create-menu";
import {
  MActiveFilters,
  MBadge,
  MButton,
  MCardSkeleton,
  MEmpty,
  MField,
  MInfiniteSentinel,
  MInput,
  MSearch,
  MSegmented,
  MSelect,
  MOfflineNotice,
  MSheet,
  LIST_ITEM_CV,
  cardPad,
  haptic,
  thumbSize,
  useDebounced,
  useLatestRequest,
  useRecentSearches,
  useStickyState,
} from "./ui";

type Filters = {
  category: string;
  status: string;
  min_price: string;
  max_price: string;
};

const CLEARED_FILTERS: Filters = {
  category: "all",
  status: "all",
  min_price: "",
  max_price: "",
};

const FILTER_LABELS: Record<keyof Filters, string> = {
  category: "Category",
  status: "Status",
  min_price: "Min price",
  max_price: "Max price",
};

export function MobileProducts({ config }: { config: AdminMobileSettings }) {
  const list = useServerFn(adminMobileListProducts);
  const facetsFn = useServerFn(adminMobileFacets);
  // Mirrors the desktop RBAC gate: read-only staff get no create/edit surface.
  const canWrite = useCan("products", "write");

  const [rows, setRows] = useState<any[] | null>(null);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [rawQuery, setRawQuery] = useState("");
  const query = useDebounced(rawQuery, 300);
  const { recent, remember } = useRecentSearches("products");
  const [sort, setSort] = useStickyState<typeof config.products_default_sort>(
    "products.sort",
    config.products_default_sort,
  );
  const [sortOpen, setSortOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const { online } = useOnlineStatus();
  const { begin, isCurrent } = useLatestRequest();
  const [filters, setFilters] = useStickyState<Filters>("products.filters", {
    category: "all",
    status: config.products_default_status,
    min_price: "",
    max_price: "",
  });
  const [draft, setDraft] = useState<Filters>(filters);

  const activeFilterCount = useMemo(
    () => Object.entries(filters).filter(([, v]) => v !== "" && v !== "all").length,
    [filters],
  );

  const params = useMemo(
    () => ({
      limit: config.items_per_load,
      q: query,
      category: filters.category,
      status: filters.status,
      min_price: filters.min_price ? Number(filters.min_price) : null,
      max_price: filters.max_price ? Number(filters.max_price) : null,
      sort,
    }),
    [config.items_per_load, query, filters, sort],
  );

  const load = useCallback(
    async (from: number, append: boolean) => {
      if (append) setLoadingMore(true);
      const token = begin();
      try {
        const res: any = await list({ data: { ...params, cursor: from } });
        if (!isCurrent(token)) return;
        setRows((prev) => (append && prev ? [...prev, ...res.rows] : res.rows));
        setTotal(res.total);
        setCursor(res.nextCursor);
        setHasMore(res.hasMore);
      } catch (e) {
        if (!isCurrent(token)) return;
        toast.error(e instanceof Error ? e.message : "Could not load products");
        if (!append) setRows([]);
      } finally {
        if (isCurrent(token)) setLoadingMore(false);
      }
    },
    [list, params, begin, isCurrent],
  );

  useEffect(() => {
    setRows(null);
    void load(0, false);
  }, [load]);

  const facetsQ = useQuery({
    queryKey: ["admin-mobile-facets"],
    queryFn: () => facetsFn() as any,
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
  const categories: string[] = facetsQ.data?.categories ?? [];

  useEffect(() => {
    if (query.trim().length > 1) remember(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  async function shareProduct(p: any) {
    const url = `${window.location.origin}/product/${p.slug}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: p.name, url });
        return;
      } catch {
        /* dismissed */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Product link copied");
    } catch {
      toast.error("Could not copy link");
    }
  }

  const chips = useMemo(
    () =>
      (Object.keys(filters) as (keyof Filters)[])
        .filter((k) => filters[k] !== "" && filters[k] !== "all")
        .map((k) => ({
          key: k,
          label: `${FILTER_LABELS[k]}: ${filters[k]}`,
          onClear: () => setFilters((f) => ({ ...f, [k]: CLEARED_FILTERS[k] })),
        })),
    [filters],
  );

  const sticky = (
    <div className="space-y-2">
      <MSearch
        label="Search products"
        value={rawQuery}
        onChange={setRawQuery}
        onSubmitTerm={remember}
        suggestions={recent}
        placeholder="Name, slug, SKU, category"
      />
      <div className="flex items-center gap-2">
        <MButton
          onClick={() => {
            setDraft(filters);
            setFilterOpen(true);
          }}
          className="flex-1"
        >
          <Filter size={14} aria-hidden />
          Filters
          {activeFilterCount > 0 && <span className="tabular-nums">{activeFilterCount}</span>}
        </MButton>
        <MButton onClick={() => setSortOpen(true)} aria-label="Sort products">
          <ArrowUpDown size={14} aria-hidden />
          Sort
        </MButton>
        <MButton
          onClick={() => {
            haptic(6);
            void load(0, false);
          }}
          disabled={!online}
          aria-label="Refresh products"
        >
          <RefreshCw size={14} aria-hidden />
        </MButton>
      </div>
      {config.sticky_filters && (
        <MSegmented
          ariaLabel="Product status"
          value={filters.status}
          onChange={(v) => setFilters({ ...filters, status: v })}
          options={[
            { value: "all", label: "All" },
            { value: "active", label: "Live" },
            { value: "hidden", label: "Hidden" },
            { value: "featured", label: "Featured" },
            { value: "sale", label: "On sale" },
            { value: "low", label: "Low" },
            { value: "out", label: "Out" },
          ]}
        />
      )}
      <MActiveFilters chips={chips} onClearAll={() => setFilters(CLEARED_FILTERS)} />
    </div>
  );

  return (
    <MobileAdminShell
      title="Products"
      eyebrow={rows ? `${total} total` : "Catalogue"}
      activeNav="products"
      config={config}
      sticky={sticky}
      onRefresh={() => load(0, false)}
      actions={<MobileCreateMenu module="products" />}
      fab={canWrite ? { to: "/admin/products/new", label: "Add product" } : undefined}
    >
      <MOfflineNotice online={online} />
      {rows === null ? (
        <MCardSkeleton />
      ) : rows.length === 0 ? (
        <MEmpty
          title="No products match these filters"
          hint={
            activeFilterCount > 0 || query
              ? "Try clearing the search or filters to widen the results."
              : "Add your first product to start selling."
          }
          actionLabel={activeFilterCount > 0 || query ? "Clear filters" : undefined}
          onAction={
            activeFilterCount > 0 || query
              ? () => {
                  setRawQuery("");
                  setFilters(CLEARED_FILTERS);
                }
              : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((p) => {
            const open = expanded === p.id;
            const low = p.totalStock > 0 && p.totalStock <= 5;
            const out = p.totalStock <= 0;
            return (
              <li
                key={p.id}
                className={`rounded-[var(--radius-lg)] border border-border/70 bg-card shadow-[var(--shadow-soft-sm)] ${LIST_ITEM_CV} ${cardPad(config.card_density)}`}
              >
                <div className="flex gap-3">
                  {p.thumbnail ? (
                    <img
                      src={p.thumbnail}
                      alt={p.name}
                      loading="lazy"
                      decoding="async"
                      className={`${thumbSize(config.thumbnail_size)} aspect-square shrink-0 rounded-[var(--radius-md)] border border-border/70 bg-muted object-cover`}
                    />
                  ) : (
                    <div
                      aria-hidden
                      className={`${thumbSize(config.thumbnail_size)} aspect-square shrink-0 rounded-[var(--radius-md)] bg-muted`}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link
                        to="/admin/products/$id"
                        params={{ id: p.id }}
                        className="truncate text-sm font-semibold underline-offset-4 hover:underline"
                      >
                        {p.name}
                      </Link>
                      <span className="shrink-0 text-sm font-semibold tabular-nums">
                        {formatBDT(p.price_bdt)}
                      </span>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {p.category || "Uncategorised"}
                      {p.sku ? ` · ${p.sku}` : ""}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {p.compare_at_price_bdt && p.discountPct ? (
                        <>
                          <span className="line-through">{formatBDT(p.compare_at_price_bdt)}</span>{" "}
                          · −{p.discountPct}%{" · "}
                        </>
                      ) : null}
                      {p.variant_count} variant{p.variant_count === 1 ? "" : "s"} · {p.totalStock}{" "}
                      in stock
                    </p>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  <MBadge tone={p.active ? "strong" : "muted"} style={config.badge_style}>
                    {p.active ? "Live" : "Hidden"}
                  </MBadge>
                  {p.featured && (
                    <MBadge tone="neutral" style={config.badge_style}>
                      Featured
                    </MBadge>
                  )}
                  {p.saleStatus !== "none" && (
                    <MBadge tone="neutral" style={config.badge_style}>
                      Sale {p.saleStatus}
                    </MBadge>
                  )}
                  {out && (
                    <MBadge tone="strong" style={config.badge_style}>
                      <ShieldAlert size={10} aria-hidden /> Out of stock
                    </MBadge>
                  )}
                  {low && (
                    <MBadge tone="neutral" style={config.badge_style}>
                      Low stock
                    </MBadge>
                  )}
                  {!p.seo_ready && (
                    <MBadge tone="muted" style={config.badge_style}>
                      SEO todo
                    </MBadge>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border/60 pt-3">
                  <Link
                    to="/admin/products/$id"
                    params={{ id: p.id }}
                    aria-label={`Edit ${p.name}`}
                    className="grid min-h-11 place-items-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Pencil size={16} aria-hidden />
                  </Link>
                  <button
                    onClick={() => shareProduct(p)}
                    aria-label={`Share ${p.name}`}
                    className="grid min-h-11 place-items-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Share2 size={16} aria-hidden />
                  </button>
                  <button
                    onClick={() => setExpanded(open ? null : p.id)}
                    aria-expanded={open}
                    aria-label={open ? "Hide details" : "Show details"}
                    className="grid min-h-11 place-items-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <ChevronDown
                      size={16}
                      aria-hidden
                      className={`transition-transform ${open ? "rotate-180" : ""}`}
                    />
                  </button>
                </div>

                {open && (
                  <div className="mt-3 space-y-3 border-t border-border/60 pt-3 text-xs">
                    <dl className="grid grid-cols-2 gap-2">
                      <div>
                        <dt className="text-[10px] tracking-[0.08em] text-muted-foreground">
                          Images
                        </dt>
                        <dd className="tabular-nums">{p.image_count}</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] tracking-[0.08em] text-muted-foreground">
                          Visibility
                        </dt>
                        <dd>{p.active ? "Storefront" : "Hidden"}</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] tracking-[0.08em] text-muted-foreground">SEO</dt>
                        <dd>{p.seo_ready ? "Complete" : "Incomplete"}</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] tracking-[0.08em] text-muted-foreground">
                          Updated
                        </dt>
                        <dd>
                          {new Date(p.updated_at).toLocaleDateString("en-GB", {
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                          })}
                        </dd>
                      </div>
                    </dl>
                    {p.variants.length > 0 && (
                      <div>
                        <p className="pb-1 text-[10px] tracking-[0.08em] text-muted-foreground">
                          Variants
                        </p>
                        <ul className="divide-y divide-border/60 overflow-hidden rounded-[var(--radius-md)] border border-border/70">
                          {p.variants.map((v: any, i: number) => (
                            <li key={i} className="flex items-center justify-between px-2 py-1.5">
                              <span className="truncate">
                                {[v.size, v.color].filter(Boolean).join(" / ") || "Default"}
                                {v.sku ? ` · ${v.sku}` : ""}
                              </span>
                              <span className="tabular-nums">{v.stock ?? 0}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <Link
                      to="/product/$slug"
                      params={{ slug: p.slug }}
                      className="inline-flex min-h-11 items-center rounded-full border border-border/70 bg-card px-4 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      View on storefront
                    </Link>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {rows !== null && (
        <MInfiniteSentinel
          disabled={!hasMore || loadingMore}
          onHit={() => void load(cursor, true)}
        />
      )}
      {loadingMore && <MCardSkeleton rows={2} />}

      <MSheet
        open={sortOpen}
        onClose={() => setSortOpen(false)}
        title="Sort"
        animate={config.animations}
      >
        <div className="space-y-2">
          {[
            { v: "newest", l: "Newest first" },
            { v: "name", l: "Name A–Z" },
            { v: "price_asc", l: "Price low → high" },
            { v: "price_desc", l: "Price high → low" },
            { v: "stock_asc", l: "Lowest stock first" },
          ].map((o) => (
            <MButton
              key={o.v}
              variant={sort === o.v ? "solid" : "ghost"}
              className="w-full"
              onClick={() => {
                setSort(o.v as typeof sort);
                setSortOpen(false);
              }}
            >
              {o.l}
            </MButton>
          ))}
        </div>
      </MSheet>

      <MSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Filters"
        animate={config.animations}
        footer={
          <div className="flex gap-2">
            <MButton
              className="flex-1"
              onClick={() => {
                const cleared: Filters = {
                  category: "all",
                  status: "all",
                  min_price: "",
                  max_price: "",
                };
                setDraft(cleared);
                setFilters(cleared);
                setFilterOpen(false);
              }}
            >
              Clear all
            </MButton>
            <MButton
              variant="solid"
              className="flex-1"
              onClick={() => {
                setFilters(draft);
                setFilterOpen(false);
              }}
            >
              Apply
            </MButton>
          </div>
        }
      >
        <div className="space-y-4">
          <MField label="Category">
            <MSelect
              value={draft.category}
              onChange={(v) => setDraft({ ...draft, category: v })}
              options={[
                { value: "all", label: "All categories" },
                ...categories.map((c) => ({ value: c, label: c })),
              ]}
            />
          </MField>
          <MField label="Status">
            <MSelect
              value={draft.status}
              onChange={(v) => setDraft({ ...draft, status: v })}
              options={[
                { value: "all", label: "Any status" },
                { value: "active", label: "Live" },
                { value: "hidden", label: "Hidden" },
                { value: "featured", label: "Featured" },
                { value: "sale", label: "On sale" },
                { value: "low", label: "Low stock" },
                { value: "out", label: "Out of stock" },
              ]}
            />
          </MField>
          <div className="grid grid-cols-2 gap-3">
            <MField label="Min price">
              <MInput
                type="number"
                inputMode="numeric"
                value={draft.min_price}
                onChange={(e) => setDraft({ ...draft, min_price: e.target.value })}
              />
            </MField>
            <MField label="Max price">
              <MInput
                type="number"
                inputMode="numeric"
                value={draft.max_price}
                onChange={(e) => setDraft({ ...draft, max_price: e.target.value })}
              />
            </MField>
          </div>
        </div>
      </MSheet>
    </MobileAdminShell>
  );
}
