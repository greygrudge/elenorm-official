/**
 * Bulk import products from a CSV file.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { importProductsCsv, exportProductsCsv, adminUpsertProduct } from "@/lib/admin.functions";
import { adminFirecrawlExtractProduct } from "@/lib/firecrawl.functions";
import type { ExtractedProductDraft } from "@/lib/firecrawl.server";
import { ArrowLeft, Upload, Download, Play, Globe, Loader2, Check, X } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/products/import")({
  head: () => ({
    meta: [{ title: "Import Products — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: ImportPage,
  errorComponent: adminErrorComponent("product import"),
  notFoundComponent: AdminNotFound,
});

type Row = {
  line: number;
  slug: string;
  action: "create" | "update" | "skip" | "error";
  message?: string;
};

function ImportPage() {
  const navigate = useNavigate();
  const importFn = useServerFn(importProductsCsv);
  const exportFn = useServerFn(exportProductsCsv);
  const extractUrlFn = useServerFn(adminFirecrawlExtractProduct);
  const upsertProductFn = useServerFn(adminUpsertProduct);

  const [mode, setMode] = useState<"csv" | "url">("csv");
  const [csv, setCsv] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Row[] | null>(null);
  const [summary, setSummary] = useState<{
    created: number;
    updated: number;
    errors: number;
  } | null>(null);
  const [lastMode, setLastMode] = useState<"preview" | "commit" | null>(null);

  const [sourceUrl, setSourceUrl] = useState("");
  const [extractBusy, setExtractBusy] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draft, setDraft] = useState<ExtractedProductDraft | null>(null);
  const [publishNow, setPublishNow] = useState(false);

  async function handleExtractUrl(e: React.FormEvent) {
    e.preventDefault();
    if (!sourceUrl.trim()) {
      toast.error("Enter a product URL first");
      return;
    }
    setExtractBusy(true);
    setDraft(null);
    try {
      const res = await extractUrlFn({ data: { url: sourceUrl.trim() } });
      setDraft(res);
      toast.success("Product details extracted via Firecrawl");
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to extract product from URL");
    } finally {
      setExtractBusy(false);
    }
  }

  async function handleSaveDraft() {
    if (!draft) return;
    if (!draft.name.trim() || !draft.slug.trim()) {
      toast.error("Product name and slug are required");
      return;
    }
    if (draft.variants.length === 0) {
      toast.error("At least one variant is required");
      return;
    }
    setSavingDraft(true);
    try {
      const created = await upsertProductFn({
        data: {
          name: draft.name.trim(),
          slug: draft.slug.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
          description: draft.description.trim(),
          category: draft.category.trim() || null,
          seo_title: draft.seo_title.trim() || null,
          seo_description: draft.seo_description.trim() || null,
          price_bdt: Math.max(0, Math.round(draft.price_bdt)),
          compare_at_price_bdt: draft.compare_at_price_bdt ?? null,
          featured: false,
          active: publishNow,
          images: draft.images.slice(0, 5),
          variants: draft.variants,
        },
      });
      toast.success(publishNow ? "Product created & published" : "Draft product created");
      if (created?.id) {
        navigate({ to: "/admin/products/$id", params: { id: created.id } });
      }
    } catch (err: any) {
      toast.error(err?.message ?? "Failed to save product");
    } finally {
      setSavingDraft(false);
    }
  }

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) {
      toast.error("CSV over 2MB");
      return;
    }
    const text = await f.text();
    setCsv(text);
    setReport(null);
    setSummary(null);
    setLastMode(null);
  }

  async function run(dryRun: boolean) {
    if (!csv.trim()) {
      toast.error("Paste or upload a CSV first");
      return;
    }
    setBusy(true);
    try {
      const res = await importFn({ data: { csv, dryRun } });
      setReport(res.report as Row[]);
      setSummary({ created: res.created, updated: res.updated, errors: res.errors });
      setLastMode(dryRun ? "preview" : "commit");
      if (dryRun) toast.success(`Preview ready · ${res.report.length} rows`);
      else
        toast.success(
          `Import complete · ${res.created} created, ${res.updated} updated, ${res.errors} errors`,
        );
    } catch (e: any) {
      toast.error(e?.message ?? "Import failed");
    } finally {
      setBusy(false);
    }
  }

  async function downloadTemplate() {
    setBusy(true);
    try {
      const res = await exportFn();
      const blob = new Blob([res.csv], { type: "text/csv" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "elenorm-products-template.csv";
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e: any) {
      toast.error(e?.message ?? "Download failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminShell>
      <Link
        to="/admin/products"
        className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={12} /> Back to products
      </Link>
      <div className="mt-4">
        <AdminPageHeader
          eyebrow="Catalog"
          title="Import products"
          description={
            <>
              Slug is the upsert key. Rows with a matching slug update, otherwise create. Images
              must be already-hosted URLs (max 5, separated by <code> | </code>). Variants use{" "}
              <code>size:color:stock</code>, separated by <code> | </code>.
            </>
          }
          actions={
            <button
              onClick={downloadTemplate}
              disabled={busy}
              className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40"
            >
              <Download size={12} /> Download current catalog as template
            </button>
          }
        />
      </div>

      <div className="mt-6 flex gap-6 border-b border-border">
        <button
          type="button"
          onClick={() => setMode("csv")}
          className={`-mb-px border-b-2 pb-2.5 text-xs uppercase tracking-[0.15em] transition-colors ${
            mode === "csv"
              ? "border-foreground text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          CSV Bulk Import
        </button>
        <button
          type="button"
          onClick={() => setMode("url")}
          className={`-mb-px inline-flex items-center gap-1.5 border-b-2 pb-2.5 text-xs uppercase tracking-[0.15em] transition-colors ${
            mode === "url"
              ? "border-foreground text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Globe size={12} /> Import from URL (Firecrawl)
        </button>
      </div>

      {mode === "url" ? (
        <div className="mt-6 space-y-6">
          <form onSubmit={handleExtractUrl} className="space-y-3 border border-border p-4">
            <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Scrape Product Page
            </p>
            <p className="text-xs text-muted-foreground">
              Paste any product page URL. Firecrawl extracts the product title, description, price,
              sizes, SEO metadata, and images into an editable draft.
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://example.com/products/heavyweight-cotton-tee"
                aria-label="Product URL to scrape"
                className="flex-1 border border-border bg-background px-3 py-2 text-xs font-mono focus:border-foreground focus:outline-none"
              />
              <button
                type="submit"
                disabled={extractBusy || !sourceUrl.trim()}
                className="btn-elenorm inline-flex items-center justify-center gap-2 disabled:opacity-40"
              >
                {extractBusy ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Extracting…
                  </>
                ) : (
                  <>
                    <Globe size={13} /> Extract Product
                  </>
                )}
              </button>
            </div>
          </form>

          {draft && (
            <div className="space-y-5 border border-border p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    Extracted Draft
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground truncate max-w-md">
                    Source: {draft.sourceUrl}
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={publishNow}
                    onChange={(e) => setPublishNow(e.target.checked)}
                    className="h-4 w-4 accent-foreground"
                  />
                  Publish immediately
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    Product Name
                  </span>
                  <input
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                    className="w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    Slug
                  </span>
                  <input
                    value={draft.slug}
                    onChange={(e) => setDraft({ ...draft, slug: e.target.value })}
                    className="w-full border border-border bg-background px-3 py-2 font-mono text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    Price (BDT)
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={draft.price_bdt}
                    onChange={(e) =>
                      setDraft({ ...draft, price_bdt: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full border border-border bg-background px-3 py-2 text-sm tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    Category
                  </span>
                  <input
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="w-full border border-border bg-background px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  Description
                </span>
                <textarea
                  rows={4}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                  className="w-full border border-border bg-background px-3 py-2 text-sm"
                />
              </label>

              {draft.images.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    Images ({draft.images.length})
                  </p>
                  <div className="flex flex-wrap gap-3">
                    {draft.images.map((imgUrl, idx) => (
                      <div key={imgUrl} className="relative border border-border p-1">
                        <img src={imgUrl} alt="" className="h-20 w-16 object-cover bg-muted" />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              images: draft.images.filter((_, i) => i !== idx),
                            })
                          }
                          aria-label="Remove image"
                          className="absolute -right-2 -top-2 grid h-5 w-5 place-items-center border border-border bg-background text-foreground hover:bg-foreground hover:text-background"
                        >
                          <X size={10} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  Variants ({draft.variants.length})
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {draft.variants.map((v, i) => (
                    <div
                      key={`${v.size}-${i}`}
                      className="flex items-center justify-between border border-border px-3 py-2 text-xs"
                    >
                      <span>
                        <strong>{v.size}</strong>
                        {v.color ? ` · ${v.color}` : ""}
                      </span>
                      <span className="tabular-nums text-muted-foreground">Stock: {v.stock}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-muted"
                >
                  Discard
                </button>
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={savingDraft}
                  className="btn-elenorm inline-flex items-center gap-2 disabled:opacity-40"
                >
                  {savingDraft ? (
                    <>
                      <Loader2 size={13} className="animate-spin" /> Saving…
                    </>
                  ) : (
                    <>
                      <Check size={13} /> {publishNow ? "Create & Publish" : "Create Draft Product"}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
      <div className="mt-6 space-y-3">
        <label className="inline-flex cursor-pointer items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100">
          <Upload size={12} /> Choose CSV file
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={pickFile} />
        </label>
        <textarea
          value={csv}
          onChange={(e) => {
            setCsv(e.target.value);
            setReport(null);
            setSummary(null);
          }}
          placeholder="Paste CSV here, or use the file picker above."
          rows={12}
          className="w-full border border-border bg-white px-3 py-2 font-mono text-xs focus:border-foreground focus:outline-none"
        />
      </div>

      <div className="mt-4 flex gap-2">
        <button
          onClick={() => run(true)}
          disabled={busy || !csv.trim()}
          className="inline-flex items-center gap-2 border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40"
        >
          <Play size={12} /> Preview (dry run)
        </button>
        <button onClick={() => run(false)} disabled={busy || !csv.trim()} className="btn-elenorm">
          Commit import
        </button>
      </div>

      {summary && (
        <div className="mt-6 border border-border p-4 text-sm">
          <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
            {lastMode === "preview" ? "Preview" : "Result"}
          </p>
          <p className="mt-1">
            {summary.created} created · {summary.updated} updated · {summary.errors} errors
          </p>
        </div>
      )}

      {report && report.length > 0 && (
        <div className="mt-4 overflow-x-auto border border-border">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-neutral-50 text-left text-xs uppercase tracking-[0.1em] text-muted-foreground">
              <tr>
                <th className="p-3">Line</th>
                <th className="p-3">Slug</th>
                <th className="p-3">Action</th>
                <th className="p-3">Message</th>
              </tr>
            </thead>
            <tbody>
              {report.map((r) => (
                <tr key={`${r.line}-${r.slug}`} className="border-b border-border last:border-0">
                  <td className="p-3 tabular-nums">{r.line}</td>
                  <td className="p-3 font-mono text-xs">{r.slug || "—"}</td>
                  <td className="p-3">
                    <span
                      className={`inline-block border px-2 py-0.5 text-xs uppercase tracking-[0.1em] ${r.action === "error" ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground"}`}
                    >
                      {r.action}
                    </span>
                  </td>
                  <td className="p-3 text-xs text-muted-foreground">{r.message ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
        </>
      )}
    </AdminShell>
  );
}
