/**
 * All products list with filters. Bulk actions, quick edit.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { AdminShell } from "@/components/admin-shell";
import { useMobileAdminActive } from "@/hooks/use-mobile-admin";
import { MobileProducts } from "@/components/admin/mobile/mobile-products";
import { AdminPageHeader } from "@/components/patterns/admin";
import { MobileAdminSwitch } from "@/components/admin/mobile/mobile-admin-switch";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminListProducts,
  adminDeleteProduct,
  adminBulkUpdateProducts,
  exportProductsCsv,
} from "@/lib/admin.functions";
import { formatBDT } from "@/lib/format";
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

function ProductsPage() {
  const list = useServerFn(adminListProducts);
  const del = useServerFn(adminDeleteProduct);
  const bulk = useServerFn(adminBulkUpdateProducts);
  const exportFn = useServerFn(exportProductsCsv);
  const [items, setItems] = useState<any[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "hidden" | "low" | "out" | "featured" | "sale">("all");
  const [category, setCategory] = useState("all");
  const [sortKey, setSortKey] = useState<
    "newest" | "price_asc" | "price_desc" | "stock_asc" | "name"
  >("newest");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  function refresh() {
    list()
      .then((rows) => {
        setItems(rows);
        setSelected(new Set());
      })
      .catch((e) => toast.error(e.message));
  }
  useEffect(refresh, []);

  async function handleDelete(id: string) {
    if (!confirm("Delete this product? This cannot be undone.")) return;
    try {
      await del({ data: { id } });
      toast.success("Product deleted");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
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

  async function handleBulkDelete() {
    const ids = [...selected];
    if (!ids.length) return;
    if (!confirm(`Delete ${ids.length} product${ids.length === 1 ? "" : "s"}? This cannot be undone.`))
      return;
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
      low: rows.filter((p) => p.totalStock > 0 && p.totalStock <= 10).length,
      onSale: rows.filter((p) => p.saleStatus === "active").length,
      units: rows.reduce((s, p) => s + p.totalStock, 0),
      value: rows.reduce((s, p) => s + p.totalStock * p.price_bdt, 0),
    };
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let rows = (items ?? []).filter((p) => {
      if (q && !`${p.name} ${p.slug} ${p.category ?? ""}`.toLowerCase().includes(q)) return false;
      if (category !== "all" && (p.category ?? "").trim() !== category) return false;
      if (status === "active" && !p.active) return false;
      if (status === "hidden" && p.active) return false;
      if (status === "out" && p.totalStock !== 0) return false;
      if (status === "low" && (p.totalStock === 0 || p.totalStock > 10)) return false;
      if (status === "featured" && !p.featured) return false;
      if (status === "sale" && p.saleStatus !== "active") return false;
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


  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AdminPageHeader eyebrow="Catalog" title="Products" actions={<MobileAdminSwitch />} />
        <div className="flex flex-wrap gap-2">
          <button
            onClick={refresh}
            className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <RefreshCw size={12} /> Refresh
          </button>
          <button
            onClick={handleExport}
            className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <Download size={12} /> Export CSV
          </button>
          <Link
            to="/admin/products/import"
            className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <Upload size={12} /> Import CSV
          </Link>
          <Link
            to="/admin/products/from-images"
            className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            <Sparkles size={12} /> AI from images
          </Link>
          <Link to="/admin/products/new" className="btn-elenorm">
            <Plus size={14} className="mr-2" /> New Product
          </Link>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi label="Products" value={String(stats.total)} onClick={() => setStatus("all")} />
        <Kpi label="Active" value={String(stats.active)} onClick={() => setStatus("active")} />
        <Kpi label="Hidden" value={String(stats.hidden)} onClick={() => setStatus("hidden")} />
        <Kpi label="Low stock" value={String(stats.low)} onClick={() => setStatus("low")} />
        <Kpi label="Out of stock" value={String(stats.out)} onClick={() => setStatus("out")} />
        <Kpi label="Inventory value" value={formatBDT(stats.value)} hint={`${stats.units} units`} />
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, slug, category…"
          className="flex-1 min-w-60 border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
        />
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as any)}
          className="border border-border bg-white px-3 py-2 text-sm"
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
            className="border border-border bg-white px-3 py-2 text-sm"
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
          className="border border-border bg-white px-3 py-2 text-sm"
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
            <BulkBtn disabled={busy} onClick={handleBulkDelete}>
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
                  <SortableTh label="Product" active={sortKey === "name"} onClick={() => setSortKey("name")} />
                  <SortableTh
                    label="Price"
                    active={sortKey === "price_asc" || sortKey === "price_desc"}
                    dir={sortKey === "price_asc" ? "asc" : sortKey === "price_desc" ? "desc" : undefined}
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
                    className={`motion-row motion-row-hover border-b border-border last:border-0 hover:bg-neutral-50 ${selected.has(p.id) ? "bg-neutral-50" : ""}`}
                  >

                    <td className="p-3 align-middle">
                      <input
                        type="checkbox"
                        aria-label={`Select ${p.name}`}
                        checked={selected.has(p.id)}
                        onChange={() => toggleOne(p.id)}
                        className="h-3.5 w-3.5 accent-black"
                      />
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
                        <div>
                          <p className="font-medium">{p.name}</p>
                          <p className="text-xs text-muted-foreground">/{p.slug}</p>
                        </div>
                      </div>
                    </td>
                    <td className="p-3">
                      <div>
                        {formatBDT(p.price_bdt)}
                        {p.compare_at_price_bdt && p.compare_at_price_bdt > p.price_bdt && (
                          <span className="ml-2 text-xs text-muted-foreground line-through">
                            {formatBDT(p.compare_at_price_bdt)}
                          </span>
                        )}
                      </div>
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
                      <span
                        className={
                          p.totalStock === 0
                            ? "text-muted-foreground"
                            : p.totalStock <= 10
                              ? ""
                              : ""
                        }
                      >
                        {p.totalStock}
                      </span>
                      {p.totalStock === 0 && (
                        <span className="ml-2 text-xs uppercase tracking-[0.1em] text-muted-foreground">
                          out
                        </span>
                      )}
                      {p.totalStock > 0 && p.totalStock <= 10 && (
                        <span className="ml-2 text-xs uppercase tracking-[0.1em]">low</span>
                      )}
                    </td>
                    <td className="p-3">
                      <span
                        className={`inline-block border px-2 py-0.5 text-xs uppercase tracking-[0.1em] ${p.active ? "border-foreground" : "border-border text-muted-foreground"}`}
                      >
                        {p.active ? "Active" : "Hidden"}
                      </span>
                      {p.featured && (
                        <span className="ml-2 inline-block border border-foreground bg-foreground px-2 py-0.5 text-xs uppercase tracking-[0.1em] text-background">
                          Featured
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <Link
                        to="/admin/products/$id"
                        params={{ id: p.id }}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                      >
                        <Pencil size={12} /> Edit
                      </Link>
                      <a
                        href={`/product/${p.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        title="View on storefront"
                        className="ml-2 inline-flex items-center gap-1 px-2 py-1 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                      >
                        <ExternalLink size={12} /> View
                      </a>
                      <button
                        onClick={() => handleDelete(p.id)}
                        className="ml-2 inline-flex items-center gap-1 px-2 py-1 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                      >
                        <Trash2 size={12} /> Delete
                      </button>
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
      {hint && <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{hint}</p>}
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
      className="inline-flex items-center gap-1 border border-border bg-white px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40"
    >
      {children}
    </button>
  );
}
