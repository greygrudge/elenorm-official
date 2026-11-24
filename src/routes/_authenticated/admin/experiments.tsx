/**
 * Admin — CXP Experiments. Minimal A/B experiment manager: list running
 * tests, edit variants and traffic %, and pause / end / activate them.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Save, Trash2 } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { AdminEmptyState } from "@/components/patterns/admin/AdminEmptyState";
import { AdminTableSkeleton } from "@/components/patterns/admin/AdminTableSkeleton";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  listExperiments,
  upsertExperiment,
  deleteExperiment,
  type ExperimentRow,
} from "@/lib/cms/experiments.functions";

export const Route = createFileRoute("/_authenticated/admin/experiments")({
  head: () => ({
    meta: [{ title: "Experiments — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  errorComponent: adminErrorComponent("Experiments"),
  notFoundComponent: AdminNotFound,
  component: Page,
});

type Draft = {
  id?: string;
  key: string;
  name: string;
  status: ExperimentRow["status"];
  traffic_percent: number;
  starts_at: string | null;
  ends_at: string | null;
  success_metric: string | null;
  audience: Record<string, unknown>;
  variants: Array<{
    id?: string;
    key: string;
    label: string;
    weight: number;
    block_overrides: Record<string, unknown>;
  }>;
};

function emptyDraft(): Draft {
  return {
    key: "",
    name: "",
    status: "draft",
    traffic_percent: 100,
    starts_at: null,
    ends_at: null,
    success_metric: "clicks",
    audience: {},
    variants: [
      { key: "control", label: "Control", weight: 50, block_overrides: {} },
      { key: "variant_a", label: "Variant A", weight: 50, block_overrides: {} },
    ],
  };
}

function toDraft(r: ExperimentRow): Draft {
  return {
    id: r.id,
    key: r.key,
    name: r.name,
    status: r.status,
    traffic_percent: r.traffic_percent,
    starts_at: r.starts_at,
    ends_at: r.ends_at,
    success_metric: r.success_metric,
    audience: (r.audience as Record<string, unknown> | null) ?? {},
    variants: r.variants.map((v) => ({
      id: v.id,
      key: v.key,
      label: v.label,
      weight: v.weight,
      block_overrides: (v.block_overrides as Record<string, unknown> | null) ?? {},
    })),
  };
}

function Page() {
  const list = useServerFn(listExperiments);
  const save = useServerFn(upsertExperiment);
  const remove = useServerFn(deleteExperiment);
  const qc = useQueryClient();

  const q = useQuery({ queryKey: ["cxp-experiments"], queryFn: () => list() });
  const [editing, setEditing] = useState<Draft | null>(null);

  const saveMut = useMutation({
    mutationFn: async (d: Draft) => save({ data: d as never }),
    onSuccess: () => {
      toast.success("Saved");
      qc.invalidateQueries({ queryKey: ["cxp-experiments"] });
      setEditing(null);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const delMut = useMutation({
    mutationFn: async (id: string) => remove({ data: { id } }),
    onSuccess: () => {
      toast.success("Deleted");
      qc.invalidateQueries({ queryKey: ["cxp-experiments"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <AdminShell>
      <AdminPageHeader
        title="Experiments"
        description="A/B test CXP block variations. Traffic is bucketed per session by weight."
        actions={
          <button
            onClick={() => setEditing(emptyDraft())}
            className="inline-flex items-center gap-2 border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-widest text-background"
          >
            <Plus className="h-4 w-4" /> New experiment
          </button>
        }
      />

      {q.isLoading ? (
        <AdminTableSkeleton rows={4} />
      ) : !q.data || q.data.length === 0 ? (
        <AdminEmptyState
          title="No experiments yet"
          description="Create an experiment to A/B test variations of any CXP block."
        />
      ) : (
        <div className="border border-border overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/40">
              <tr className="text-left">
                <th className="p-3">Name</th>
                <th className="p-3">Key</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Traffic</th>
                <th className="p-3 text-right">Variants</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {q.data.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="p-3">{r.name}</td>
                  <td className="p-3 font-mono text-xs">{r.key}</td>
                  <td className="p-3">
                    <span className="inline-block border border-border px-2 py-0.5 text-xs uppercase tracking-widest">
                      {r.status}
                    </span>
                  </td>
                  <td className="p-3 text-right">{r.traffic_percent}%</td>
                  <td className="p-3 text-right">{r.variants.length}</td>
                  <td className="p-3 text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        className="border border-border px-3 py-1 text-xs uppercase tracking-widest"
                        onClick={() => setEditing(toDraft(r))}
                      >
                        Edit
                      </button>
                      <button
                        className="border border-border px-3 py-1 text-xs uppercase tracking-widest"
                        onClick={() => {
                          if (confirm(`Delete "${r.name}"?`)) delMut.mutate(r.id);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <Editor
          draft={editing}
          onChange={setEditing}
          onSave={() => saveMut.mutate(editing)}
          onCancel={() => setEditing(null)}
          busy={saveMut.isPending}
        />
      )}
    </AdminShell>
  );
}

function Editor({
  draft,
  onChange,
  onSave,
  onCancel,
  busy,
}: {
  draft: Draft;
  onChange: (d: Draft) => void;
  onSave: () => void;
  onCancel: () => void;
  busy: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur flex items-center justify-center p-4">
      <div className="w-full max-w-2xl border border-border bg-background max-h-[90vh] overflow-y-auto">
        <div className="p-6">
          <h2 className="text-lg font-medium mb-4">
            {draft.id ? "Edit experiment" : "New experiment"}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field label="Name">
              <input
                className="w-full border border-input px-3 py-2 bg-background"
                value={draft.name}
                onChange={(e) => onChange({ ...draft, name: e.target.value })}
              />
            </Field>
            <Field label="Key (unique)">
              <input
                className="w-full border border-input px-3 py-2 bg-background font-mono"
                value={draft.key}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    key: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, ""),
                  })
                }
              />
            </Field>
            <Field label="Status">
              <select
                className="w-full border border-input px-3 py-2 bg-background"
                value={draft.status}
                onChange={(e) => onChange({ ...draft, status: e.target.value as Draft["status"] })}
              >
                <option value="draft">Draft</option>
                <option value="running">Running</option>
                <option value="paused">Paused</option>
                <option value="ended">Ended</option>
              </select>
            </Field>
            <Field label="Traffic %">
              <input
                type="number"
                min={0}
                max={100}
                className="w-full border border-input px-3 py-2 bg-background"
                value={draft.traffic_percent}
                onChange={(e) =>
                  onChange({
                    ...draft,
                    traffic_percent: Math.max(0, Math.min(100, Number(e.target.value))),
                  })
                }
              />
            </Field>
            <Field label="Success metric">
              <select
                className="w-full border border-input px-3 py-2 bg-background"
                value={draft.success_metric ?? "clicks"}
                onChange={(e) => onChange({ ...draft, success_metric: e.target.value })}
              >
                <option value="clicks">Clicks</option>
                <option value="product_clicks">Product clicks</option>
                <option value="add_to_cart">Add to cart</option>
                <option value="conversion">Conversion</option>
              </select>
            </Field>
          </div>

          <div className="mt-6">
            <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">
              Variants
            </div>
            {draft.variants.map((v, i) => (
              <div key={i} className="grid grid-cols-12 gap-2 mb-2 items-center">
                <input
                  className="col-span-3 border border-input px-2 py-1.5 bg-background font-mono text-xs"
                  value={v.key}
                  onChange={(e) => {
                    const variants = [...draft.variants];
                    variants[i] = { ...v, key: e.target.value };
                    onChange({ ...draft, variants });
                  }}
                />
                <input
                  className="col-span-5 border border-input px-2 py-1.5 bg-background"
                  value={v.label}
                  onChange={(e) => {
                    const variants = [...draft.variants];
                    variants[i] = { ...v, label: e.target.value };
                    onChange({ ...draft, variants });
                  }}
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="col-span-3 border border-input px-2 py-1.5 bg-background"
                  value={v.weight}
                  onChange={(e) => {
                    const variants = [...draft.variants];
                    variants[i] = { ...v, weight: Number(e.target.value) };
                    onChange({ ...draft, variants });
                  }}
                />
                <button
                  className="col-span-1 border border-border p-1.5"
                  onClick={() => {
                    if (draft.variants.length <= 2) return;
                    onChange({ ...draft, variants: draft.variants.filter((_, j) => j !== i) });
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {draft.variants.length < 6 && (
              <button
                className="mt-2 border border-border px-3 py-1.5 text-xs uppercase tracking-widest inline-flex items-center gap-1"
                onClick={() =>
                  onChange({
                    ...draft,
                    variants: [
                      ...draft.variants,
                      {
                        key: `variant_${String.fromCharCode(97 + draft.variants.length)}`,
                        label: `Variant ${String.fromCharCode(64 + draft.variants.length)}`,
                        weight: 25,
                        block_overrides: {},
                      },
                    ],
                  })
                }
              >
                <Plus className="h-3.5 w-3.5" /> Add variant
              </button>
            )}
          </div>

          <div className="mt-6 flex justify-end gap-2">
            <button
              onClick={onCancel}
              className="border border-border px-4 py-2 text-xs uppercase tracking-widest"
            >
              Cancel
            </button>
            <button
              disabled={busy}
              onClick={onSave}
              className="inline-flex items-center gap-2 border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-widest text-background disabled:opacity-50"
            >
              <Save className="h-4 w-4" /> Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="text-xs uppercase tracking-widest text-muted-foreground mb-1">{label}</div>
      {children}
    </label>
  );
}
