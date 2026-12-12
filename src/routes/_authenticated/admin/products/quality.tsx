/**
 * Read-only Admin Data Quality report (/admin/products/quality) with CSV export.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { Download, ArrowLeft, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminGetProductQualityReport,
  type ProductQualityRow,
  type QualityIssueCode,
} from "@/lib/product-quality.functions";

export const Route = createFileRoute("/_authenticated/admin/products/quality")({
  head: () => ({
    meta: [
      { title: "Product Data Quality — ELENORM Admin" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: ProductQualityPage,
  errorComponent: adminErrorComponent("product-quality"),
  notFoundComponent: AdminNotFound,
});

const ISSUE_LABELS: Record<QualityIssueCode, string> = {
  color_mismatch: "Colour Mismatch",
  out_of_stock: "Sold Out",
  missing_size_s_or_xxl: "Missing S / XXL",
  few_images: "< 2 Images",
  generic_name: "Generic Name",
  duplicate_name: "Duplicate Name",
  open_ended_discount: "Open-Ended Discount",
};

function ProductQualityPage() {
  const fetchReport = useServerFn(adminGetProductQualityReport);
  const [rows, setRows] = useState<ProductQualityRow[] | null>(null);
  const [filter, setFilter] = useState<QualityIssueCode | "all">("all");
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    try {
      const data = await fetchReport();
      setRows(data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load data quality report");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = useMemo(() => {
    const map: Record<QualityIssueCode, number> = {
      color_mismatch: 0,
      out_of_stock: 0,
      missing_size_s_or_xxl: 0,
      few_images: 0,
      generic_name: 0,
      duplicate_name: 0,
      open_ended_discount: 0,
    };
    for (const r of rows ?? []) {
      for (const issue of r.issues) map[issue] += 1;
    }
    return map;
  }, [rows]);

  const filtered = useMemo(() => {
    const list = rows ?? [];
    if (filter === "all") return list.filter((r) => r.issues.length > 0);
    return list.filter((r) => r.issues.includes(filter));
  }, [rows, filter]);

  function handleExportCsv() {
    const escape = (v: unknown) => {
      const s = String(v ?? "");
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = [
      "Name",
      "Slug",
      "Category",
      "Images",
      "Sizes In Stock",
      "Variant Colours",
      "Issues",
      "Details",
    ];
    const lines = [
      header.join(","),
      ...filtered.map((r) =>
        [
          escape(r.name),
          escape(r.slug),
          escape(r.category ?? ""),
          escape(r.imageCount),
          escape(r.sizesInStock.join(" ")),
          escape(r.variantColors.join(" ")),
          escape(r.issues.map((i) => ISSUE_LABELS[i]).join("; ")),
          escape(r.details.join(" | ")),
        ].join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `elenorm-data-quality-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AdminPageHeader
          eyebrow="Catalog Audit"
          title="Product Data Quality"
          description="Read-only hygiene report across active products: description vs variant colours, missing sizes, low photo count, naming, duplicates, and open-ended discounts."
        />
        <div className="flex flex-wrap gap-2">
          <Link
            to="/admin/products"
            className="inline-flex min-h-[40px] items-center gap-2 border border-neutral-300 bg-white px-3 py-2 text-xs uppercase tracking-[0.15em] text-black rounded-none hover:border-black"
          >
            <ArrowLeft size={13} aria-hidden="true" /> Products
          </Link>
          <button
            type="button"
            onClick={() => void load()}
            disabled={busy}
            className="inline-flex min-h-[40px] items-center gap-2 border border-neutral-300 bg-white px-3 py-2 text-xs uppercase tracking-[0.15em] text-black rounded-none hover:border-black disabled:opacity-50"
          >
            <RefreshCw size={13} aria-hidden="true" /> Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex min-h-[40px] items-center gap-2 border border-black bg-black px-4 py-2 text-xs uppercase tracking-[0.15em] text-white rounded-none hover:opacity-90 disabled:opacity-40"
          >
            <Download size={13} aria-hidden="true" /> Export CSV
          </button>
        </div>
      </div>

      {/* Summary & Issue Filter Bar */}
      <div className="mt-6 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setFilter("all")}
          className={`min-h-[38px] border px-3 py-1.5 text-xs uppercase tracking-[0.12em] rounded-none ${
            filter === "all"
              ? "border-black bg-black text-white"
              : "border-neutral-300 bg-white text-black hover:border-black"
          }`}
        >
          All Issues ({(rows ?? []).filter((r) => r.issues.length > 0).length})
        </button>
        {(Object.keys(ISSUE_LABELS) as QualityIssueCode[]).map((code) => (
          <button
            key={code}
            type="button"
            onClick={() => setFilter(code)}
            className={`min-h-[38px] border px-3 py-1.5 text-xs uppercase tracking-[0.12em] rounded-none ${
              filter === code
                ? "border-black bg-black text-white"
                : "border-neutral-300 bg-white text-black hover:border-black"
            }`}
          >
            {ISSUE_LABELS[code]} ({counts[code]})
          </button>
        ))}
      </div>

      {/* Report Table */}
      <div className="mt-6 overflow-x-auto border border-neutral-300 bg-white rounded-none">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-neutral-300 bg-neutral-100 uppercase tracking-[0.12em] text-neutral-700">
              <th className="px-4 py-3 font-medium">Product</th>
              <th className="px-4 py-3 font-medium">Sizes In Stock</th>
              <th className="px-4 py-3 font-medium">Colours</th>
              <th className="px-4 py-3 font-medium">Imgs</th>
              <th className="px-4 py-3 font-medium">Flags &amp; Details</th>
              <th className="px-4 py-3 font-medium text-right">Edit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200">
            {rows === null ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-600">
                  Running catalog scan...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-neutral-600">
                  No products flagged for this filter.
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id} className="hover:bg-neutral-50">
                  <td className="px-4 py-3 align-top">
                    <p className="font-medium text-black">{r.name}</p>
                    <p className="font-mono text-[11px] text-neutral-600">/{r.slug}</p>
                  </td>
                  <td className="px-4 py-3 align-top font-mono text-black">
                    {r.sizesInStock.length > 0 ? r.sizesInStock.join(" ") : "—"}
                  </td>
                  <td className="px-4 py-3 align-top text-neutral-800">
                    {r.variantColors.length > 0 ? r.variantColors.join(", ") : "—"}
                  </td>
                  <td className="px-4 py-3 align-top tabular-nums text-black">{r.imageCount}</td>
                  <td className="px-4 py-3 align-top">
                    <div className="flex flex-wrap gap-1 mb-1">
                      {r.issues.map((issue) => (
                        <span
                          key={issue}
                          className="border border-black bg-white px-1.5 py-0.5 text-[10px] uppercase tracking-[0.08em] text-black rounded-none"
                        >
                          {ISSUE_LABELS[issue]}
                        </span>
                      ))}
                    </div>
                    <ul className="space-y-0.5 text-[11px] text-neutral-700">
                      {r.details.map((d, idx) => (
                        <li key={idx}>• {d}</li>
                      ))}
                    </ul>
                  </td>
                  <td className="px-4 py-3 align-top text-right">
                    <Link
                      to="/admin/products/$id"
                      params={{ id: r.id }}
                      className="inline-flex min-h-[32px] items-center border border-neutral-300 px-2.5 py-1 text-[11px] uppercase tracking-[0.12em] text-black rounded-none hover:border-black"
                    >
                      Edit
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </AdminShell>
  );
}
