/**
 * Create and manage discount codes (percent off, fixed amount, free shipping, usage limits).
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminEmptyState, AdminTableSkeleton } from "@/components/patterns/admin";
import {
  adminListPromoCodes,
  adminUpsertPromoCode,
  adminDeletePromoCode,
} from "@/lib/promo.functions";
import { formatBDT } from "@/lib/format";
import { Trash2, Copy, Ticket } from "lucide-react";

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

  function refresh() {
    list()
      .then(setRows)
      .catch((e) => toast.error(e.message));
  }
  useEffect(refresh, []);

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
  async function remove(id: string) {
    if (!confirm("Delete this promo code? Past redemptions are kept.")) return;
    try {
      await del({ data: { id } });
      toast.success("Deleted");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Marketing"
        title="Promo Codes"
        actions={
          <button onClick={startNew} className="btn-elenorm">
            + New Code
          </button>
        }
      />

      <div className="mt-6">
        {rows === null ? (
          <AdminTableSkeleton rows={6} columns={7} />
        ) : rows.length === 0 ? (
          <AdminEmptyState
            icon={<Ticket size={28} strokeWidth={1.25} />}
            title="No promo codes yet"
            description="Create your first code to run promotions, seasonal offers, or loyalty rewards."
            action={
              <button onClick={startNew} className="btn-elenorm">
                + New code
              </button>
            }
          />
        ) : (
          <div className="border border-border">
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
                  <th className="p-3"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const now = Date.now();
                  let status: string = r.active ? "active" : "inactive";
                  if (r.ends_at && new Date(r.ends_at).getTime() < now) status = "expired";
                  else if (r.starts_at && new Date(r.starts_at).getTime() > now)
                    status = "scheduled";
                  return (
                    <tr key={r.id} className="border-b border-border last:border-0">
                      <td className="p-3 font-medium">{r.code}</td>
                      <td className="p-3">
                        {r.discount_type === "percent"
                          ? `${r.discount_value}%`
                          : formatBDT(r.discount_value)}
                      </td>
                      <td className="p-3 text-xs uppercase tracking-[0.1em]">{r.eligibility}</td>
                      <td className="p-3 text-xs text-muted-foreground">
                        {r.starts_at ? new Date(r.starts_at).toLocaleDateString() : "—"} →{" "}
                        {r.ends_at ? new Date(r.ends_at).toLocaleDateString() : "—"}
                      </td>
                      <td className="p-3">
                        {r.stats.uses}
                        {r.max_uses ? ` / ${r.max_uses}` : ""}
                      </td>
                      <td className="p-3">{formatBDT(r.stats.revenue)}</td>
                      <td className="p-3">
                        <span className="bg-neutral-100 px-2 py-1 text-[10px] uppercase tracking-[0.15em]">
                          {status}
                        </span>
                      </td>
                      <td className="p-3">
                        <div className="flex gap-2">
                          <button
                            onClick={() => startEdit(r)}
                            className="text-xs uppercase tracking-[0.15em] underline"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => duplicate(r)}
                            className="text-muted-foreground hover:text-foreground"
                            title="Duplicate"
                          >
                            <Copy size={14} />
                          </button>
                          <button
                            onClick={() => remove(r.id)}
                            className="text-muted-foreground hover:text-foreground"
                            title="Delete"
                          >
                            <Trash2 size={14} />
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

      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setEditing(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto bg-white p-6"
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
                  className="mt-2 w-full border border-border bg-white p-2.5 text-sm"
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
                  className="mt-2 w-full border border-border bg-white p-2.5 text-sm"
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
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editing.active}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                />
                Active
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editing.stackable}
                  onChange={(e) => setEditing({ ...editing, stackable: e.target.checked })}
                />
                Stackable with other offers
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setEditing(null)}
                className="text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button onClick={save} disabled={busy} className="btn-elenorm">
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}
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
