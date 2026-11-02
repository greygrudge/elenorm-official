/**
 * Create and download database backups; restore from a previous snapshot.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { csvCell, csvRows } from "@/lib/csv";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import JSZip from "jszip";
import { toast } from "sonner";
import {
  Download,
  FileJson,
  FileCode2,
  HardDrive,
  Upload,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import {
  exportAllDataJson,
  exportAllDataSql,
  exportSchemaSql,
  exportStorageManifest,
  restorePreview,
  restoreApply,
  listBackupTables,
} from "@/lib/backup.functions";
import { adminListOrders, adminListProducts } from "@/lib/admin.functions";
import { adminListCustomers } from "@/lib/customers.functions";
import { adminListNewsletter } from "@/lib/newsletter.functions";
import { adminListReviews } from "@/lib/reviews.functions";

export const Route = createFileRoute("/_authenticated/admin/backups")({
  head: () => ({
    meta: [{ title: "Backup Center — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: BackupsPage,
  errorComponent: adminErrorComponent("backups"),
  notFoundComponent: AdminNotFound,
});

type Tab = "exports" | "export" | "storage" | "migrate" | "restore";

async function sha256Hex(input: string): Promise<string> {
  const buf = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function BackupsPage() {
  const [tab, setTab] = useState<Tab>("exports");
  return (
    <AdminShell>
      <div className="p-4 md:p-8 max-w-6xl">
        <AdminPageHeader
          className="mb-6"
          eyebrow="Operations"
          title="Backup Center"
          description="Export, restore, and migrate your entire ELENORM installation."
        />

        <div className="mb-6 flex flex-wrap gap-2 border-b border-border">
          {(
            [
              ["exports", "Data Exports"],
              ["export", "Full Backup"],
              ["storage", "Storage & Media"],
              ["migrate", "Migrate to my Supabase"],
              ["restore", "Restore"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`border-b-2 px-3 py-2 text-xs uppercase tracking-[0.14em] ${
                tab === id
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "exports" && <DataExportsTab />}
        {tab === "export" && <ExportTab />}
        {tab === "storage" && <StorageTab />}
        {tab === "migrate" && <MigrateTab />}
        {tab === "restore" && <RestoreTab />}
      </div>
    </AdminShell>
  );
}

// ============ Data Exports (CSV, per-collection) ============

function DataExportsTab() {
  const fetchOrders = useServerFn(adminListOrders);
  const fetchProducts = useServerFn(adminListProducts);
  const fetchCustomers = useServerFn(adminListCustomers);
  const fetchNewsletter = useServerFn(adminListNewsletter);
  const fetchReviews = useServerFn(adminListReviews);
  const [busy, setBusy] = useState<string | null>(null);

  function csvOf(rows: (string | number | null | undefined)[][]) {
    return csvRows(rows);
  }
  function download(name: string, csv: string) {
    downloadBlob(new Blob([csv], { type: "text/csv" }), `elenorm-${name}-${dateStamp()}.csv`);
  }

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    try {
      await fn();
      toast.success(`${key} exported`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(null);
    }
  }

  const items: { key: string; label: string; desc: string; action: () => Promise<void> }[] = [
    {
      key: "Orders",
      label: "Orders",
      desc: "Every order with customer, area, status, and totals.",
      action: async () => {
        const orders = await fetchOrders();
        const head = [
          "order_number",
          "date",
          "customer",
          "email",
          "phone",
          "area",
          "status",
          "payment_method",
          "payment_status",
          "items",
          "total_bdt",
        ];
        const rows = (orders as any[]).map((o) => [
          o.order_number,
          new Date(o.created_at).toISOString(),
          o.customer_name,
          o.email ?? "",
          o.phone ?? "",
          o.area,
          o.status,
          o.payment_method ?? "cod",
          o.payment_status ?? "pending",
          o.item_count,
          o.total_bdt,
        ]);
        download("orders", csvOf([head, ...rows]));
      },
    },
    {
      key: "Products",
      label: "Products",
      desc: "Catalog with pricing, stock, and flags.",
      action: async () => {
        const products = await fetchProducts();
        const head = [
          "id",
          "slug",
          "name",
          "category",
          "price_bdt",
          "compare_at_price_bdt",
          "active",
          "featured",
          "total_stock",
        ];
        const rows = (products as any[]).map((p) => [
          p.id,
          p.slug,
          p.name,
          p.category ?? "",
          p.price_bdt,
          p.compare_at_price_bdt ?? "",
          p.active,
          p.featured,
          p.totalStock,
        ]);
        download("products", csvOf([head, ...rows]));
      },
    },
    {
      key: "Customers",
      label: "Customers",
      desc: "Distinct customers with lifetime value and last order date.",
      action: async () => {
        const customers = await fetchCustomers();
        const head = ["email", "name", "phone", "orders", "total_spent_bdt", "last_order_at"];
        const rows = (customers as any[]).map((c) => [
          c.email ?? "",
          c.name ?? "",
          c.phone ?? "",
          c.order_count ?? c.orders ?? 0,
          c.total_spent_bdt ?? c.lifetime_value_bdt ?? 0,
          c.last_order_at ?? "",
        ]);
        download("customers", csvOf([head, ...rows]));
      },
    },
    {
      key: "Reviews",
      label: "Reviews",
      desc: "All reviews across moderation states.",
      action: async () => {
        const list = await fetchReviews({ data: { status: "all" } });
        const head = ["product", "rating", "status", "customer", "email", "body", "created_at"];
        const rows = (list as any[]).map((r) => [
          r.products?.name ?? "",
          r.rating,
          r.status,
          r.customer_name,
          r.customer_email,
          r.body,
          r.created_at,
        ]);
        download("reviews", csvOf([head, ...rows]));
      },
    },
    {
      key: "Newsletter",
      label: "Newsletter",
      desc: "Subscribed email addresses with source and date.",
      action: async () => {
        const list = await fetchNewsletter();
        const head = ["email", "source", "created_at"];
        const rows = (list as any[]).map((n) => [n.email, n.source ?? "", n.created_at]);
        download("newsletter", csvOf([head, ...rows]));
      },
    },
  ];

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Download a single collection as CSV. For a full-database snapshot, use the{" "}
        <strong>Full Backup</strong> tab.
      </p>
      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {items.map((it) => (
          <div key={it.key} className="border border-border p-4">
            <p className="text-sm font-medium">{it.label}</p>
            <p className="mt-1 text-xs text-muted-foreground">{it.desc}</p>
            <button
              onClick={() => run(it.key, it.action)}
              disabled={busy !== null}
              className="mt-3 inline-flex items-center gap-1.5 border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.14em] hover:bg-neutral-50 disabled:opacity-50"
            >
              {busy === it.key ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Download size={12} />
              )}
              {busy === it.key ? "Exporting…" : "Download CSV"}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ============ Export tab ============

function ExportTab() {
  const runJson = useServerFn(exportAllDataJson);
  const runSql = useServerFn(exportAllDataSql);
  const [busy, setBusy] = useState<null | "json" | "sql" | "zip">(null);
  const [lastStats, setLastStats] = useState<{ table: string; rows: number }[] | null>(null);
  const [hash, setHash] = useState<string | null>(null);

  async function doJson() {
    setBusy("json");
    try {
      const { payload_json, stats } = await runJson();
      setLastStats(stats);
      setHash(await sha256Hex(payload_json));
      downloadBlob(
        new Blob([payload_json], { type: "application/json" }),
        `elenorm-data-${dateStamp()}.json`,
      );
      toast.success(`Exported ${stats.length} tables`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(null);
    }
  }

  async function doSql() {
    setBusy("sql");
    try {
      const { sql, stats } = await runSql();
      setLastStats(stats);
      setHash(await sha256Hex(sql));
      downloadBlob(new Blob([sql], { type: "application/sql" }), `elenorm-data-${dateStamp()}.sql`);
      toast.success(`SQL dump generated (${stats.reduce((s, x) => s + x.rows, 0)} rows)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(null);
    }
  }

  async function doZip() {
    setBusy("zip");
    try {
      const { payload_json, stats } = await runJson();
      const envelope = JSON.parse(payload_json) as {
        exported_at: string;
        data: Record<string, Record<string, unknown>[]>;
      };
      const zip = new JSZip();
      zip.file("elenorm-data.json", payload_json);
      for (const [table, rows] of Object.entries(envelope.data)) {
        zip.file(`tables/${table}.json`, JSON.stringify(rows, null, 2));
        zip.file(`tables/${table}.csv`, toCsv(rows));
      }
      const totalRows = stats.reduce((s, x) => s + Math.max(0, x.rows), 0);
      const hashHex = await sha256Hex(payload_json);
      zip.file(
        "README.md",
        `# ELENORM backup — ${envelope.exported_at}\n\n- ${stats.length} tables\n- ${totalRows} total rows\n- SHA-256 (elenorm-data.json): ${hashHex}\n\nSee docs/BACKUP.md and docs/SELF_HOSTING.md in the repo for restore instructions.\n`,
      );
      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      downloadBlob(blob, `elenorm-backup-${dateStamp()}.zip`);
      setLastStats(stats);
      setHash(hashHex);
      toast.success("Backup ZIP ready");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "ZIP failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <ExportCard
          icon={<FileJson size={18} />}
          title="Full backup ZIP"
          desc="Every table as JSON + CSV, plus README with SHA-256. Recommended."
          disabled={busy !== null}
          onClick={doZip}
          loading={busy === "zip"}
        />
        <ExportCard
          icon={<FileJson size={18} />}
          title="JSON only"
          desc="Single .json with every table. Fast, machine-readable."
          disabled={busy !== null}
          onClick={doJson}
          loading={busy === "json"}
        />
        <ExportCard
          icon={<FileCode2 size={18} />}
          title="SQL data dump"
          desc="INSERT statements. Apply with: psql <db-url> < file.sql"
          disabled={busy !== null}
          onClick={doSql}
          loading={busy === "sql"}
        />
      </div>

      {lastStats && (
        <section className="border border-border">
          <header className="border-b border-border bg-neutral-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
            Last export
          </header>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 p-4 text-xs md:grid-cols-3">
            {lastStats.map((s) => (
              <div key={s.table} className="flex justify-between border-b border-neutral-100 py-1">
                <span className="font-mono text-muted-foreground">{s.table}</span>
                <span className={s.rows < 0 ? "text-red-600" : ""}>
                  {s.rows < 0 ? "error" : `${s.rows} rows`}
                </span>
              </div>
            ))}
          </div>
          {hash && (
            <div className="border-t border-border bg-neutral-50 px-4 py-2 font-mono text-[10px] text-muted-foreground">
              SHA-256: {hash}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

// ============ Storage tab ============

function StorageTab() {
  const run = useServerFn(exportStorageManifest);
  const [busy, setBusy] = useState(false);
  const [manifest, setManifest] = useState<Awaited<
    ReturnType<typeof exportStorageManifest>
  > | null>(null);

  async function generate() {
    setBusy(true);
    try {
      const m = await run();
      setManifest(m);
      toast.success(`${m.total_files} files across ${Object.keys(m.buckets).length} buckets`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Manifest failed");
    } finally {
      setBusy(false);
    }
  }

  async function downloadZip() {
    if (!manifest) return;
    setBusy(true);
    try {
      const zip = new JSZip();
      let done = 0;
      for (const [bucket, files] of Object.entries(manifest.buckets)) {
        for (const f of files) {
          if (!f.signed_url) continue;
          try {
            const res = await fetch(f.signed_url);
            if (!res.ok) continue;
            const blob = await res.blob();
            zip.file(`${bucket}/${f.path}`, blob);
            done += 1;
          } catch {
            /* skip individual file failures */
          }
        }
      }
      zip.file("manifest.json", JSON.stringify(manifest, null, 2));
      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      downloadBlob(blob, `elenorm-media-${dateStamp()}.zip`);
      toast.success(`Downloaded ${done} files`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Download failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm">
            <HardDrive size={16} /> Storage buckets: product-images, review-images, custom-designs
          </div>
          <div className="flex gap-2">
            <button
              onClick={generate}
              disabled={busy}
              className="border border-border px-3 py-1.5 text-[11px] uppercase tracking-[0.14em] hover:bg-neutral-50 disabled:opacity-50"
            >
              {busy && !manifest ? "Generating…" : "Generate manifest"}
            </button>
            <button
              onClick={downloadZip}
              disabled={busy || !manifest}
              className="border border-foreground bg-foreground px-3 py-1.5 text-[11px] uppercase tracking-[0.14em] text-background hover:bg-neutral-800 disabled:opacity-50"
            >
              <Download size={12} className="mr-1 inline" />
              Download ZIP
            </button>
          </div>
        </div>
      </div>

      {manifest && (
        <div className="space-y-3">
          {Object.entries(manifest.buckets).map(([bucket, files]) => (
            <details key={bucket} className="border border-border">
              <summary className="cursor-pointer border-b border-border bg-neutral-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
                {bucket} — {files.length} files
              </summary>
              <div className="max-h-64 overflow-y-auto p-3 text-[11px]">
                {files.map((f) => (
                  <div
                    key={f.path}
                    className="flex justify-between border-b border-neutral-100 py-1 font-mono"
                  >
                    <a
                      href={f.signed_url}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate underline"
                    >
                      {f.path}
                    </a>
                    <span className="ml-2 shrink-0 text-muted-foreground">
                      {f.size ? `${Math.round(f.size / 1024)} KB` : "—"}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

// ============ Migrate tab ============

function MigrateTab() {
  const runSchema = useServerFn(exportSchemaSql);
  const [instructions, setInstructions] = useState<string[] | null>(null);

  useEffect(() => {
    runSchema()
      .then((r) => setInstructions(r.instructions))
      .catch(() => setInstructions(["Failed to load instructions"]));
  }, [runSchema]);

  return (
    <div className="space-y-6">
      <div className="border border-amber-400 bg-amber-50 p-4 text-sm">
        <div className="flex items-start gap-2">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-700" />
          <div>
            <p className="font-semibold text-amber-900">
              Migration is a one-way, out-of-Lovable operation.
            </p>
            <p className="mt-1 text-amber-800">
              This page prepares the artifacts. The switch itself happens when you deploy the
              exported code with your own Supabase env vars — see{" "}
              <code className="rounded bg-white px-1">docs/SELF_HOSTING.md</code> in your repo.
            </p>
          </div>
        </div>
      </div>

      <section className="border border-border">
        <header className="border-b border-border bg-neutral-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
          Step-by-step runbook
        </header>
        <ol className="space-y-3 p-4 text-sm">
          {(instructions ?? []).map((line, i) => (
            <li key={i} className="flex gap-3">
              <span className="w-6 shrink-0 text-right font-mono text-muted-foreground">
                {i + 1}.
              </span>
              <span>{line}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="border border-border">
        <header className="border-b border-border bg-neutral-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
          Env vars for your Supabase
        </header>
        <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-relaxed">
          {`# Paste into your hosting provider's env (Vercel / Netlify / Fly / Docker / etc.)
VITE_SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
VITE_SUPABASE_PROJECT_ID=YOUR-PROJECT-REF
SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
SUPABASE_SECRET_KEY=sb_secret_...
# Optional (only if using AI Studio):
LOVABLE_API_KEY=<or GEMINI_API_KEY / OPENAI_API_KEY / GROQ_API_KEY / OPENROUTER_API_KEY>
# Optional (Pathao / push / email — copy from your provider accounts):
PATHAO_CLIENT_ID=...
PATHAO_CLIENT_SECRET=...
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:you@example.com
RESEND_API_KEY=...
`}
        </pre>
      </section>
    </div>
  );
}

// ============ Restore tab ============

function RestoreTab() {
  const preview = useServerFn(restorePreview);
  const apply = useServerFn(restoreApply);
  const [file, setFile] = useState<File | null>(null);
  const [payloadJson, setPayloadJson] = useState<string | null>(null);
  const [diff, setDiff] = useState<Awaited<ReturnType<typeof restorePreview>>["diff"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<Awaited<ReturnType<typeof restoreApply>>["results"] | null>(
    null,
  );
  const inputRef = useRef<HTMLInputElement>(null);

  async function onFile(f: File) {
    setFile(f);
    setDiff(null);
    setResult(null);
    setBusy(true);
    try {
      let text: string;
      if (f.name.endsWith(".zip")) {
        const zip = await JSZip.loadAsync(f);
        const master = zip.file("elenorm-data.json");
        if (!master) throw new Error("ZIP missing elenorm-data.json");
        text = await master.async("string");
      } else {
        text = await f.text();
      }
      // Support both a raw dump ({tableName: [...]}) and a full envelope ({data: {...}})
      const parsed = JSON.parse(text) as unknown;
      const envelope =
        parsed && typeof parsed === "object" && "data" in (parsed as Record<string, unknown>)
          ? (parsed as { data: unknown })
          : { data: parsed };
      const normalized = JSON.stringify(envelope);
      setPayloadJson(normalized);
      const p = await preview({ data: { payload_json: normalized } });
      setDiff(p.diff);
      setSelected(new Set(p.diff.filter((d) => d.incoming > 0).map((d) => d.table)));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Parse failed");
      setPayloadJson(null);
    } finally {
      setBusy(false);
    }
  }

  async function doApply() {
    if (!payloadJson || confirm !== "REPLACE-DATA") return;
    setBusy(true);
    try {
      const r = await apply({
        data: { payload_json: payloadJson, tables: [...selected], confirm: "REPLACE-DATA" },
      });
      setResult(r.results);
      const errs = r.results.filter((x) => x.status === "error").length;
      if (errs) toast.error(`Restore finished with ${errs} table error(s)`);
      else toast.success("Restore complete");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Restore failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border border-red-400 bg-red-50 p-4 text-sm">
        <div className="flex items-start gap-2">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-700" />
          <div>
            <p className="font-semibold text-red-900">
              Restore replaces data in the selected tables.
            </p>
            <p className="mt-1 text-red-800">
              Export a full backup first. Auth users, storage files, and RLS policies are NOT
              touched by restore — only row data.
            </p>
          </div>
        </div>
      </div>

      <div className="border border-border p-4">
        <input
          ref={inputRef}
          type="file"
          accept=".json,.zip"
          onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
          className="hidden"
        />
        <button
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="flex items-center gap-2 border border-border px-4 py-2 text-[11px] uppercase tracking-[0.14em] hover:bg-neutral-50 disabled:opacity-50"
        >
          <Upload size={14} /> Choose backup (.zip or .json)
        </button>
        {file && <p className="mt-2 text-xs text-muted-foreground">{file.name}</p>}
      </div>

      {busy && !diff && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 size={14} className="animate-spin" /> Parsing…
        </div>
      )}

      {diff && (
        <section className="border border-border">
          <header className="border-b border-border bg-neutral-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
            Diff preview — select tables to restore
          </header>
          <div className="max-h-96 overflow-y-auto p-4 text-xs">
            <table className="w-full">
              <thead className="text-muted-foreground">
                <tr className="border-b border-border">
                  <th className="py-1 text-left">Restore</th>
                  <th className="py-1 text-left">Table</th>
                  <th className="py-1 text-right">Existing</th>
                  <th className="py-1 text-right">Incoming</th>
                  <th className="py-1 text-right">Delta</th>
                </tr>
              </thead>
              <tbody>
                {diff.map((d) => (
                  <tr key={d.table} className="border-b border-neutral-100">
                    <td className="py-1">
                      <input
                        type="checkbox"
                        checked={selected.has(d.table)}
                        onChange={(e) => {
                          const next = new Set(selected);
                          if (e.target.checked) next.add(d.table);
                          else next.delete(d.table);
                          setSelected(next);
                        }}
                      />
                    </td>
                    <td className="py-1 font-mono">{d.table}</td>
                    <td className="py-1 text-right">{d.existing}</td>
                    <td className="py-1 text-right">{d.incoming}</td>
                    <td
                      className={`py-1 text-right ${d.delta > 0 ? "text-green-700" : d.delta < 0 ? "text-red-700" : ""}`}
                    >
                      {d.delta > 0 ? `+${d.delta}` : d.delta}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-3 border-t border-border p-4">
            <label className="block text-xs">
              Type <code className="bg-neutral-100 px-1 font-mono">REPLACE-DATA</code> to enable
              Apply:
            </label>
            <input
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="w-64 border border-border px-2 py-1 font-mono text-xs"
              placeholder="REPLACE-DATA"
            />
            <button
              onClick={doApply}
              disabled={busy || confirm !== "REPLACE-DATA" || selected.size === 0}
              className="border border-red-700 bg-red-700 px-4 py-2 text-[11px] uppercase tracking-[0.14em] text-white hover:bg-red-800 disabled:opacity-50"
            >
              {busy ? "Applying…" : `Apply restore (${selected.size} tables)`}
            </button>
          </div>
        </section>
      )}

      {result && (
        <section className="border border-border">
          <header className="border-b border-border bg-neutral-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
            Restore result
          </header>
          <div className="p-4 text-xs">
            {result.map((r) => (
              <div key={r.table} className="flex justify-between border-b border-neutral-100 py-1">
                <span className="font-mono">{r.table}</span>
                <span className={r.status === "ok" ? "text-green-700" : "text-red-700"}>
                  {r.status === "ok" ? `✓ ${r.rows} rows` : `✗ ${r.error}`}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// ============ helpers ============

function ExportCard({
  icon,
  title,
  desc,
  onClick,
  disabled,
  loading,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
  onClick: () => void;
  disabled: boolean;
  loading: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex flex-col items-start gap-2 border border-border p-4 text-left hover:bg-neutral-50 disabled:opacity-50"
    >
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em]">
        {icon} {title}
      </div>
      <p className="text-xs text-muted-foreground">{desc}</p>
      <span className="mt-1 inline-flex items-center gap-1 border border-border bg-neutral-50 px-2 py-1 text-[10px] uppercase tracking-[0.14em]">
        {loading ? <Loader2 size={11} className="animate-spin" /> : <Download size={11} />}
        {loading ? "Working…" : "Download"}
      </span>
    </button>
  );
}

function dateStamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
}

function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  return [cols.map(csvCell).join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n");
}

// unused import guard
void listBackupTables;
