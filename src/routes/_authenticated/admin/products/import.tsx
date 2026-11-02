/**
 * Bulk import products from a CSV file.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { importProductsCsv, exportProductsCsv } from "@/lib/admin.functions";
import { ArrowLeft, Upload, Download, Play } from "lucide-react";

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
  const importFn = useServerFn(importProductsCsv);
  const exportFn = useServerFn(exportProductsCsv);
  const [csv, setCsv] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<Row[] | null>(null);
  const [summary, setSummary] = useState<{
    created: number;
    updated: number;
    errors: number;
  } | null>(null);
  const [lastMode, setLastMode] = useState<"preview" | "commit" | null>(null);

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
    </AdminShell>
  );
}
