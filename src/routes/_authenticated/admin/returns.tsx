/**
 * Customer return requests. Approve, reject, mark refunded.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import {
  AdminPageHeader,
  AdminEmptyState,
  AdminTableSkeleton,
  AdminConfirmDialog,
} from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminListReturns,
  adminUpdateReturn,
  adminBulkUpdateReturns,
} from "@/lib/returns.functions";
import { formatBDT } from "@/lib/format";
import { PackageX, RefreshCw, CheckCircle2, XCircle, Search } from "lucide-react";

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
  const [query, setQuery] = useState("");
  const [bulkStatusTarget, setBulkStatusTarget] = useState<(typeof STATUSES)[number] | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Global keyboard shortcut '/' to focus search
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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

  async function executeBulkStatus() {
    if (!bulkStatusTarget) return;
    const ids = Array.from(selected);
    if (!ids.length) return;
    setBusy(true);
    // Optimistic UI update
    setRows((prev) =>
      (prev ?? []).map((r) => (ids.includes(r.id) ? { ...r, status: bulkStatusTarget } : r)),
    );
    try {
      const res = await bulkUpdate({ data: { ids, status: bulkStatusTarget } });
      toast.success(`Updated ${res.updated} return request(s) to ${bulkStatusTarget}`);
      setSelected(new Set());
      setBulkStatusTarget(null);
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

  const filtered = useMemo(() => {
    let list = rows ?? [];
    if (filter !== "all") {
      list = list.filter((r) => r.status === filter);
    }
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          (r.orders?.order_number ?? "").toLowerCase().includes(q) ||
          (r.orders?.customer_name ?? "").toLowerCase().includes(q) ||
          (r.orders?.email ?? "").toLowerCase().includes(q) ||
          (r.orders?.phone ?? "").toLowerCase().includes(q) ||
          (r.reason ?? "").toLowerCase().includes(q) ||
          (r.admin_note ?? "").toLowerCase().includes(q),
      );
    }
    return list;
  }, [rows, filter, query]);

  const allFilteredSelected = filtered.length > 0 && filtered.every((r) => selected.has(r.id));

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
          className="inline-flex min-h-[38px] items-center gap-1.5 border border-border px-3.5 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50 touch-manipulation transition-colors"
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
            className={`min-h-[38px] border px-3.5 py-1.5 transition-colors flex items-center gap-2 touch-manipulation ${
              filter === s.id
                ? "border-foreground bg-foreground text-background font-medium"
                : "border-border bg-white text-muted-foreground hover:border-foreground hover:text-foreground"
            }`}
          >
            <span>{s.label}</span>
            <span
              className={`text-[10px] tabular-nums px-1.5 py-0.5 border ${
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

      {/* Search Input */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search order #, customer, phone or reason… (Press '/' to focus)"
            className="w-full border border-border bg-white pl-9 pr-3 py-2 text-sm focus:border-foreground focus:outline-none"
          />
        </div>
      </div>

      {/* Multi-Select Bulk Actions Bar */}
      {selected.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border border-foreground bg-white p-3 shadow-sm animate-fade-in">
          <span className="text-xs font-semibold uppercase tracking-[0.15em] mr-2">
            {selected.size} selected
          </span>
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              onClick={() => setBulkStatusTarget("approved")}
              disabled={busy}
              className="inline-flex min-h-[38px] items-center gap-1.5 border border-border bg-white px-3.5 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-50 touch-manipulation"
            >
              <CheckCircle2 size={13} /> Approve Selected
            </button>
            <button
              onClick={() => setBulkStatusTarget("completed")}
              disabled={busy}
              className="inline-flex min-h-[38px] items-center gap-1.5 border border-foreground bg-foreground text-background px-3.5 py-1.5 text-xs uppercase tracking-[0.1em] hover:opacity-90 disabled:opacity-50 touch-manipulation"
            >
              Mark Refunded
            </button>
            <button
              onClick={() => setBulkStatusTarget("rejected")}
              disabled={busy}
              className="inline-flex min-h-[38px] items-center gap-1.5 border border-border bg-white px-3.5 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-50 touch-manipulation"
            >
              <XCircle size={13} /> Reject Selected
            </button>
            <button
              onClick={() => setSelected(new Set())}
              className="min-h-[38px] px-3.5 py-1.5 text-xs uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground touch-manipulation"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Select all toggle bar */}
      {filtered.length > 0 && (
        <div className="mt-4 flex items-center justify-between border border-border bg-neutral-50 px-3 py-1.5 text-xs">
          <label className="flex min-h-[36px] items-center gap-2 cursor-pointer uppercase tracking-[0.1em] text-muted-foreground touch-manipulation">
            <input
              type="checkbox"
              checked={allFilteredSelected}
              onChange={toggleAll}
              className="h-4 w-4 cursor-pointer rounded-none border-border"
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
            title={query ? "No requests match your search" : "No requests in this bucket"}
            description={
              query
                ? "Try a different search term or clear the filter."
                : "Return and refund requests will appear here as customers submit them."
            }
            action={
              query ? (
                <button
                  onClick={() => setQuery("")}
                  className="min-h-[38px] border border-border px-3.5 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 touch-manipulation"
                >
                  Clear filter
                </button>
              ) : undefined
            }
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
                <div className="flex items-start gap-2">
                  <label
                    className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center -ml-2 -mt-1"
                    title="Select request"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(r.id)}
                      onChange={() => toggleOne(r.id)}
                      className="h-4 w-4 cursor-pointer rounded-none border-border"
                      aria-label={`Select return request for ${r.orders?.order_number ?? "order"}`}
                    />
                  </label>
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
                  className="min-h-[38px] border border-foreground bg-foreground px-3.5 py-1.5 text-xs uppercase tracking-[0.15em] text-background hover:opacity-90 touch-manipulation transition-opacity"
                >
                  Save note
                </button>
                {STATUSES.map((s) => (
                  <button
                    key={s}
                    onClick={() => setStatus(r.id, s)}
                    disabled={r.status === s}
                    className="min-h-[38px] border border-border px-3.5 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-40 touch-manipulation transition-colors"
                  >
                    Mark {s}
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Confirm Bulk Status Dialog */}
      <AdminConfirmDialog
        open={bulkStatusTarget !== null}
        onOpenChange={(open: boolean) => !open && setBulkStatusTarget(null)}
        title={`Update ${selected.size} Return Request(s)`}
        description={`Are you sure you want to mark ${selected.size} selected return request(s) as "${bulkStatusTarget}"?`}
        confirmLabel={busy ? "Updating…" : `Mark as ${bulkStatusTarget}`}
        loading={busy}
        onConfirm={executeBulkStatus}
      />
    </AdminShell>
  );
}
