/**
 * Admin → PWA → Shortcuts. CRUD for manifest shortcuts (long-press an
 * installed app icon to jump to Shop, Track order, Account, etc.).
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Trash2, Zap } from "lucide-react";

import { AdminShell } from "@/components/admin-shell";
import {
  AdminPageHeader,
  AdminSection,
  AdminTableSkeleton,
  AdminEmptyState,
} from "@/components/patterns/admin";
import { PwaAdminTabs } from "@/components/pwa-admin-tabs";
import { EnterpriseImagePicker } from "@/components/enterprise-image-picker";
import {
  listPwaShortcuts,
  adminUpsertShortcut,
  adminDeleteShortcut,
} from "@/lib/pwa.functions";

import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";

export const Route = createFileRoute("/_authenticated/admin/pwa/shortcuts")({
  head: () => ({
    meta: [
      { title: "PWA Shortcuts — ELENORM Admin" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
  errorComponent: adminErrorComponent("PWA shortcuts"),
  notFoundComponent: AdminNotFound,
});

type Shortcut = {
  id?: string;
  label: string;
  short_label?: string | null;
  url: string;
  description?: string | null;
  icon_url?: string | null;
  sort_order: number;
  enabled: boolean;
};

const BLANK: Shortcut = {
  label: "",
  short_label: "",
  url: "/",
  description: "",
  icon_url: "",
  sort_order: 0,
  enabled: true,
};

function Page() {
  const qc = useQueryClient();
  const listFn = useServerFn(listPwaShortcuts);
  const upsertFn = useServerFn(adminUpsertShortcut);
  const delFn = useServerFn(adminDeleteShortcut);

  const q = useQuery({ queryKey: ["admin-pwa-shortcuts"], queryFn: () => listFn() });
  const [rows, setRows] = useState<Shortcut[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (q.data) setRows(q.data as Shortcut[]);
  }, [q.data]);

  function update(i: number, patch: Partial<Shortcut>) {
    setRows((r) => r.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));
  }

  function add() {
    setRows((r) => [...r, { ...BLANK, sort_order: r.length }]);
  }

  async function remove(i: number) {
    const row = rows[i];
    if (row.id) {
      if (!confirm("Delete this shortcut?")) return;
      try {
        await delFn({ data: { id: row.id } });
      } catch (e: any) {
        toast.error(e?.message ?? "Failed to delete");
        return;
      }
    }
    setRows((r) => r.filter((_, idx) => idx !== i));
    toast.success("Shortcut removed");
    await qc.invalidateQueries({ queryKey: ["admin-pwa-shortcuts"] });
  }

  async function saveRow(i: number) {
    const row = rows[i];
    if (!row.label.trim() || !row.url.trim()) {
      toast.error("Label and URL are required");
      return;
    }
    setSaving(true);
    try {
      await upsertFn({
        data: {
          id: row.id,
          label: row.label,
          short_label: row.short_label || null,
          url: row.url,
          description: row.description || null,
          icon_url: row.icon_url || null,
          sort_order: i,
          enabled: row.enabled,
        },
      });
      toast.success("Saved");
      await qc.invalidateQueries({ queryKey: ["admin-pwa-shortcuts"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminShell>
      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6">
        <AdminPageHeader
          eyebrow="System"
          title="App Shortcuts"
          description="Long-press shortcuts on the installed app icon (Android / Chrome / Edge). Up to 4 typically shown by the OS."
          actions={
            <button type="button" onClick={add} className="btn-elenorm">
              Add shortcut
            </button>
          }
        />
        <PwaAdminTabs />

        {q.isLoading && (
          <AdminSection title="Shortcuts">
            <AdminTableSkeleton rows={3} columns={2} />
          </AdminSection>
        )}
        {rows.length === 0 && !q.isLoading && (
          <AdminSection title="Shortcuts">
            <AdminEmptyState
              icon={<Zap size={28} strokeWidth={1.5} />}
              title="No shortcuts yet"
              description="Add one — for example “Shop”, “Track order”, or “My account” — to appear on long-press of the installed app icon."
            />
          </AdminSection>
        )}

        {rows.map((row, i) => (
          <AdminSection
            key={row.id ?? `new-${i}`}
            title={row.label || `Shortcut ${i + 1}`}
            actions={
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => saveRow(i)}
                  disabled={saving}
                  className="btn-elenorm-outline text-xs"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => remove(i)}
                  className="btn-elenorm-outline text-xs"
                  aria-label="Delete"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Label">
                <input
                  className="admin-input"
                  value={row.label}
                  onChange={(e) => update(i, { label: e.target.value })}
                />
              </Field>
              <Field label="Short label (optional)">
                <input
                  className="admin-input"
                  value={row.short_label ?? ""}
                  onChange={(e) => update(i, { short_label: e.target.value })}
                />
              </Field>
              <Field label="URL (relative, e.g. /shop)">
                <input
                  className="admin-input"
                  value={row.url}
                  onChange={(e) => update(i, { url: e.target.value })}
                />
              </Field>
              <Field label="Enabled">
                <select
                  className="admin-input"
                  value={row.enabled ? "yes" : "no"}
                  onChange={(e) => update(i, { enabled: e.target.value === "yes" })}
                >
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </Field>
              <Field label="Description (optional)" span={2}>
                <input
                  className="admin-input"
                  value={row.description ?? ""}
                  onChange={(e) => update(i, { description: e.target.value })}
                />
              </Field>
              <div className="sm:col-span-2">
                <EnterpriseImagePicker
                  label="Icon (96×96 recommended)"
                  value={row.icon_url ?? ""}
                  onChange={(v) => update(i, { icon_url: v })}
                  area="settings"
                  keyPrefix="pwa/shortcuts"
                />
              </div>
            </div>
          </AdminSection>
        ))}
      </div>
    </AdminShell>
  );
}

function Field({
  label,
  children,
  span,
}: {
  label: string;
  children: React.ReactNode;
  span?: 1 | 2;
}) {
  return (
    <label className={`flex flex-col gap-2 ${span === 2 ? "sm:col-span-2" : ""}`}>
      <span className="text-xs uppercase tracking-[0.18em] text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
