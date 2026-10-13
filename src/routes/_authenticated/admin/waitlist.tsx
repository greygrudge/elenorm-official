/**
 * Back-in-stock waitlist admin console.
 *
 * Shows who is waiting for what, which entries are ready to be notified
 * (stock is back), and lets staff dispatch the notification batch on demand.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BellRing, Trash2, Send } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminEmptyState, AdminTableSkeleton } from "@/components/patterns/admin";
import {
  adminListBackInStock,
  adminDeleteBackInStock,
  adminRunBackInStockBatch,
  type BackInStockRow,
} from "@/lib/back-in-stock.functions";

export const Route = createFileRoute("/_authenticated/admin/waitlist")({
  head: () => ({
    meta: [
      { title: "Restock waitlist — Admin | ELENORM" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: WaitlistAdminPage,
  errorComponent: adminErrorComponent("Restock waitlist"),
  notFoundComponent: AdminNotFound,
});

type Filter = "pending" | "ready" | "notified" | "all";

function WaitlistAdminPage() {
  const list = useServerFn(adminListBackInStock);
  const del = useServerFn(adminDeleteBackInStock);
  const run = useServerFn(adminRunBackInStockBatch);

  const [rows, setRows] = useState<BackInStockRow[] | null>(null);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<Filter>("pending");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      const data = await list();
      setRows(data.rows);
      setStats(data.stats);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleDelete(id: string) {
    if (!confirm("Remove this waitlist entry?")) return;
    try {
      await del({ data: { id } });
      setRows((prev) => prev?.filter((r) => r.id !== id) ?? null);
      toast.success("Removed");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  async function handleRun() {
    setBusy(true);
    try {
      const res = await run();
      toast.success(
        res.reason === "flag_disabled"
          ? "Restock alerts are turned off in Feature Flags."
          : `Sent ${res.sent} · skipped ${res.skipped} · failed ${res.failed}`,
      );
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Batch failed");
    } finally {
      setBusy(false);
    }
  }

  const visible = (rows ?? []).filter((r) => {
    if (filter === "all") return true;
    if (filter === "notified") return !!r.notified_at;
    const pending = !r.notified_at && !r.cancelled_at;
    if (filter === "pending") return pending;
    return pending && r.in_stock;
  });

  const cards: { label: string; key: string }[] = [
    { label: "Waiting", key: "pending" },
    { label: "Ready to notify", key: "ready" },
    { label: "Notified", key: "notified" },
    { label: "Retrying", key: "failing" },
  ];

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Marketing"
        title="Restock waitlist"
        description="Customers waiting for sold-out items. Alerts send automatically once stock returns."
        actions={
          <button
            onClick={handleRun}
            disabled={busy}
            className="inline-flex min-h-[40px] items-center gap-2 border border-foreground px-4 text-xs font-medium uppercase tracking-[0.15em] transition-opacity hover:opacity-80 disabled:opacity-40"
          >
            <Send size={14} aria-hidden="true" />
            {busy ? "Sending…" : "Send alerts now"}
          </button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.key} className="border border-border p-4">
            <p className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
              {c.label}
            </p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{stats[c.key] ?? 0}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        {(["pending", "ready", "notified", "all"] as Filter[]).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`min-h-[36px] border px-3 text-[11px] uppercase tracking-[0.15em] transition-colors ${
              filter === f
                ? "border-foreground text-foreground"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {error && <p className="mt-6 text-sm text-destructive">{error}</p>}

      {!rows && !error && <AdminTableSkeleton />}

      {rows && visible.length === 0 && (
        <AdminEmptyState
          icon={<BellRing size={20} aria-hidden="true" />}
          title="Nothing here"
          description="No waitlist entries match this filter yet."
        />
      )}

      {rows && visible.length > 0 && (
        <div className="mt-6 overflow-x-auto border border-border">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                <th className="px-3 py-3 font-normal">Product</th>
                <th className="px-3 py-3 font-normal">Option</th>
                <th className="px-3 py-3 font-normal">Email</th>
                <th className="px-3 py-3 font-normal">Status</th>
                <th className="px-3 py-3 font-normal">Requested</th>
                <th className="px-3 py-3 font-normal" />
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className="px-3 py-3">{r.product_name ?? "—"}</td>
                  <td className="px-3 py-3 text-muted-foreground">
                    {r.variant_label || "Any option"}
                  </td>
                  <td className="px-3 py-3">{r.email}</td>
                  <td className="px-3 py-3 text-xs uppercase tracking-[0.12em]">
                    {r.notified_at
                      ? "Notified"
                      : r.cancelled_at
                        ? "Cancelled"
                        : r.in_stock
                          ? "Ready"
                          : "Waiting"}
                    {r.last_error && !r.notified_at && (
                      <span className="block normal-case tracking-normal text-[11px] text-destructive">
                        {r.last_error}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">
                    {new Date(r.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button
                      onClick={() => handleDelete(r.id)}
                      aria-label="Remove entry"
                      className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center border border-border transition-colors hover:border-foreground"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}
