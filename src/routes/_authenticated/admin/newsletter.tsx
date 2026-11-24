/**
 * Newsletter subscribers list, export CSV, send broadcasts.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminEmptyState, AdminTableSkeleton } from "@/components/patterns/admin";
import { Mail } from "lucide-react";
import { adminListNewsletter, adminDeleteNewsletter } from "@/lib/newsletter.functions";
import { csvCell } from "@/lib/csv";

export const Route = createFileRoute("/_authenticated/admin/newsletter")({
  head: () => ({
    meta: [{ title: "Newsletter — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: NewsletterAdminPage,
  errorComponent: adminErrorComponent("newsletter"),
  notFoundComponent: AdminNotFound,
});

type Row = { id: string; email: string; source: string | null; created_at: string };

function NewsletterAdminPage() {
  const list = useServerFn(adminListNewsletter);
  const del = useServerFn(adminDeleteNewsletter);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      const data = await list();
      setRows(data as Row[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleDelete(id: string) {
    if (!confirm("Remove this subscriber?")) return;
    try {
      await del({ data: { id } });
      setRows((prev) => prev?.filter((r) => r.id !== id) ?? null);
      toast.success("Removed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  function exportCsv() {
    if (!rows) return;
    const header = "email,source,created_at\n";
    const body = rows
      .map((r) => [r.email, r.source ?? "", r.created_at].map(csvCell).join(","))
      .join("\n");
    const blob = new Blob([header + body], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `newsletter-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Marketing"
        title="Newsletter subscribers"
        description={
          rows ? `${rows.length} ${rows.length === 1 ? "subscriber" : "subscribers"}` : undefined
        }
        actions={
          rows && rows.length > 0 ? (
            <button
              type="button"
              onClick={exportCsv}
              className="border border-border px-3 py-2 text-[11px] uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              Export CSV
            </button>
          ) : null
        }
      />

      <div className="mt-8">
        {error ? (
          <p className="border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
            {error}
          </p>
        ) : !rows ? (
          <AdminTableSkeleton rows={6} columns={4} />
        ) : rows.length === 0 ? (
          <AdminEmptyState
            icon={<Mail size={28} strokeWidth={1.25} />}
            title="No subscribers yet"
            description="Once customers sign up for your newsletter, they'll appear here."
          />
        ) : (
          <div className="overflow-x-auto border border-border bg-white">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-neutral-50 text-left text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Signed up</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    className="border-b border-border last:border-0 hover:bg-neutral-50"
                  >
                    <td className="px-4 py-3">{r.email}</td>
                    <td className="px-4 py-3 text-muted-foreground">{r.source ?? "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {new Date(r.created_at).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(r.id)}
                        className="text-muted-foreground hover:text-foreground"
                        aria-label="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
