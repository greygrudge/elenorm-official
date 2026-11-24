/**
 * Create and manage discount codes (percent off, fixed amount, free shipping, usage limits).
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useEffect, useState, useMemo, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import {
  AdminPageHeader,
  AdminEmptyState,
  AdminTableSkeleton,
  AdminConfirmDialog,
} from "@/components/patterns/admin";
import {
  adminListPromoCodes,
  adminUpsertPromoCode,
  adminDeletePromoCode,
} from "@/lib/promo.functions";
import { formatBDT } from "@/lib/format";
import {
  Trash2,
  Copy,
  Ticket,
  Search,
  Check,
  TrendingUp,
  Sparkles,
  Clock,
  CheckCircle2,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/promo-codes")({
  head: () => ({
    meta: [{ title: "Promo Codes — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: PromosPage,
  errorComponent: adminErrorComponent("promo codes"),
  notFoundComponent: AdminNotFound,
});

const BLANK = {
  id: undefined as string | undefined,
  code: "",
  description: "",
  discount_type: "percent" as "percent" | "fixed",
  discount_value: 10,
  min_order_bdt: 0,
  max_discount_bdt: 0,
  starts_at: "",
  ends_at: "",
  max_uses: 0,
  max_uses_per_customer: 0,
  eligibility: "all" as "all" | "new" | "returning" | "vip",
  stackable: false,
  active: true,
};

function PromosPage() {
  const list = useServerFn(adminListPromoCodes);
  const upsert = useServerFn(adminUpsertPromoCode);
  const del = useServerFn(adminDeletePromoCode);

  const [rows, setRows] = useState<any[] | null>(null);
  const [editing, setEditing] = useState<typeof BLANK | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; code: string } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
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

  function refresh() {
    list()
      .then(setRows)
      .catch((e) => toast.error(e.message));
  }
  useEffect(refresh, []);

  // Summary Metrics
  const metrics = useMemo(() => {
    if (!rows) return { total: 0, active: 0, uses: 0, revenue: 0 };
    return {
      total: rows.length,
      active: rows.filter((r) => r.active).length,
      uses: rows.reduce((s, r) => s + (r.stats?.uses ?? 0), 0),
      revenue: rows.reduce((s, r) => s + (r.stats?.revenue ?? 0), 0),
    };
  }, [rows]);

  // Filtered rows
  const filteredRows = useMemo(() => {
    if (!rows) return null;
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.code.toLowerCase().includes(q) ||
        (r.description ?? "").toLowerCase().includes(q) ||
        r.eligibility.toLowerCase().includes(q),
    );
  }, [rows, query]);

  function startNew() {
    setEditing({ ...BLANK });
  }
  function startEdit(row: any) {
    setEditing({
      id: row.id,
      code: row.code,
      description: row.description ?? "",
      discount_type: row.discount_type,
      discount_value: row.discount_value,
      min_order_bdt: row.min_order_bdt ?? 0,
      max_discount_bdt: row.max_discount_bdt ?? 0,
      starts_at: row.starts_at ? row.starts_at.slice(0, 16) : "",
      ends_at: row.ends_at ? row.ends_at.slice(0, 16) : "",
      max_uses: row.max_uses ?? 0,
      max_uses_per_customer: row.max_uses_per_customer ?? 0,
      eligibility: row.eligibility,
      stackable: row.stackable,
      active: row.active,
    });
  }
  function duplicate(row: any) {
    startEdit({ ...row, id: undefined, code: row.code + "-COPY" });
  }
  function copyCode(code: string) {
    navigator.clipboard.writeText(code);
    toast.success(`Copied code "${code}" to clipboard`);
  }
  async function save() {
    if (!editing) return;
    setBusy(true);
    try {
      const payload: any = {
        ...editing,
        starts_at: editing.starts_at ? new Date(editing.starts_at).toISOString() : null,
        ends_at: editing.ends_at ? new Date(editing.ends_at).toISOString() : null,
        min_order_bdt: editing.min_order_bdt || null,
        max_discount_bdt: editing.max_discount_bdt || null,
        max_uses: editing.max_uses || null,
        max_uses_per_customer: editing.max_uses_per_customer || null,
      };
      await upsert({ data: payload });
      toast.success("Promo code saved");
      setEditing(null);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }
  async function executeDelete() {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await del({ data: { id: deleteTarget.id } });
      toast.success(`Deleted code "${deleteTarget.code}"`);
      setDeleteTarget(null);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Marketing"
        title="Promo Codes"
        actions={
          <button onClick={startNew} className="btn-elenorm min-h-[40px] px-4 touch-manipulation">
            + New Code
          </button>
        }
      />

      {/* KPI Metrics Strip */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="border border-border bg-white p-3.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Total Codes
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-medium">{metrics.total}</span>
            <span className="text-xs text-muted-foreground">configured</span>
          </div>
        </div>
        <div className="border border-border bg-white p-3.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Active Now
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-xl font-medium text-emerald-700">{metrics.active}</span>
            <CheckCircle2 size={16} className="text-emerald-600" />
          </div>
        </div>
        <div className="border border-border bg-white p-3.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Total Uses
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-xl font-medium">{metrics.uses}</span>
            <Sparkles size={16} className="text-muted-foreground" />
          </div>
        </div>
        <div className="border border-border bg-white p-3.5">
          <div className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Attributed GMV
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-xl font-medium">{formatBDT(metrics.revenue)}</span>
            <TrendingUp size={16} className="text-muted-foreground" />
          </div>
        </div>
      </div>

      {/* Search / Filter Bar */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[240px] max-w-md">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search code, description, or target… (Press '/' to focus)"
            className="w-full border border-border bg-white pl-9 pr-3 py-2 text-sm focus:border-foreground focus:outline-none"
          />
        </div>
      </div>

      <div className="mt-4">
        {rows === null ? (
          <AdminTableSkeleton rows={6} columns={7} />
        ) : filteredRows && filteredRows.length === 0 ? (
          <AdminEmptyState
            icon={<Ticket size={28} strokeWidth={1.25} />}
            title={query ? "No promo codes match your search" : "No promo codes yet"}
            description={
              query
                ? "Try a different search term or clear the filter."
                : "Create your first code to run promotions, seasonal offers, or loyalty rewards."
            }
            action={
              query ? (
                <button
                  onClick={() => setQuery("")}
                  className="min-h-[38px] border border-border px-3.5 py-1.5 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 touch-manipulation"
                >
                  Clear filter
                </button>
              ) : (
                <button
                  onClick={startNew}
                  className="btn-elenorm min-h-[40px] px-4 touch-manipulation"
                >
                  + New code
                </button>
              )
            }
          />
        ) : (
          <div className="border border-border bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-neutral-50 text-left text-xs uppercase tracking-[0.1em] text-muted-foreground">
                  <tr>
                    <th className="p-3">Code</th>
                    <th className="p-3">Discount</th>
                    <th className="p-3">Eligibility</th>
                    <th className="p-3">Window</th>
                    <th className="p-3">Uses</th>
                    <th className="p-3">Revenue</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows?.map((r) => {
                    const now = Date.now();
                    let status: "active" | "expired" | "scheduled" | "inactive" = r.active
                      ? "active"
                      : "inactive";
                    if (r.ends_at && new Date(r.ends_at).getTime() < now) status = "expired";
                    else if (r.starts_at && new Date(r.starts_at).getTime() > now)
                      status = "scheduled";

                    const statusPillClass =
                      status === "active"
                        ? "border border-emerald-600/30 bg-emerald-50 text-emerald-800"
                        : status === "scheduled"
                          ? "border border-amber-600/30 bg-amber-50 text-amber-800"
                          : status === "expired"
                            ? "border border-border bg-neutral-100 text-neutral-500"
                            : "border border-neutral-300 bg-neutral-100 text-neutral-600";

                    return (
                      <tr
                        key={r.id}
                        className="border-b border-border last:border-0 hover:bg-neutral-50/60 transition-colors"
                      >
                        <td className="p-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium tracking-wide">{r.code}</span>
                            <button
                              onClick={() => copyCode(r.code)}
                              title="Copy code"
                              className="flex h-7 w-7 items-center justify-center text-muted-foreground hover:text-foreground touch-manipulation transition-colors"
                            >
                              <Copy size={13} />
                            </button>
                          </div>
                          {r.description ? (
                            <p className="text-xs text-muted-foreground line-clamp-1">
                              {r.description}
                            </p>
                          ) : null}
                        </td>
                        <td className="p-3">
                          <span className="font-medium">
                            {r.discount_type === "percent"
                              ? `${r.discount_value}%`
                              : formatBDT(r.discount_value)}
                          </span>
                          {r.min_order_bdt ? (
                            <p className="text-[11px] text-muted-foreground">
                              Min {formatBDT(r.min_order_bdt)}
                            </p>
                          ) : null}
                        </td>
                        <td className="p-3 text-xs uppercase tracking-[0.1em]">{r.eligibility}</td>
                        <td className="p-3 text-xs text-muted-foreground whitespace-nowrap">
                          {r.starts_at ? new Date(r.starts_at).toLocaleDateString() : "—"} →{" "}
                          {r.ends_at ? new Date(r.ends_at).toLocaleDateString() : "—"}
                        </td>
                        <td className="p-3">
                          {r.stats?.uses ?? 0}
                          {r.max_uses ? ` / ${r.max_uses}` : ""}
                        </td>
                        <td className="p-3">{formatBDT(r.stats?.revenue ?? 0)}</td>
                        <td className="p-3">
                          <span
                            className={`inline-block px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] ${statusPillClass}`}
                          >
                            {status}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => startEdit(r)}
                              className="flex min-h-[36px] items-center border border-border px-3 py-1.5 text-xs uppercase tracking-[0.12em] hover:border-foreground hover:bg-white touch-manipulation transition-colors"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => duplicate(r)}
                              className="flex h-9 w-9 items-center justify-center border border-border text-muted-foreground hover:border-foreground hover:text-foreground touch-manipulation transition-colors"
                              title="Duplicate code"
                            >
                              <Copy size={13} />
                            </button>
                            <button
                              onClick={() => setDeleteTarget({ id: r.id, code: r.code })}
                              className="flex h-9 w-9 items-center justify-center border border-border text-muted-foreground hover:border-red-600 hover:text-red-600 hover:bg-red-50 touch-manipulation transition-colors"
                              title="Delete code"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Edit / Create Dialog */}
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setEditing(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto bg-white p-6 border border-border"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-medium">{editing.id ? "Edit" : "New"} promo code</h2>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <FieldText
                label="Code"
                value={editing.code}
                onChange={(v) => setEditing({ ...editing, code: v.toUpperCase() })}
              />
              <div>
                <p className="text-xs uppercase tracking-[0.15em]">Discount type</p>
                <select
                  value={editing.discount_type}
                  onChange={(e) => setEditing({ ...editing, discount_type: e.target.value as any })}
                  className="mt-2 w-full border border-border bg-white p-2.5 text-sm focus:border-foreground focus:outline-none"
                >
                  <option value="percent">Percentage</option>
                  <option value="fixed">Fixed amount</option>
                </select>
              </div>
              <FieldText
                label={editing.discount_type === "percent" ? "Percentage (1–100)" : "Amount (৳)"}
                type="number"
                value={String(editing.discount_value)}
                onChange={(v) => setEditing({ ...editing, discount_value: Number(v) || 0 })}
              />
              <FieldText
                label="Min order (৳, 0 = none)"
                type="number"
                value={String(editing.min_order_bdt)}
                onChange={(v) => setEditing({ ...editing, min_order_bdt: Number(v) || 0 })}
              />
              {editing.discount_type === "percent" && (
                <FieldText
                  label="Max discount (৳, 0 = none)"
                  type="number"
                  value={String(editing.max_discount_bdt)}
                  onChange={(v) => setEditing({ ...editing, max_discount_bdt: Number(v) || 0 })}
                />
              )}
              <div>
                <p className="text-xs uppercase tracking-[0.15em]">Eligibility</p>
                <select
                  value={editing.eligibility}
                  onChange={(e) => setEditing({ ...editing, eligibility: e.target.value as any })}
                  className="mt-2 w-full border border-border bg-white p-2.5 text-sm focus:border-foreground focus:outline-none"
                >
                  <option value="all">Everyone</option>
                  <option value="new">New customers only</option>
                  <option value="returning">Returning customers only</option>
                  <option value="vip">VIP only</option>
                </select>
              </div>
              <FieldText
                label="Starts at"
                type="datetime-local"
                value={editing.starts_at}
                onChange={(v) => setEditing({ ...editing, starts_at: v })}
              />
              <FieldText
                label="Ends at"
                type="datetime-local"
                value={editing.ends_at}
                onChange={(v) => setEditing({ ...editing, ends_at: v })}
              />
              <FieldText
                label="Max total uses (0 = unlimited)"
                type="number"
                value={String(editing.max_uses)}
                onChange={(v) => setEditing({ ...editing, max_uses: Number(v) || 0 })}
              />
              <FieldText
                label="Max uses per customer (0 = unlimited)"
                type="number"
                value={String(editing.max_uses_per_customer)}
                onChange={(v) => setEditing({ ...editing, max_uses_per_customer: Number(v) || 0 })}
              />
              <div className="sm:col-span-2">
                <p className="text-xs uppercase tracking-[0.15em]">Description</p>
                <textarea
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  rows={2}
                  maxLength={500}
                  className="mt-2 w-full border border-border bg-white p-3 text-sm focus:border-foreground focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded-none border-border"
                  checked={editing.active}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                />
                Active
              </label>
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded-none border-border"
                  checked={editing.stackable}
                  onChange={(e) => setEditing({ ...editing, stackable: e.target.checked })}
                />
                Stackable with other offers
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setEditing(null)}
                className="min-h-[44px] border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground touch-manipulation"
              >
                Cancel
              </button>
              <button
                onClick={save}
                disabled={busy}
                className="btn-elenorm min-h-[44px] px-5 touch-manipulation"
              >
                {busy ? "Saving…" : "Save Code"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Dialog */}
      <AdminConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open: boolean) => !open && setDeleteTarget(null)}
        title="Delete Promo Code"
        description={`Are you sure you want to permanently delete promo code "${deleteTarget?.code}"? Past redemptions and analytics will be preserved.`}
        confirmLabel={isDeleting ? "Deleting…" : "Delete Promo Code"}
        variant="destructive"
        loading={isDeleting}
        onConfirm={executeDelete}
      />
    </AdminShell>
  );
}

function FieldText({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-2 w-full border border-border bg-white p-2.5 text-sm focus:border-foreground focus:outline-none"
      />
    </label>
  );
}
