/**
 * Payment methods config (bKash, Nagad, COD, bank transfer). LOCKED — do not modify without explicit permission.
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
import {
  adminListPaymentMethods,
  adminUpsertPaymentMethod,
  adminDeletePaymentMethod,
} from "@/lib/payments.functions";
import { Trash2 } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/payment-methods")({
  head: () => ({
    meta: [{ title: "Payment Methods — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: PaymentsPage,
});

const BLANK = {
  id: undefined as string | undefined,
  code: "",
  name: "",
  enabled: true,
  sort_order: 100,
  instructions: "",
  account_number: "",
  account_type: "",
  qr_image_url: "",
  recommended: false,
  requires_txn: false,
};

function PaymentsPage() {
  const list = useServerFn(adminListPaymentMethods);
  const upsert = useServerFn(adminUpsertPaymentMethod);
  const del = useServerFn(adminDeletePaymentMethod);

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
  function startEdit(r: any) {
    setEditing({
      id: r.id,
      code: r.code,
      name: r.name,
      enabled: r.enabled,
      sort_order: r.sort_order,
      instructions: r.instructions ?? "",
      account_number: r.account_number ?? "",
      account_type: r.account_type ?? "",
      qr_image_url: r.qr_image_url ?? "",
      recommended: r.recommended,
      requires_txn: r.requires_txn,
    });
  }

  async function save() {
    if (!editing) return;
    setBusy(true);
    try {
      await upsert({
        data: {
          ...editing,
          instructions: editing.instructions || null,
          account_number: editing.account_number || null,
          account_type: editing.account_type || null,
          qr_image_url: editing.qr_image_url || null,
        },
      });
      toast.success("Saved");
      setEditing(null);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this payment method? Existing orders are preserved.")) return;
    try {
      await del({ data: { id } });
      toast.success("Deleted");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  async function toggleEnabled(r: any) {
    try {
      await upsert({
        data: {
          id: r.id,
          code: r.code,
          name: r.name,
          enabled: !r.enabled,
          sort_order: r.sort_order,
          instructions: r.instructions,
          account_number: r.account_number,
          account_type: r.account_type,
          qr_image_url: r.qr_image_url,
          recommended: r.recommended,
          requires_txn: r.requires_txn,
        },
      });
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    }
  }

  return (
    <AdminShell>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Checkout</p>
          <h1 className="mt-2 text-2xl font-medium">Payment Methods</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Configure the payment options shown at checkout.
          </p>
        </div>
        <button onClick={startNew} className="btn-elenorm">
          + New method
        </button>
      </div>

      <div className="mt-6 border border-border">
        {rows === null ? (
          <p className="p-6 text-sm text-muted-foreground">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">No payment methods yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-neutral-50 text-left text-xs uppercase tracking-[0.1em] text-muted-foreground">
                <tr>
                  <th className="p-3">Sort</th>
                  <th className="p-3">Code</th>
                  <th className="p-3">Name</th>
                  <th className="p-3">Account</th>
                  <th className="p-3">Txn req.</th>
                  <th className="p-3">Recommended</th>
                  <th className="p-3">Enabled</th>
                  <th className="p-3"></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b border-border last:border-0">
                    <td className="p-3 text-xs text-muted-foreground">{r.sort_order}</td>
                    <td className="p-3 font-mono text-xs">{r.code}</td>
                    <td className="p-3 font-medium">{r.name}</td>
                    <td className="p-3 text-xs">{r.account_number || "—"}</td>
                    <td className="p-3">{r.requires_txn ? "Yes" : "—"}</td>
                    <td className="p-3">{r.recommended ? "★" : "—"}</td>
                    <td className="p-3">
                      <button
                        onClick={() => toggleEnabled(r)}
                        className={`px-2 py-1 text-xs uppercase tracking-[0.1em] ${r.enabled ? "bg-foreground text-background" : "border border-border"}`}
                      >
                        {r.enabled ? "On" : "Off"}
                      </button>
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
                          onClick={() => remove(r.id)}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
            <h2 className="text-lg font-medium">{editing.id ? "Edit" : "New"} payment method</h2>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Text
                label="Code (slug)"
                value={editing.code}
                onChange={(v) =>
                  setEditing({ ...editing, code: v.toLowerCase().replace(/[^a-z0-9_-]/g, "_") })
                }
              />
              <Text
                label="Display name"
                value={editing.name}
                onChange={(v) => setEditing({ ...editing, name: v })}
              />
              <Text
                label="Account type"
                value={editing.account_type}
                onChange={(v) => setEditing({ ...editing, account_type: v })}
                placeholder="Merchant / Personal"
              />
              <Text
                label="Account number"
                value={editing.account_number}
                onChange={(v) => setEditing({ ...editing, account_number: v })}
                placeholder="01XXXXXXXXX"
              />
              <Text
                label="QR image URL"
                value={editing.qr_image_url}
                onChange={(v) => setEditing({ ...editing, qr_image_url: v })}
                placeholder="https://…"
              />
              <Text
                label="Sort order"
                type="number"
                value={String(editing.sort_order)}
                onChange={(v) => setEditing({ ...editing, sort_order: Number(v) || 0 })}
              />
              <div className="sm:col-span-2">
                <p className="text-xs uppercase tracking-[0.15em]">Instructions</p>
                <textarea
                  value={editing.instructions}
                  onChange={(e) => setEditing({ ...editing, instructions: e.target.value })}
                  rows={5}
                  maxLength={4000}
                  className="mt-2 w-full border border-border bg-white p-3 text-sm focus:border-foreground focus:outline-none"
                  placeholder="Step-by-step payment instructions shown to the customer…"
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editing.enabled}
                  onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })}
                />
                Enabled
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editing.recommended}
                  onChange={(e) => setEditing({ ...editing, recommended: e.target.checked })}
                />
                Recommended
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editing.requires_txn}
                  onChange={(e) => setEditing({ ...editing, requires_txn: e.target.checked })}
                />
                Requires transaction number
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

function Text({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-2 w-full border border-border bg-white p-2.5 text-sm focus:border-foreground focus:outline-none"
      />
    </label>
  );
}
