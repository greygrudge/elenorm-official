/**
 * All products list with filters. Bulk actions, quick edit.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link, useRouterState, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useRef, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { settingsQueryOptions } from "@/lib/settings";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { AdminShell } from "@/components/admin-shell";
import { useMobileAdminActive } from "@/hooks/use-mobile-admin";
import { MobileProducts } from "@/components/admin/mobile/mobile-products";
import { AdminPageHeader } from "@/components/patterns/admin";
import { AdminConfirmDialog } from "@/components/patterns/admin/AdminConfirmDialog";
import { MobileAdminSwitch } from "@/components/admin/mobile/mobile-admin-switch";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminListProducts,
  adminDeleteProduct,
  adminBulkUpdateProducts,
  adminBulkApplyDiscount,
  adminQuickUpdateProductStock,
  adminQuickUpdateProductPrice,
  exportProductsCsv,
} from "@/lib/admin.functions";
import { formatBDT } from "@/lib/format";
import { useStorefrontUrl } from "@/lib/admin-host";
import {
  Plus,
  Pencil,
  Trash2,
  Download,
  Upload,
  Sparkles,
  Eye,
  EyeOff,
  Star,
  StarOff,
  ExternalLink,
  RefreshCw,
  Check,
  X,
  Percent,
} from "lucide-react";

const PAGE_SIZE = 20;

export const Route = createFileRoute("/_authenticated/admin/products/")({
  head: () => ({
    meta: [{ title: "Products — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: ProductsRoute,
  errorComponent: adminErrorComponent("products"),
  notFoundComponent: AdminNotFound,
});

/**
 * Layout switch: the Mobile Admin Experience v2 (feature-flagged, off by
 * default) replaces the desktop table on phones.
 */
function ProductsRoute() {
  const { active, resolving, config } = useMobileAdminActive();
  if (resolving) return null;
  return active ? <MobileProducts config={config} /> : <ProductsPage />;
}

const PRODUCT_PRESET_CHIPS = [
  { id: "all", label: "All Products" },
  { id: "low", label: "Low Stock (≤10)" },
  { id: "out", label: "Out of Stock (0)" },
  { id: "active", label: "Active" },
  { id: "hidden", label: "Hidden" },
  { id: "featured", label: "Featured" },
  { id: "sale", label: "On Sale" },
  { id: "ip_review", label: "IP Review" },
] as const;

function ProductsPage() {
  const navigate = useNavigate();
  const storefrontRoot = useStorefrontUrl().replace(/\/$/, "");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchObj = useRouterState({
    select: (s) => (s.location.search as Record<string, string | undefined>) ?? {},
  });
  const list = useServerFn(adminListProducts);
  const del = useServerFn(adminDeleteProduct);
  const bulk = useServerFn(adminBulkUpdateProducts);
  const bulkDiscount = useServerFn(adminBulkApplyDiscount);
  const quickStock = useServerFn(adminQuickUpdateProductStock);
  const quickPrice = useServerFn(adminQuickUpdateProductPrice);
  const exportFn = useServerFn(exportProductsCsv);
  const settingsQ = useQuery(settingsQueryOptions);
  const lowStockThreshold = Number(settingsQ.data?.store?.low_stock_threshold ?? 5);

  const [items, setItems] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState(searchObj.q ?? "");
  const [status, setStatus] = useState<
    "all" | "active" | "hidden" | "low" | "out" | "featured" | "sale" | "ip_review"
  >((searchObj.status as any) || "all");
  const [category, setCategory] = useState("all");
  const [sortKey, setSortKey] = useState<
    "newest" | "price_asc" | "price_desc" | "stock_asc" | "name"
  >("newest");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [editingPriceId, setEditingPriceId] = useState<string | null>(null);
  const [editingPriceVal, setEditingPriceVal] = useState<string>("");

  const [confirmDelete, setConfirmDelete] = useState<{ id: string; name: string } | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [discountPct, setDiscountPct] = useState(15);
  const [discountStartsAt, setDiscountStartsAt] = useState("");
  const [discountEndsAt, setDiscountEndsAt] = useState("");
  const [confirmClearDiscounts, setConfirmClearDiscounts] = useState(false);
  const [restorePriceOnClear, setRestorePriceOnClear] = useState(true);
  const [focusedIndex, setFocusedIndex] = useState(-1);

  useEffect(() => {
    if (searchObj.status) {
      setStatus(searchObj.status as any);
    }
  }, [searchObj.status]);

  async function handleQuickStock(p: any, delta: number) {
    const prevStock = p.totalStock;
    const newStock = Math.max(0, prevStock + delta);
    // Optimistic UI update
    setItems((prev) =>
      (prev ?? []).map((item) => (item.id === p.id ? { ...item, totalStock: newStock } : item)),
    );
    try {
      await quickStock({ data: { productId: p.id, delta } });
      toast.success(`${p.name} stock: ${newStock}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Stock update failed");
      refresh();
    }
  }

  async function handleToggleActive(p: any) {
    const nextActive = !p.active;
    // Optimistic UI update
    setItems((prev) =>
      (prev ?? []).map((item) => (item.id === p.id ? { ...item, active: nextActive } : item)),
    );
    try {
      await bulk({ data: { ids: [p.id], patch: { active: nextActive } } });
      toast.success(`${p.name} is now ${nextActive ? "Active" : "Hidden"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Status update failed");
      refresh();
    }
  }

  async function handleCommitPrice(p: any) {
    const num = Number(editingPriceVal);
    if (!Number.isFinite(num) || num < 0) {
      setEditingPriceId(null);
      return;
    }
    // Optimistic update
    setItems((prev) =>
      (prev ?? []).map((item) => (item.id === p.id ? { ...item, price_bdt: num } : item)),
    );
    setEditingPriceId(null);
    try {
      await quickPrice({ data: { productId: p.id, price_bdt: num } });
      toast.success(`${p.name} price: ${formatBDT(num)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Price update failed");
      refresh();
    }
  }

  function refresh() {
    list()
      .then((rows) => {
        setItems(rows);
        setSelected(new Set());
      })
      .catch((e) => toast.error(e.message));
  }
  useEffect(refresh, []);

  async function performDelete(id: string) {
    setBusy(true);
    try {
      await del({ data: { id } });
      toast.success("Product deleted");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
      setConfirmDelete(null);
    }
  }

  async function handleBulk(patch: { active?: boolean; featured?: boolean }, label: string) {
    const ids = [...selected];
    if (!ids.length) return;
    setBusy(true);
    try {
      const res = await bulk({ data: { ids, patch } });
      toast.success(`${label} · ${res.updated} product${res.updated === 1 ? "" : "s"}`);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bulk update failed");
    } finally {
      setBusy(false);
    }
  }

  async function performBulkApplyDiscount(e: React.FormEvent) {
    e.preventDefault();
    const ids = [...selected];
    if (!ids.length) return;
    setBusy(true);
    try {
      const res = await bulkDiscount({
        data: {
          ids,
          mode: "apply",
          discount_percent: Number(discountPct),
          sale_starts_at: discountStartsAt.trim()
            ? new Date(discountStartsAt).toISOString()
            : null,
          sale_ends_at: discountEndsAt.trim() ? new Date(discountEndsAt).toISOString() : null,
        },
      });
      toast.success(
        `Applied ${discountPct}% discount to ${res.updated} product${res.updated === 1 ? "" : "s"}`,
      );
      setDiscountModalOpen(false);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to apply discount");
    } finally {
      setBusy(false);
    }
  }

  async function performBulkClearDiscount() {
    const ids = [...selected];
    if (!ids.length) return;
    setBusy(true);
    try {
      const res = await bulkDiscount({
        data: {
          ids,
          mode: "clear",
          restore_original_price: restorePriceOnClear,
        },
      });
      toast.success(
        `Cleared discounts on ${res.updated} product${res.updated === 1 ? "" : "s"}`,
      );
      setConfirmClearDiscounts(false);
      refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to clear discounts");
    } finally {
      setBusy(false);
    }
  }

  async function performBulkDelete() {
    const ids = [...selected];
    if (!ids.length) return;
    setBusy(true);
    let ok = 0;
    for (const id of ids) {
      try {
        await del({ data: { id } });
        ok++;
      } catch {
        /* keep going, report at the end */
      }
    }
    setBusy(false);
    setConfirmBulkDelete(false);
    if (ok === ids.length) toast.success(`Deleted ${ok} product${ok === 1 ? "" : "s"}`);
    else toast.error(`Deleted ${ok} of ${ids.length} — some failed`);
    refresh();
  }

  async function handleExport() {
    try {
      const res = await exportFn();
      const blob = new Blob([res.csv], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `elenorm-products-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success(`Exported ${res.count} product${res.count === 1 ? "" : "s"}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    }
  }

  const categories = useMemo(
    () =>
      [...new Set((items ?? []).map((p) => (p.category ?? "").trim()).filter(Boolean))].sort(
        (a, b) => a.localeCompare(b),
      ),
    [items],
  );

  const stats = useMemo(() => {
    const rows = items ?? [];
    return {
      total: rows.length,
      active: rows.filter((p) => p.active).length,
      hidden: rows.filter((p) => !p.active).length,
      out: rows.filter((p) => p.totalStock === 0).length,
      low: rows.filter((p) => p.totalStock > 0 && p.totalStock <= lowStockThreshold).length,
      onSale: rows.filter((p) => p.saleStatus === "active").length,
      units: rows.reduce((s, p) => s + p.totalStock, 0),
      value: rows.reduce((s, p) => s + p.totalStock * p.price_bdt, 0),
    };
  }, [items, lowStockThreshold]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let rows = (items ?? []).filter((p) => {
      if (q && !`${p.name} ${p.slug} ${p.category ?? ""}`.toLowerCase().includes(q)) return false;
      if (category !== "all" && (p.category ?? "").trim() !== category) return false;
      if (status === "active" && !p.active) return false;
      if (status === "hidden" && p.active) return false;
      if (status === "out" && p.totalStock !== 0) return false;
      if (status === "low" && (p.totalStock === 0 || p.totalStock > lowStockThreshold)) return false;
      if (status === "featured" && !p.featured) return false;
      if (status === "sale" && p.saleStatus !== "active") return false;
      if (status === "ip_review" && !p.ip_review_needed) return false;
      return true;
    });
    rows = [...rows];
    switch (sortKey) {
      case "price_asc":
        rows.sort((a, b) => a.price_bdt - b.price_bdt);
        break;
      case "price_desc":
        rows.sort((a, b) => b.price_bdt - a.price_bdt);
        break;
      case "stock_asc":
        rows.sort((a, b) => a.totalStock - b.totalStock);
        break;
      case "name":
        rows.sort((a, b) => a.name.localeCompare(b.name));
        break;
      default:
        break;
    }
    return rows;
  }, [items, query, status, category, sortKey]);

  useEffect(() => {
    setPage(1);
  }, [query, status, category, sortKey]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const pageIds = paged.map((p) => p.id);
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function togglePage() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPageSelected) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;

      if (e.key === "/" && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (isInput) return;

      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        navigate({ to: "/admin/products/new" });
        return;
      }

      if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        refresh();
        return;
      }

      if (e.key === "j" || e.key === "J" || e.key === "ArrowDown") {
        e.preventDefault();
        setFocusedIndex((prev) => (paged.length ? Math.min(paged.length - 1, prev + 1) : -1));
        return;
      }

      if (e.key === "k" || e.key === "K" || e.key === "ArrowUp") {
        e.preventDefault();
        setFocusedIndex((prev) => (paged.length ? Math.max(0, prev - 1) : -1));
        return;
      }

      if (e.key === " " && focusedIndex >= 0 && focusedIndex < paged.length) {
        e.preventDefault();
        toggleOne(paged[focusedIndex].id);
        return;
      }

      if ((e.key === "e" || e.key === "E") && focusedIndex >= 0 && focusedIndex < paged.length) {
        e.preventDefault();
        navigate({ to: "/admin/products/$id", params: { id: paged[focusedIndex].id } });
        return;
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paged, focusedIndex, navigate]);

  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AdminPageHeader eyebrow="Catalog" title="Products" actions={<MobileAdminSwitch />} />
        <div className="flex flex-wrap gap-2">
          <button
            onClick={refresh}
            title="Refresh list [R]"
            className="inline-flex min-h-[38px] items-center gap-2 border border-border bg-white px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <RefreshCw size={12} /> Refresh
          </button>
          <Link
            to="/admin/products/quality"
            className="inline-flex min-h-[38px] items-center gap-2 border border-border bg-white px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            Data Quality
          </Link>
          <button
            onClick={handleExport}
            className="inline-flex min-h-[38px] items-center gap-2 border border-border bg-white px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <Download size={12} /> Export CSV
          </button>
          <Link
            to="/admin/products/import"
            className="inline-flex min-h-[38px] items-center gap-2 border border-border bg-white px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <Upload size={12} /> Import CSV
          </Link>
          <Link
            to="/admin/products/from-images"
            className="inline-flex min-h-[38px] items-center gap-2 border border-border bg-white px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <Sparkles size={12} /> AI from images
          </Link>
          <Link
            to="/admin/products/new"
            title="Create new product [N]"
            className="inline-flex min-h-[38px] sm:min-h-[40px] items-center justify-center bg-black text-white hover:bg-neutral-800 px-3 py-2 sm:px-4 sm:py-2 text-[11px] sm:text-xs uppercase tracking-[0.12em] font-medium transition-colors shrink-0"
          >
            <Plus size={14} className="mr-1.5" /> New Product{" "}
            <span className="ml-1 text-[10px] opacity-70 hidden sm:inline">[N]</span>
          </Link>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Products" value={String(stats.total)} onClick={() => setStatus("all")} />
        <Kpi label="Active" value={String(stats.active)} onClick={() => setStatus("active")} />
        <Kpi label="Hidden" value={String(stats.hidden)} onClick={() => setStatus("hidden")} />
        <Kpi label="Low stock" value={String(stats.low)} onClick={() => setStatus("low")} />
        <Kpi label="Out of stock" value={String(stats.out)} onClick={() => setStatus("out")} />
        <Kpi
          label="Stock value"
          value={formatBDT(stats.value)}
          hint={`${stats.units.toLocaleString()} units`}
        />
      </div>

      {/* 1-Tap Preset Filter Chips */}
      <div className="mt-4 flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap text-xs uppercase tracking-[0.12em]">
        {PRODUCT_PRESET_CHIPS.map((chip) => {
          const active = status === chip.id;
          return (
            <button
              key={chip.id}
              onClick={() => setStatus(chip.id as any)}
              className={`border px-3 py-1.5 transition-colors shrink-0 whitespace-nowrap ${
                active
                  ? "border-foreground bg-foreground text-background font-medium"
                  : "border-border bg-white text-muted-foreground hover:border-foreground hover:text-foreground"
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-60">
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, slug, category… (Press / to focus)"
            className="w-full min-h-[38px] border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
          />
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 border border-border bg-neutral-100 px-1.5 py-0.5 text-[10px] uppercase font-mono text-muted-foreground pointer-events-none hidden sm:inline-block">
            /
          </span>
        </div>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as any)}
          className="min-h-[38px] border border-border bg-white px-3 py-2 text-sm"
        >
          <option value="all">All</option>
          <option value="active">Active</option>
          <option value="hidden">Hidden</option>
          <option value="featured">Featured</option>
          <option value="sale">On sale</option>
          <option value="low">Low stock (≤10)</option>
          <option value="out">Out of stock</option>
        </select>
        {categories.length > 0 && (
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="min-h-[38px] border border-border bg-white px-3 py-2 text-sm"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}

        <select
          value={sortKey}
          onChange={(e) => setSortKey(e.target.value as any)}
          className="min-h-[38px] border border-border bg-white px-3 py-2 text-sm"
        >
          <option value="newest">Newest</option>
          <option value="name">Name A→Z</option>
          <option value="price_asc">Price ↑</option>
          <option value="price_desc">Price ↓</option>
          <option value="stock_asc">Stock ↑</option>
        </select>
      </div>

      {selected.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border border-foreground bg-white px-3 py-2">
          <span className="text-xs uppercase tracking-[0.15em]">{selected.size} selected</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <BulkBtn disabled={busy} onClick={() => handleBulk({ active: true }, "Activated")}>
              <Eye size={12} /> Activate
            </BulkBtn>
            <BulkBtn disabled={busy} onClick={() => handleBulk({ active: false }, "Hidden")}>
              <EyeOff size={12} /> Hide
            </BulkBtn>
            <BulkBtn disabled={busy} onClick={() => handleBulk({ featured: true }, "Featured")}>
              <Star size={12} /> Feature
            </BulkBtn>
            <BulkBtn disabled={busy} onClick={() => handleBulk({ featured: false }, "Unfeatured")}>
              <StarOff size={12} /> Unfeature
            </BulkBtn>
            <BulkBtn disabled={busy} onClick={() => setDiscountModalOpen(true)}>
              <Percent size={12} /> Set Discount %
            </BulkBtn>
            <BulkBtn disabled={busy} onClick={() => setConfirmClearDiscounts(true)}>
              Clear Discounts
            </BulkBtn>
            <BulkBtn disabled={busy} onClick={() => setConfirmBulkDelete(true)}>
              <Trash2 size={12} /> Delete
            </BulkBtn>
            <BulkBtn disabled={busy} onClick={() => setSelected(new Set())}>
              Clear
            </BulkBtn>
          </div>
        </div>
      )}

      <div className="mt-6 border border-border animate-fade-in">
        {items === null ? (
          <div className="divide-y divide-border" aria-busy="true" aria-live="polite">
            <span className="sr-only">Loading products…</span>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton-shimmer flex items-center gap-3 p-3">
                <div className="h-16 w-12 shrink-0 bg-neutral-200" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-1/3 bg-neutral-200" />
                  <div className="h-2 w-1/5 bg-neutral-100" />
                </div>
                <div className="h-3 w-16 bg-neutral-200" />
                <div className="h-3 w-14 bg-neutral-200" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">No products match.</p>
        ) : (
          <div className="scroll-smooth-list scrollbar-sleek overflow-x-auto max-h-[70vh] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-[1] border-b border-border bg-neutral-50 text-left text-xs uppercase tracking-[0.1em] text-muted-foreground shadow-[0_1px_0_0_var(--border)]">
                <tr>
                  <th className="p-3 w-9">
                    <input
                      type="checkbox"
                      aria-label="Select all on page"
                      checked={allPageSelected}
                      onChange={togglePage}
                      className="h-3.5 w-3.5 accent-black"
                    />
                  </th>
                  <SortableTh
                    label="Product"
                    active={sortKey === "name"}
                    onClick={() => setSortKey("name")}
                  />
                  <SortableTh
                    label="Price"
                    active={sortKey === "price_asc" || sortKey === "price_desc"}
                    dir={
                      sortKey === "price_asc"
                        ? "asc"
                        : sortKey === "price_desc"
                          ? "desc"
                          : undefined
                    }
                    onClick={() => setSortKey(sortKey === "price_asc" ? "price_desc" : "price_asc")}
                  />
                  <th className="p-3">Sale</th>
                  <SortableTh
                    label="Stock"
                    active={sortKey === "stock_asc"}
                    dir={sortKey === "stock_asc" ? "asc" : undefined}
                    onClick={() => setSortKey("stock_asc")}
                  />
                  <th className="p-3">Status</th>
                  <th className="p-3"></th>
                </tr>
              </thead>

              <tbody>
                {paged.map((p, rowIndex) => (
                  <tr
                    key={p.id}
                    style={{ "--mo-i": rowIndex } as CSSProperties}
                    className={`motion-row motion-row-hover border-b border-border last:border-0 hover:bg-neutral-50 transition-colors ${
                      selected.has(p.id) ? "bg-neutral-50" : ""
                    } ${focusedIndex === rowIndex ? "ring-2 ring-inset ring-foreground" : ""}`}
                  >
                    <td className="p-3 align-middle">
                      <label className="flex items-center justify-center min-h-[38px] min-w-[38px] cursor-pointer">
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name}`}
                          checked={selected.has(p.id)}
                          onChange={() => toggleOne(p.id)}
                          className="h-4 w-4 accent-black cursor-pointer"
                        />
                      </label>
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-3">
                        <div className="h-16 w-12 flex-shrink-0 border border-border bg-white flex items-center justify-center overflow-hidden">
                          {p.thumbnail && (
                            <img
                              src={p.thumbnail}
                              alt=""
                              loading="lazy"
                              className="max-h-full max-w-full object-contain"
                            />
                          )}
                        </div>
                        <div className="min-w-0 max-w-[220px]">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate font-medium">{p.name}</p>
                            {p.ip_review_needed && (
                              <span className="shrink-0 border border-foreground bg-white px-1 py-0.5 text-[9px] uppercase tracking-[0.1em] text-foreground">
                                IP Review
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-muted-foreground">/{p.slug}</p>
                        </div>
                      </div>
                    </td>
                    <td className="p-3">
                      {editingPriceId === p.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            value={editingPriceVal}
                            onChange={(e) => setEditingPriceVal(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleCommitPrice(p);
                              if (e.key === "Escape") setEditingPriceId(null);
                            }}
                            autoFocus
                            className="w-20 border border-foreground bg-white px-1.5 py-0.5 text-xs font-mono focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleCommitPrice(p)}
                            className="h-6 w-6 border border-border bg-foreground text-background grid place-items-center hover:opacity-90"
                            title="Save price"
                          >
                            <Check size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPriceId(null)}
                            className="h-6 w-6 border border-border bg-white text-muted-foreground grid place-items-center hover:text-foreground"
                            title="Cancel"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ) : (
                        <div
                          onClick={() => {
                            setEditingPriceId(p.id);
                            setEditingPriceVal(String(p.price_bdt));
                          }}
                          className="group flex items-center gap-1.5 cursor-pointer hover:underline"
                          title="Click to quick-edit price"
                        >
                          <span className="font-medium tabular-nums">{formatBDT(p.price_bdt)}</span>
                          {p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt && (
                            <span className="text-xs text-muted-foreground line-through">
                              {formatBDT(p.compare_at_price_bdt)}
                            </span>
                          )}
                          <Pencil
                            size={10}
                            className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity"
                          />
                        </div>
                      )}
                    </td>
                    <td className="p-3">
                      {p.saleStatus === "none" ? (
                        <span className="text-xs text-muted-foreground">—</span>
                      ) : (
                        <span
                          className={`inline-block px-2 py-0.5 text-xs uppercase tracking-[0.1em] ${
                            p.saleStatus === "active"
                              ? "bg-foreground text-background"
                              : "border border-border text-muted-foreground"
                          }`}
                        >
                          {p.saleStatus}
                          {p.discountPct ? ` · ${p.discountPct}%` : ""}
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          title="Decrease stock (-1)"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickStock(p, -1);
                          }}
                          className="h-7 w-7 border border-border bg-white text-xs font-mono grid place-items-center hover:bg-neutral-100 disabled:opacity-30 touch-manipulation"
                          disabled={p.totalStock <= 0}
                        >
                          -
                        </button>
                        <span className="min-w-7 text-center tabular-nums font-semibold text-xs">
                          {p.totalStock}
                        </span>
                        <button
                          type="button"
                          title="Increase stock (+1)"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickStock(p, 1);
                          }}
                          className="h-7 w-7 border border-border bg-white text-xs font-mono grid place-items-center hover:bg-neutral-100 touch-manipulation"
                        >
                          +
                        </button>
                        {p.totalStock === 0 && (
                          <span className="border border-border bg-white px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                            out
                          </span>
                        )}
                        {p.totalStock > 0 && p.totalStock <= lowStockThreshold && (
                          <span className="border border-foreground bg-foreground px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em] text-background">
                            low
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(p)}
                        title={`Click to ${p.active ? "hide" : "activate"}`}
                        className={`inline-block min-h-[32px] border px-2.5 py-1 text-xs uppercase tracking-[0.1em] transition-colors cursor-pointer ${
                          p.active
                            ? "border-foreground bg-white text-foreground hover:bg-neutral-100"
                            : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {p.active ? "Active" : "Hidden"}
                      </button>
                      {p.featured && (
                        <span className="ml-1.5 inline-block border border-foreground bg-foreground px-2 py-0.5 text-xs uppercase tracking-[0.1em] text-background">
                          Featured
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Link
                          to="/admin/products/$id"
                          params={{ id: p.id }}
                          className="inline-flex h-9 items-center gap-1.5 border border-border bg-white px-2.5 text-xs uppercase tracking-[0.12em] hover:bg-neutral-100"
                        >
                          <Pencil size={12} /> Edit
                        </Link>
                        <a
                          href={`${storefrontRoot}/product/${p.slug}`}
                          target="_blank"
                          rel="noreferrer"
                          title="View on storefront"
                          aria-label={`View ${p.name} on storefront`}
                          className="inline-flex h-9 w-9 items-center justify-center border border-border bg-white text-muted-foreground hover:border-foreground hover:text-foreground"
                        >
                          <ExternalLink size={13} />
                        </a>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete({ id: p.id, name: p.name })}
                          title="Delete product"
                          aria-label={`Delete ${p.name}`}
                          className="inline-flex h-9 w-9 items-center justify-center border border-border bg-white text-muted-foreground hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pageCount > 1 && (
        <div className="mt-4 flex items-center justify-between text-xs uppercase tracking-[0.15em]">
          <span className="text-muted-foreground">
            Page {safePage} of {pageCount} · {filtered.length} items
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => setPage(Math.max(1, safePage - 1))}
              disabled={safePage === 1}
              className="border border-border px-3 py-1.5 hover:bg-neutral-100 disabled:opacity-40"
            >
              Prev
            </button>
            <button
              onClick={() => setPage(Math.min(pageCount, safePage + 1))}
              disabled={safePage === pageCount}
              className="border border-border px-3 py-1.5 hover:bg-neutral-100 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      <AdminConfirmDialog
        open={!!confirmDelete}
        title="Delete Product"
        description={
          confirmDelete
            ? `Are you sure you want to permanently delete "${confirmDelete.name}"? This will remove its images and variants from the catalog.`
            : ""
        }
        confirmLabel="Delete Product"
        destructive
        busy={busy}
        onConfirm={() => confirmDelete && performDelete(confirmDelete.id)}
        onCancel={() => setConfirmDelete(null)}
      />

      <AdminConfirmDialog
        open={confirmBulkDelete}
        title={`Delete ${selected.size} Products`}
        description={`Are you sure you want to permanently delete the ${selected.size} selected products? This action cannot be undone.`}
        confirmLabel="Delete Selected"
        destructive
        busy={busy}
        onConfirm={performBulkDelete}
        onCancel={() => setConfirmBulkDelete(false)}
      />

      {discountModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="bulk-discount-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md border border-foreground bg-white p-6">
            <div className="flex items-start justify-between gap-4 border-b border-border pb-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                  Central Discount Manager
                </p>
                <h2 id="bulk-discount-title" className="mt-1 text-base font-medium">
                  Set Discount for {selected.size} Product{selected.size === 1 ? "" : "s"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDiscountModalOpen(false)}
                aria-label="Close discount modal"
                className="inline-flex h-8 w-8 items-center justify-center border border-border text-foreground hover:bg-neutral-100"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={performBulkApplyDiscount} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="bulk-discount-pct"
                  className="block text-[11px] uppercase tracking-[0.15em] text-muted-foreground"
                >
                  Discount percentage (1–90%)
                </label>
                <input
                  id="bulk-discount-pct"
                  type="number"
                  min={1}
                  max={90}
                  required
                  value={discountPct}
                  onChange={(e) => setDiscountPct(Number(e.target.value))}
                  className="mt-1.5 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Computes sale price from each product&apos;s base price without compounding.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="bulk-sale-start"
                    className="block text-[11px] uppercase tracking-[0.15em] text-muted-foreground"
                  >
                    Starts at (optional)
                  </label>
                  <input
                    id="bulk-sale-start"
                    type="datetime-local"
                    value={discountStartsAt}
                    onChange={(e) => setDiscountStartsAt(e.target.value)}
                    className="mt-1.5 w-full border border-border bg-white px-2.5 py-2 text-xs focus:border-foreground focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="bulk-sale-end"
                    className="block text-[11px] uppercase tracking-[0.15em] text-muted-foreground"
                  >
                    Ends at (recommended)
                  </label>
                  <input
                    id="bulk-sale-end"
                    type="datetime-local"
                    value={discountEndsAt}
                    onChange={(e) => setDiscountEndsAt(e.target.value)}
                    className="mt-1.5 w-full border border-border bg-white px-2.5 py-2 text-xs focus:border-foreground focus:outline-none"
                  />
                </div>
              </div>
              {!discountEndsAt.trim() && (
                <p className="border border-border bg-neutral-50 px-3 py-2 text-xs text-foreground">
                  Open-ended discounts can look misleading to customers. Set an end date whenever
                  possible.
                </p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setDiscountModalOpen(false)}
                  className="border border-border bg-white px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90 disabled:opacity-50"
                >
                  {busy ? "Applying…" : "Apply Discount"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmClearDiscounts && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-discount-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
        >
          <div className="w-full max-w-md border border-foreground bg-white p-6">
            <h2 id="clear-discount-title" className="text-base font-medium">
              Clear discounts on {selected.size} product{selected.size === 1 ? "" : "s"}?
            </h2>
            <p className="mt-2 text-xs text-muted-foreground">
              Removes compare-at pricing and sale schedule windows from the selected products.
            </p>
            <label className="mt-4 flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={restorePriceOnClear}
                onChange={(e) => setRestorePriceOnClear(e.target.checked)}
                className="h-4 w-4 accent-black"
              />
              Restore selling price to the original compare-at price where applicable
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmClearDiscounts(false)}
                className="border border-border bg-white px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={performBulkClearDiscount}
                className="border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90 disabled:opacity-50"
              >
                {busy ? "Clearing…" : "Clear Discounts"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

function SortableTh({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir?: "asc" | "desc";
  onClick: () => void;
}) {
  return (
    <th className="p-0">
      <button
        type="button"
        onClick={onClick}
        className={`flex w-full items-center gap-1 p-3 text-left uppercase tracking-[0.1em] transition-colors hover:text-foreground ${active ? "text-foreground" : ""}`}
      >
        {label}
        <span aria-hidden className="text-[9px]">
          {active ? (dir === "desc" ? "▼" : "▲") : "↕"}
        </span>
      </button>
    </th>
  );
}

function Kpi({
  label,
  value,
  hint,
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      {...(onClick ? { type: "button" as const, onClick } : {})}
      className={`flex h-full flex-col justify-start border border-border bg-white p-3 text-left ${onClick ? "transition-colors hover:border-foreground hover:bg-neutral-50" : ""}`}
    >
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-medium">{value}</p>
      {hint && (
        <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{hint}</p>
      )}
    </Tag>
  );
}

function BulkBtn({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex min-h-[38px] items-center gap-1.5 border border-border bg-white px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40"
    >
      {children}
    </button>
  );
}
