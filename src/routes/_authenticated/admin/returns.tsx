/**
 * Customer return requests. Approve, reject, mark refunded.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminEmptyState, AdminTableSkeleton } from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminListReturns,
  adminUpdateReturn,
  adminBulkUpdateReturns,
} from "@/lib/returns.functions";
import { formatBDT } from "@/lib/format";
import { PackageX, RefreshCw, CheckCircle2, XCircle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/returns")({
  head: () => ({
    meta: [{ title: "Returns — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: ReturnsPage,
  errorComponent: adminErrorComponent("returns"),
  notFoundComponent: AdminNotFound,
});

const STATUSES = ["pending", "approved", "rejected", "completed"] as const;

function ReturnsPage() {
  const searchObj = useRouterState({
    select: (s) => (s.location.search as Record<string, string | undefined>) ?? {},
  });
  const list = useServerFn(adminListReturns);
  const update = useServerFn(adminUpdateReturn);
  const bulkUpdate = useServerFn(adminBulkUpdateReturns);

  const [rows, setRows] = useState<any[] | null>(null);
  const [filter, setFilter] = useState<string>(searchObj.status || "pending");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (searchObj.status) setFilter(searchObj.status);
  }, [searchObj.status]);

  function refresh() {
    setBusy(true);
    list()
      .then((r) => {
        setRows(r);
        const nd: Record<string, string> = {};
        r.forEach((x: any) => (nd[x.id] = x.admin_note ?? ""));
        setNoteDrafts(nd);
        setSelected(new Set());
      })
      .catch((e) => toast.error(e.message))
      .finally(() => setBusy(false));
  }
  useEffect(refresh, []);

  async function setStatus(id: string, status: (typeof STATUSES)[number]) {
    // Optimistic UI update
    setRows((prev) =>
      (prev ?? []).map((r) => (r.id === id ? { ...r, status, admin_note: noteDrafts[id] } : r)),
    );
    try {
      await update({ data: { id, status, admin_note: noteDrafts[id] ?? null } });
      toast.success(`Request marked as ${status}`);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to update return");
      refresh();
    }
  }

  async function handleBulkStatus(status: (typeof STATUSES)[number]) {
    const ids = Array.from(selected);
    if (!ids.length) return;
    if (!confirm(`Mark ${ids.length} request(s) as "${status}"?`)) return;
    setBusy(true);
    // Optimistic UI update
    setRows((prev) =>
      (prev ?? []).map((r) => (ids.includes(r.id) ? { ...r, status } : r)),
    );
    try {
      const res = await bulkUpdate({ data: { ids, status } });
      toast.success(`Updated ${res.updated} return request(s) to ${status}`);
      setSelected(new Set());
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bulk update failed");
      refresh();
    } finally {
      setBusy(false);
    }
  }

  function toggleOne(id: string) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  const counts = useMemo(() => {
    const all = rows ?? [];
    return {
      all: all.length,
      pending: all.filter((r) => r.status === "pending").length,
      approved: all.filter((r) => r.status === "approved").length,
      rejected: all.filter((r) => r.status === "rejected").length,
      completed: all.filter((r) => r.status === "completed").length,
    };
  }, [rows]);

  const filtered = useMemo(
    () => (rows ?? []).filter((r) => filter === "all" || r.status === filter),
    [rows, filter],
  );

  const allFilteredSelected =
    filtered.length > 0 && filtered.every((r) => selected.has(r.id));

  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        filtered.forEach((r) => next.delete(r.id));
      } else {
        filtered.forEach((r) => next.add(r.id));
      }
      return next;
    });
  }

  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AdminPageHeader eyebrow="After-sales" title="Returns & Refunds" />
        <button
          onClick={refresh}
          disabled={busy}
          className="inline-flex items-center gap-1.5 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50"
        >
          <RefreshCw size={12} className={busy ? "animate-spin" : ""} /> Refresh
        </button>
      </div>

      {/* 1-Tap Preset Filter Chips */}
      <div className="mt-6 flex flex-wrap gap-2 text-xs uppercase tracking-[0.12em]">
        {[
          { id: "pending", label: "Pending Review", count: counts.pending },
          { id: "approved", label: "Approved", count: counts.approved },
          { id: "completed", label: "Completed / Refunded", count: counts.completed },
          { id: "rejected", label: "Rejected", count: counts.rejected },
          { id: "all", label: "All Requests", count: counts.all },
        ].map((s) => (
          <button
            key={s.id}
            onClick={() => setFilter(s.id)}
            className={`border px-3 py-1.5 transition-colors flex items-center gap-1.5 ${
              filter === s.id
                ? "border-foreground bg-foreground text-background font-medium"
                : "border-border bg-white text-muted-foreground hover:border-foreground hover:text-foreground"
            }`}
          >
            <span>{s.label}</span>
            <span
              className={`text-[10px] tabular-nums px-1 py-0.2 border ${
                filter === s.id
                  ? "border-background bg-foreground text-background"
                  : "border-border bg-neutral-50 text-foreground"
              }`}
            >
              {s.count}
            </span>
          </button>
        ))}
      </div>

      {/* Multi-Select Bulk Actions Bar */}
      {selected.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border border-foreground bg-white p-3 shadow-sm animate-fade-in">
          <span className="text-xs font-semibold uppercase tracking-[0.15em] mr-2">
            {selected.size} selected
          </span>
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              onClick={() => handleBulkStatus("approved")}
              disabled={busy}
              className="inline-flex items-center gap-1.5 border border-border bg-white px-2.5 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-50"
            >
              <CheckCircle2 size={12} /> Approve Selected
            </button>
            <button
              onClick={() => handleBulkStatus("completed")}
              disabled={busy}
              className="inline-flex items-center gap-1.5 border border-foreground bg-foreground text-background px-2.5 py-1.5 text-xs uppercase tracking-[0.1em] hover:opacity-90 disabled:opacity-50"
            >
              Mark Refunded
            </button>
            <button
              onClick={() => handleBulkStatus("rejected")}
              disabled={busy}
              className="inline-flex items-center gap-1.5 border border-border bg-white px-2.5 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-50"
            >
              <XCircle size={12} /> Reject Selected
            </button>
            <button
              onClick={() => setSelected(new Set())}
              className="px-2.5 py-1.5 text-xs uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Select all toggle bar */}
      {filtered.length > 0 && (
        <div className="mt-4 flex items-center justify-between border border-border bg-neutral-50 px-3 py-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer uppercase tracking-[0.1em] text-muted-foreground">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleAll}
              className="h-3.5 w-3.5 accent-black"
            />
            Select all {filtered.length} in this view
          </label>
        </div>
      )}

      <div className="mt-3 space-y-3 animate-fade-in">
        {rows === null ? (
          <AdminTableSkeleton rows={4} columns={3} />
        ) : filtered.length === 0 ? (
          <AdminEmptyState
            icon={<PackageX size={28} strokeWidth={1.25} />}
            title="No requests in this bucket"
            description="Return and refund requests will appear here as customers submit them."
          />
        ) : (
          filtered.map((r) => (
            <div
              key={r.id}
              className={`border border-border bg-white p-4 transition-colors ${
                selected.has(r.id) ? "bg-neutral-50 border-foreground" : ""
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    onChange={() => toggleOne(r.id)}
                    className="h-3.5 w-3.5 mt-1 accent-black"
                  />
                  <div>
                    <p className="text-sm font-medium">
                      {r.orders?.order_number ?? "—"} · {r.orders?.customer_name ?? "?"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {r.orders?.email || r.orders?.phone} ·{" "}
                      {r.orders?.total_bdt ? formatBDT(r.orders.total_bdt) : ""}
                    </p>
                    <p className="mt-1 text-xs uppercase tracking-[0.15em] text-muted-foreground">
                      {r.type} · {new Date(r.created_at).toLocaleString("en-BD")}
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-block border px-2 py-0.5 text-xs uppercase tracking-[0.1em] ${
                    r.status === "pending"
                      ? "border-foreground"
                      : r.status === "approved" || r.status === "completed"
                        ? "border-foreground bg-foreground text-background"
                        : "border-border text-muted-foreground"
                  }`}
                >
                  {r.status}
                </span>
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm">{r.reason}</p>
              {Array.isArray(r.evidence) && r.evidence.length > 0 && (
                <div className="mt-3">
                  <p className="text-xs uppercase tracking-[0.1em] text-muted-foreground mb-1.5">
                    Customer Photo Proof ({r.evidence.length})
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {r.evidence.map((url: string, i: number) => (
                      <a
                        key={i}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group relative block h-16 w-16 border border-border bg-muted overflow-hidden hover:border-foreground transition-colors"
                        title="Click to view full-size photo"
                      >
                        <img
                          src={url}
                          alt={`Evidence ${i + 1}`}
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}
              <textarea
                value={noteDrafts[r.id] ?? ""}
                onChange={(e) => setNoteDrafts((s) => ({ ...s, [r.id]: e.target.value }))}
                placeholder="Internal / customer-facing note (optional)"
                rows={2}
                className="mt-3 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
              />
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStatus(r.id, r.status)}
                  className="border border-foreground bg-foreground px-3 py-1.5 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90"
                >
                  Save note
                </button>
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    onClick={() => setStatus(r.id, s)}
                    disabled={r.status === s}
                    className="border border-border px-3 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40"
                  >
                    Mark {s}
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </AdminShell>
  );
}
