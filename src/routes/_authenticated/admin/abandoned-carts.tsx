/**
 * Abandoned cart recovery console.
 *
 * Shows every open checkout that was never completed, what it was worth,
 * whether a recovery email went out, and which carts came back as orders.
 * Staff can dispatch the recovery batch on demand.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { ShoppingCart, Trash2, Send } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminEmptyState, AdminTableSkeleton } from "@/components/patterns/admin";
import { formatBDT } from "@/lib/format";
import {
  adminListAbandonedCarts,
  adminDeleteAbandonedCart,
  adminRunAbandonedCartBatch,
  type AbandonedCartRow,
} from "@/lib/abandoned-cart.functions";

export const Route = createFileRoute("/_authenticated/admin/abandoned-carts")({
  head: () => ({
    meta: [
      { title: "Abandoned carts — Admin | ELENORM" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AbandonedCartsPage,
  errorComponent: adminErrorComponent("Abandoned carts"),
  notFoundComponent: AdminNotFound,
});

type Filter = "pending" | "reminded" | "recovered" | "all";

function AbandonedCartsPage() {
  const list = useServerFn(adminListAbandonedCarts);
  const del = useServerFn(adminDeleteAbandonedCart);
  const run = useServerFn(adminRunAbandonedCartBatch);

  const [rows, setRows] = useState<AbandonedCartRow[] | null>(null);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [delay, setDelay] = useState(360);
  const [enabled, setEnabled] = useState(true);
  const [filter, setFilter] = useState<Filter>("pending");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      const data = await list();
      setRows(data.rows);
      setStats(data.stats);
      setDelay(data.delayMinutes);
      setEnabled(data.enabled);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Load failed");
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleDelete(id: string) {
    if (!confirm("Delete this abandoned cart record?")) return;
    try {
      await del({ data: { id } });
      setRows((prev) => prev?.filter((r) => r.id !== id) ?? null);
      toast.success("Deleted");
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
          ? "Abandoned cart email is turned off in Feature Flags."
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
    if (filter === "recovered") return !!r.recovered_at;
    if (filter === "reminded") return !r.recovered_at && !!r.reminded_at;
    return !r.recovered_at && !r.reminded_at;
  });

  const cards = [
    { label: "Open carts", value: String(stats.pending ?? 0) },
    { label: "Emails sent", value: String(stats.reminded ?? 0) },
    { label: "Recovered", value: String(stats.recovered ?? 0) },
    { label: "Recovered value", value: formatBDT(stats.recovered_value ?? 0) },
  ];

  const hours = Math.round((delay / 60) * 10) / 10;

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Marketing"
        title="Abandoned carts"
        description={`Checkouts started but never completed. One recovery email sends automatically after ${hours}h of inactivity.`}
        actions={
          <button
            onClick={handleRun}
            disabled={busy}
            className="inline-flex min-h-[40px] items-center gap-2 border border-foreground px-4 text-xs font-medium uppercase tracking-[0.15em] transition-opacity hover:opacity-80 disabled:opacity-40"
          >
            <Send size={14} aria-hidden="true" />
            {busy ? "Sending…" : "Send recovery now"}
          </button>
        }
      />

      {!enabled && (
        <div className="border border-border p-4 text-sm">
          <p className="font-medium">Recovery emails are switched off</p>
          <p className="mt-1 text-muted-foreground">
            Carts are still recorded, but nothing is sent. Enable{" "}
            <span className="font-medium">Abandoned cart email</span> in{" "}
            <Link to="/admin/features" className="underline">
              Feature flags
            </Link>{" "}
            to start recovery. The delay is configurable there via{" "}
            <code className="text-xs">{`{ "delay_minutes": 360 }`}</code>.
          </p>
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="border border-border p-4">
            <p className="text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
              {c.label}
            </p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{c.value}</p>
          </div>
        ))}
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        Recovery rate after email: <span className="tabular-nums">{stats.recovery_rate ?? 0}%</span>{" "}
        · Open cart value:{" "}
        <span className="tabular-nums">{formatBDT(stats.open_value ?? 0)}</span>
      </p>

      <div className="mt-6 flex flex-wrap gap-2">
        {(["pending", "reminded", "recovered", "all"] as Filter[]).map((f) => (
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
          icon={<ShoppingCart size={20} aria-hidden="true" />}
          title="Nothing here"
          description="No abandoned carts match this filter yet."
        />
      )}

      {rows && visible.length > 0 && (
        <div className="mt-6 overflow-x-auto border border-border">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
                <th className="px-3 py-3 font-normal">Customer</th>
                <th className="px-3 py-3 font-normal">Items</th>
                <th className="px-3 py-3 font-normal">Value</th>
                <th className="px-3 py-3 font-normal">Status</th>
                <th className="px-3 py-3 font-normal">Last activity</th>
                <th className="px-3 py-3 font-normal" />
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className="px-3 py-3">
                    <span className="block">{r.customer_name || "—"}</span>
                    <span className="block text-xs text-muted-foreground">{r.email}</span>
                  </td>
                  <td className="px-3 py-3 text-muted-foreground">
                    <span className="tabular-nums">{r.item_count}</span>
                    <span className="block text-xs">
                      {(r.items ?? [])
                        .slice(0, 2)
                        .map((i) => i.name)
                        .filter(Boolean)
                        .join(", ")}
                      {(r.items ?? []).length > 2 ? "…" : ""}
                    </span>
                  </td>
                  <td className="px-3 py-3 tabular-nums">{formatBDT(r.subtotal_bdt ?? 0)}</td>
                  <td className="px-3 py-3 text-xs uppercase tracking-[0.12em]">
                    {r.recovered_at ? "Recovered" : r.reminded_at ? "Emailed" : "Open"}
                    {r.last_error && !r.recovered_at && (
                      <span className="block text-[11px] normal-case tracking-normal text-destructive">
                        {r.last_error}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">
                    {new Date(r.last_activity_at).toLocaleString()}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <button
                      onClick={() => handleDelete(r.id)}
                      aria-label="Delete record"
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
