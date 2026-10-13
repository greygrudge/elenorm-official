/**
 * Admin → PWA → Screenshots. Manifest screenshots power richer install
 * prompts on Chromium (Android + desktop).
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Trash2, Image as ImageIcon } from "lucide-react";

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
  listPwaScreenshots,
  adminUpsertScreenshot,
  adminDeleteScreenshot,
} from "@/lib/pwa.functions";

import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";

export const Route = createFileRoute("/_authenticated/admin/pwa/screenshots")({
  head: () => ({
    meta: [
      { title: "PWA Screenshots — ELENORM Admin" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
  errorComponent: adminErrorComponent("PWA screenshots"),
  notFoundComponent: AdminNotFound,
});

type Shot = {
  id?: string;
  url: string;
  form_factor: "mobile" | "desktop" | "wide" | "narrow";
  orientation: "portrait" | "landscape" | "any";
  label?: string | null;
  width?: number | null;
  height?: number | null;
  sort_order: number;
  enabled: boolean;
};

const BLANK: Shot = {
  url: "",
  form_factor: "mobile",
  orientation: "portrait",
  label: "",
  width: null,
  height: null,
  sort_order: 0,
  enabled: true,
};

function Page() {
  const qc = useQueryClient();
  const listFn = useServerFn(listPwaScreenshots);
  const upsertFn = useServerFn(adminUpsertScreenshot);
  const delFn = useServerFn(adminDeleteScreenshot);

  const q = useQuery({ queryKey: ["admin-pwa-screenshots"], queryFn: () => listFn() });
  const [rows, setRows] = useState<Shot[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (q.data) setRows(q.data as Shot[]);
  }, [q.data]);

  function update(i: number, patch: Partial<Shot>) {
    setRows((r) => r.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));
  }

  function add() {
    setRows((r) => [...r, { ...BLANK, sort_order: r.length }]);
  }

  async function remove(i: number) {
    const row = rows[i];
    if (row.id) {
      if (!confirm("Delete this screenshot?")) return;
      try {
        await delFn({ data: { id: row.id } });
      } catch (e: any) {
        toast.error(e?.message ?? "Failed to delete");
        return;
      }
    }
    setRows((r) => r.filter((_, idx) => idx !== i));
    await qc.invalidateQueries({ queryKey: ["admin-pwa-screenshots"] });
  }

  async function saveRow(i: number) {
    const row = rows[i];
    if (!row.url) {
      toast.error("Screenshot URL is required");
      return;
    }
    setSaving(true);
    try {
      await upsertFn({
        data: {
          id: row.id,
          url: row.url,
          form_factor: row.form_factor,
          orientation: row.orientation,
          label: row.label || null,
          width: row.width || null,
          height: row.height || null,
          sort_order: i,
          enabled: row.enabled,
        },
      });
      toast.success("Saved");
      await qc.invalidateQueries({ queryKey: ["admin-pwa-screenshots"] });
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
          title="App Screenshots"
          description="Chromium install dialogs display up to 8 screenshots — a mix of mobile portrait and desktop wide gets the richest prompt."
          actions={
            <button type="button" onClick={add} className="btn-elenorm">
              Add screenshot
            </button>
          }
        />
        <PwaAdminTabs />

        {q.isLoading && (
          <AdminSection title="Screenshots">
            <AdminTableSkeleton rows={3} columns={2} />
          </AdminSection>
        )}
        {rows.length === 0 && !q.isLoading && (
          <AdminSection title="Screenshots">
            <AdminEmptyState
              icon={<ImageIcon size={28} strokeWidth={1.5} />}
              title="No screenshots yet"
              description="Upload marketing shots of the app running on-device. They power richer install prompts on Chromium (Android + desktop)."
            />
          </AdminSection>
        )}

        {rows.map((row, i) => (
          <AdminSection
            key={row.id ?? `new-${i}`}
            title={row.label || `Screenshot ${i + 1}`}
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
              <div className="sm:col-span-2">
                <EnterpriseImagePicker
                  label="Screenshot image"
                  value={row.url}
                  onChange={(v) => update(i, { url: v })}
                  area="settings"
                  keyPrefix="pwa/screenshots"
                />
              </div>
              <Field label="Form factor">
                <select
                  className="admin-input"
                  value={row.form_factor}
                  onChange={(e) => update(i, { form_factor: e.target.value as any })}
                >
                  <option value="mobile">Mobile</option>
                  <option value="narrow">Narrow</option>
                  <option value="desktop">Desktop</option>
                  <option value="wide">Wide</option>
                </select>
              </Field>
              <Field label="Orientation">
                <select
                  className="admin-input"
                  value={row.orientation}
                  onChange={(e) => update(i, { orientation: e.target.value as any })}
                >
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Landscape</option>
                  <option value="any">Any</option>
                </select>
              </Field>
              <Field label="Width (px)">
                <input
                  type="number"
                  className="admin-input"
                  value={row.width ?? ""}
                  onChange={(e) =>
                    update(i, { width: e.target.value ? Number(e.target.value) : null })
                  }
                />
              </Field>
              <Field label="Height (px)">
                <input
                  type="number"
                  className="admin-input"
                  value={row.height ?? ""}
                  onChange={(e) =>
                    update(i, { height: e.target.value ? Number(e.target.value) : null })
                  }
                />
              </Field>
              <Field label="Caption (optional)" span={2}>
                <input
                  className="admin-input"
                  value={row.label ?? ""}
                  onChange={(e) => update(i, { label: e.target.value })}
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
