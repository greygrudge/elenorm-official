/**
 * Automation rules engine (e.g. auto-tag orders, low-stock alerts).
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
import { AdminPageHeader, AdminTableSkeleton, AdminEmptyState } from "@/components/patterns/admin";
import {
  listRules,
  upsertRule,
  toggleRule,
  deleteRule,
  runRuleNow,
  type AdminRule,
} from "@/lib/rules.functions";
import { Zap, Plus, Play, Trash2, Pencil, X, TestTubes } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/rules")({
  head: () => ({
    meta: [{ title: "Automation Rules — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: RulesPage,
  errorComponent: adminErrorComponent("automation rules"),
  notFoundComponent: AdminNotFound,
});

const TRIGGERS = [
  { value: "product.created", label: "When a product is created" },
  { value: "product.updated", label: "When a product is updated" },
  { value: "stock.changed", label: "When stock changes" },
  { value: "order.placed", label: "When an order is placed" },
  { value: "manual", label: "Manual only (run now)" },
];

const FIELDS = [
  { value: "name", label: "Product name", numeric: false },
  { value: "category", label: "Category", numeric: false },
  { value: "price_bdt", label: "Price (BDT)", numeric: true },
  { value: "compare_at_price_bdt", label: "Compare-at price (BDT)", numeric: true },
  { value: "total_stock", label: "Total stock", numeric: true },
  { value: "active", label: "Active", numeric: false },
  { value: "featured", label: "Featured", numeric: false },
];

const OPS = [
  { value: "contains", label: "contains" },
  { value: "not_contains", label: "does not contain" },
  { value: "equals", label: "equals" },
  { value: "not_equals", label: "not equals" },
  { value: "gt", label: ">" },
  { value: "gte", label: "≥" },
  { value: "lt", label: "<" },
  { value: "lte", label: "≤" },
  { value: "in", label: "in list" },
];

const ACTION_TYPES = [
  { value: "set_category", label: "Set category" },
  { value: "add_tags", label: "Add tags" },
  { value: "set_featured", label: "Set featured" },
  { value: "discount_percent", label: "Apply % discount" },
  { value: "discount_flat", label: "Apply flat discount (BDT)" },
  { value: "set_price", label: "Set price (BDT)" },
  { value: "deactivate_when_out_of_stock", label: "Deactivate when out of stock" },
  { value: "notify_low_stock", label: "Notify admins when low stock" },
  { value: "notify_admins", label: "Send admin push notification" },
];

type Draft = {
  id?: string;
  name: string;
  description: string;
  trigger: string;
  conditions: { field: string; op: string; value: any }[];
  actions: any[];
  enabled: boolean;
  priority: number;
};

function emptyDraft(): Draft {
  return {
    name: "",
    description: "",
    trigger: "product.created",
    conditions: [],
    actions: [{ type: "set_featured", featured: true }],
    enabled: true,
    priority: 100,
  };
}

function RulesPage() {
  const list = useServerFn(listRules);
  const upsert = useServerFn(upsertRule);
  const toggle = useServerFn(toggleRule);
  const del = useServerFn(deleteRule);
  const run = useServerFn(runRuleNow);

  const [rules, setRules] = useState<AdminRule[] | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [runResult, setRunResult] = useState<any | null>(null);

  function refresh() {
    list()
      .then(setRules)
      .catch((e: any) => toast.error(e.message));
  }
  useEffect(refresh, []);

  function openNew() {
    setEditing(emptyDraft());
  }
  function openEdit(r: AdminRule) {
    setEditing({
      id: r.id,
      name: r.name,
      description: r.description ?? "",
      trigger: r.trigger,
      conditions: (r.conditions ?? []) as any,
      actions: (r.actions ?? []) as any,
      enabled: r.enabled,
      priority: r.priority,
    });
  }

  async function save() {
    if (!editing) return;
    setSaving(true);
    try {
      await upsert({ data: editing as any });
      toast.success(editing.id ? "Rule updated" : "Rule created");
      setEditing(null);
      refresh();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(r: AdminRule) {
    try {
      await toggle({ data: { id: r.id, enabled: !r.enabled } });
      refresh();
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  async function handleDelete(r: AdminRule) {
    if (!confirm(`Delete rule "${r.name}"?`)) return;
    try {
      await del({ data: { id: r.id } });
      refresh();
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  async function handleRun(r: AdminRule, dryRun: boolean) {
    try {
      const res: any = await run({ data: { id: r.id, dryRun } });
      setRunResult({ rule: r.name, dryRun, ...res });
      toast.success(dryRun ? `Test: ${res.matched} match(es)` : `Ran on ${res.matched} product(s)`);
    } catch (e: any) {
      toast.error(e.message);
    }
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Automation"
        title={
          <span className="flex items-center gap-2">
            <Zap size={22} /> Custom Rules
          </span>
        }
        description="Rules react to product/order events. Auto-tag inbound products, run pricing campaigns on categories, and get pushed alerts on low stock. Every match is logged to Admin activity."
        actions={
          <button onClick={openNew} className="btn-elenorm inline-flex items-center gap-2">
            <Plus size={14} /> New rule
          </button>
        }
      />

      <div className="mt-6 border border-border">
        {rules === null ? (
          <AdminTableSkeleton rows={4} columns={5} />
        ) : rules.length === 0 ? (
          <AdminEmptyState
            icon={<Zap size={28} strokeWidth={1.5} />}
            title="No rules yet"
            description="Create one to auto-tag products, run pricing rules, or alert on low stock."
          />
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-neutral-50 text-left text-xs uppercase tracking-[0.1em] text-muted-foreground">
              <tr>
                <th className="p-3">Rule</th>
                <th className="p-3">Trigger</th>
                <th className="p-3">Conditions</th>
                <th className="p-3">Actions</th>
                <th className="p-3">Runs</th>
                <th className="p-3">Enabled</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0">
                  <td className="p-3">
                    <p className="font-medium">{r.name}</p>
                    {r.description && (
                      <p className="text-xs text-muted-foreground">{r.description}</p>
                    )}
                  </td>
                  <td className="p-3 text-xs uppercase tracking-[0.1em]">{r.trigger}</td>
                  <td className="p-3 text-xs">{(r.conditions ?? []).length || "—"}</td>
                  <td className="p-3 text-xs">{(r.actions ?? []).length}</td>
                  <td className="p-3 text-xs">
                    {r.run_count}
                    {r.last_run_at && (
                      <span className="text-muted-foreground">
                        {" "}
                        · {new Date(r.last_run_at).toLocaleString("en-BD")}
                      </span>
                    )}
                  </td>
                  <td className="p-3">
                    <button
                      onClick={() => handleToggle(r)}
                      className={`inline-block border px-2 py-0.5 text-xs uppercase tracking-[0.1em] ${r.enabled ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground"}`}
                    >
                      {r.enabled ? "On" : "Off"}
                    </button>
                  </td>
                  <td className="p-3 whitespace-nowrap text-right">
                    <button
                      onClick={() => handleRun(r, true)}
                      title="Test (dry run)"
                      className="ml-1 inline-flex items-center gap-1 px-2 py-1 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                    >
                      <TestTubes size={12} /> Test
                    </button>
                    <button
                      onClick={() => handleRun(r, false)}
                      title="Run now on all products"
                      className="ml-1 inline-flex items-center gap-1 px-2 py-1 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                    >
                      <Play size={12} /> Run
                    </button>
                    <button
                      onClick={() => openEdit(r)}
                      className="ml-1 inline-flex items-center gap-1 px-2 py-1 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                    >
                      <Pencil size={12} /> Edit
                    </button>
                    <button
                      onClick={() => handleDelete(r)}
                      className="ml-1 inline-flex items-center gap-1 px-2 py-1 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
                    >
                      <Trash2 size={12} /> Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {runResult && (
        <div className="mt-6 border border-border p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs uppercase tracking-[0.15em]">
              {runResult.dryRun ? "Test result" : "Run result"} · {runResult.rule}
            </p>
            <button
              type="button"
              onClick={() => setRunResult(null)}
              className="flex h-8 w-8 min-h-[32px] min-w-[32px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
              aria-label="Dismiss test result"
            >
              <X size={16} />
            </button>
          </div>
          <p className="mt-2 text-sm">
            {runResult.matched} matched · {runResult.ran ?? 0} actions ran
            {runResult.truncated && " (first 200 shown)"}
          </p>
          <pre className="mt-3 max-h-80 overflow-auto bg-neutral-50 p-3 text-xs">
            {JSON.stringify(runResult.results ?? [], null, 2)}
          </pre>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4">
          <div className="mt-8 w-full max-w-2xl border border-border bg-white p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-medium">{editing.id ? "Edit rule" : "New rule"}</h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="flex h-10 w-10 min-h-[40px] min-w-[40px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <label className="block">
                <span className="text-xs uppercase tracking-[0.15em]">Name</span>
                <input
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="mt-1 w-full border border-border px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="text-xs uppercase tracking-[0.15em]">Description (optional)</span>
                <input
                  value={editing.description}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className="mt-1 w-full border border-border px-3 py-2 text-sm"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs uppercase tracking-[0.15em]">Trigger</span>
                  <select
                    value={editing.trigger}
                    onChange={(e) => setEditing({ ...editing, trigger: e.target.value })}
                    className="mt-1 w-full border border-border bg-white px-3 py-2 text-sm"
                  >
                    {TRIGGERS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-xs uppercase tracking-[0.15em]">
                    Priority (lower runs first)
                  </span>
                  <input
                    type="number"
                    value={editing.priority}
                    onChange={(e) =>
                      setEditing({ ...editing, priority: Number(e.target.value) || 0 })
                    }
                    className="mt-1 w-full border border-border px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase tracking-[0.15em]">
                    Conditions (all must match)
                  </span>
                  <button
                    onClick={() =>
                      setEditing({
                        ...editing,
                        conditions: [
                          ...editing.conditions,
                          { field: "name", op: "contains", value: "" },
                        ],
                      })
                    }
                    className="text-xs uppercase tracking-[0.15em] underline"
                  >
                    + Add condition
                  </button>
                </div>
                <div className="mt-2 space-y-2">
                  {editing.conditions.length === 0 && (
                    <p className="text-xs text-muted-foreground">
                      No conditions — rule runs on every event.
                    </p>
                  )}
                  {editing.conditions.map((c, i) => (
                    <div key={i} className="grid grid-cols-[1fr_auto_1fr_auto] gap-2">
                      <select
                        value={c.field}
                        onChange={(e) => {
                          const nx = [...editing.conditions];
                          nx[i] = { ...c, field: e.target.value };
                          setEditing({ ...editing, conditions: nx });
                        }}
                        className="border border-border bg-white px-2 py-1 text-xs"
                      >
                        {FIELDS.map((f) => (
                          <option key={f.value} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={c.op}
                        onChange={(e) => {
                          const nx = [...editing.conditions];
                          nx[i] = { ...c, op: e.target.value };
                          setEditing({ ...editing, conditions: nx });
                        }}
                        className="border border-border bg-white px-2 py-1 text-xs"
                      >
                        {OPS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                      <input
                        value={String(c.value ?? "")}
                        onChange={(e) => {
                          const nx = [...editing.conditions];
                          nx[i] = { ...c, value: e.target.value };
                          setEditing({ ...editing, conditions: nx });
                        }}
                        placeholder="value"
                        className="border border-border px-2 py-1 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const nx = editing.conditions.filter((_, j) => j !== i);
                          setEditing({ ...editing, conditions: nx });
                        }}
                        className="flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
                        aria-label="Remove condition"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs uppercase tracking-[0.15em]">Actions</span>
                  <button
                    onClick={() =>
                      setEditing({
                        ...editing,
                        actions: [...editing.actions, { type: "set_featured", featured: true }],
                      })
                    }
                    className="text-xs uppercase tracking-[0.15em] underline"
                  >
                    + Add action
                  </button>
                </div>
                <div className="mt-2 space-y-2">
                  {editing.actions.map((a, i) => (
                    <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                      <select
                        value={a.type}
                        onChange={(e) => {
                          const nx = [...editing.actions];
                          nx[i] = { type: e.target.value };
                          setEditing({ ...editing, actions: nx });
                        }}
                        className="border border-border bg-white px-2 py-1 text-xs"
                      >
                        {ACTION_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                      <ActionParams
                        action={a}
                        onChange={(next) => {
                          const nx = [...editing.actions];
                          nx[i] = next;
                          setEditing({ ...editing, actions: nx });
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const nx = editing.actions.filter((_, j) => j !== i);
                          setEditing({ ...editing, actions: nx });
                        }}
                        className="flex h-7 w-7 min-h-[28px] min-w-[28px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
                        aria-label="Remove action"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={editing.enabled}
                  onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })}
                />
                Enabled
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => setEditing(null)}
                className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em]"
              >
                Cancel
              </button>
              <button
                disabled={saving || !editing.name.trim() || editing.actions.length === 0}
                onClick={save}
                className="btn-elenorm disabled:opacity-50"
              >
                {saving ? "Saving…" : editing.id ? "Save rule" : "Create rule"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminShell>
  );
}

function ActionParams({ action, onChange }: { action: any; onChange: (next: any) => void }) {
  switch (action.type) {
    case "set_category":
      return (
        <input
          placeholder="Category name"
          value={action.category ?? ""}
          onChange={(e) => onChange({ ...action, category: e.target.value })}
          className="border border-border px-2 py-1 text-xs"
        />
      );
    case "add_tags":
      return (
        <input
          placeholder="tag1, tag2"
          value={(action.tags ?? []).join(", ")}
          onChange={(e) =>
            onChange({
              ...action,
              tags: e.target.value
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
            })
          }
          className="border border-border px-2 py-1 text-xs"
        />
      );
    case "set_featured":
      return (
        <select
          value={action.featured ? "1" : "0"}
          onChange={(e) => onChange({ ...action, featured: e.target.value === "1" })}
          className="border border-border bg-white px-2 py-1 text-xs"
        >
          <option value="1">Featured</option>
          <option value="0">Not featured</option>
        </select>
      );
    case "discount_percent":
      return (
        <input
          type="number"
          placeholder="% off"
          value={action.percent ?? ""}
          onChange={(e) => onChange({ ...action, percent: Number(e.target.value) || 0 })}
          className="border border-border px-2 py-1 text-xs"
        />
      );
    case "discount_flat":
      return (
        <input
          type="number"
          placeholder="BDT off"
          value={action.amount_bdt ?? ""}
          onChange={(e) => onChange({ ...action, amount_bdt: Number(e.target.value) || 0 })}
          className="border border-border px-2 py-1 text-xs"
        />
      );
    case "set_price":
      return (
        <input
          type="number"
          placeholder="New price BDT"
          value={action.price_bdt ?? ""}
          onChange={(e) => onChange({ ...action, price_bdt: Number(e.target.value) || 0 })}
          className="border border-border px-2 py-1 text-xs"
        />
      );
    case "notify_low_stock":
      return (
        <input
          type="number"
          placeholder="Threshold"
          value={action.threshold ?? ""}
          onChange={(e) => onChange({ ...action, threshold: Number(e.target.value) || 0 })}
          className="border border-border px-2 py-1 text-xs"
        />
      );
    case "notify_admins":
      return (
        <div className="grid grid-cols-2 gap-1">
          <input
            placeholder="Title"
            value={action.title ?? ""}
            onChange={(e) => onChange({ ...action, title: e.target.value })}
            className="border border-border px-2 py-1 text-xs"
          />
          <input
            placeholder="Body"
            value={action.body ?? ""}
            onChange={(e) => onChange({ ...action, body: e.target.value })}
            className="border border-border px-2 py-1 text-xs"
          />
        </div>
      );
    default:
      return <span className="text-xs text-muted-foreground">no parameters</span>;
  }
}
