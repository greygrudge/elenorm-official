/**
 * Customer return requests. Approve, reject, mark refunded.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminEmptyState, AdminTableSkeleton } from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { adminListReturns, adminUpdateReturn } from "@/lib/returns.functions";
import { formatBDT } from "@/lib/format";
import { PackageX } from "lucide-react";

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
  const list = useServerFn(adminListReturns);
  const update = useServerFn(adminUpdateReturn);
  const [rows, setRows] = useState<any[] | null>(null);
  const [filter, setFilter] = useState<string>("pending");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  function refresh() {
    list()
      .then((r) => {
        setRows(r);
        const nd: Record<string, string> = {};
        r.forEach((x: any) => (nd[x.id] = x.admin_note ?? ""));
        setNoteDrafts(nd);
      })
      .catch((e) => toast.error(e.message));
  }
  useEffect(refresh, []);

  async function setStatus(id: string, status: (typeof STATUSES)[number]) {
    try {
      await update({ data: { id, status, admin_note: noteDrafts[id] ?? null } });
      toast.success("Updated");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  const filtered = (rows ?? []).filter((r) => filter === "all" || r.status === filter);

  return (
    <AdminShell>
      <AdminPageHeader eyebrow="After-sales" title="Returns & Refunds" />

      <div className="mt-6 flex gap-2 text-xs uppercase tracking-[0.15em]">
        {["pending", "approved", "rejected", "completed", "all"].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            className={`border px-3 py-2 transition-colors ${
              filter === s
                ? "border-foreground bg-foreground text-background"
                : "border-border hover:bg-neutral-100"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="mt-6 space-y-3 animate-fade-in">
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
            <div key={r.id} className="border border-border bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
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
                        <img src={url} alt={`Evidence ${i + 1}`} className="h-full w-full object-cover group-hover:scale-105 transition-transform" />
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
