/**
 * Enterprise feature-flag console.
 *
 * - KPI strip: total / enabled / rollout / scheduled / archived.
 * - Search + category filter + status filter.
 * - Bulk enable / disable across selected rows.
 * - Per-flag drawer: rollout %, audience, schedule window, owner,
 *   description, archive, change history.
 * - Create new flag.
 *
 * Admin-only. Protected by the _authenticated layout.
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useMemo, useState } from "react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminStatCard } from "@/components/patterns/admin";
import { useAdminCaps } from "@/hooks/use-admin-caps";
import {
  bulkSetFeatureFlags,
  cloneFeatureFlag,
  createFeatureFlag,
  deleteFeatureFlag,
  exportFeatureFlags,
  getFeatureFlagHistory,
  importFeatureFlags,
  adminListFeatureFlags,
  setFeatureFlag,
  simulateFeatureFlag,
  type EvalResult,
  type FeatureAudience,
  type FeatureFlag,
  type FeatureVariant,
} from "@/lib/feature-flags.functions";
import {
  Archive,
  ArchiveRestore,
  Calendar,
  Copy,
  Download,
  Flag,
  FlaskConical,
  History,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  Upload,
  Users,
  X,
  Zap,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/features")({
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({
    q: typeof search.q === "string" ? search.q.slice(0, 120) : undefined,
  }),
  head: () => ({
    meta: [{ title: "Feature Flags — Admin — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: FeaturesPage,
  errorComponent: adminErrorComponent("feature flags"),
  notFoundComponent: AdminNotFound,
});

const CATEGORY_ORDER = ["storefront", "checkout", "ai", "crm", "admin", "auth", "general"];
type StatusFilter =
  "all" | "on" | "off" | "scheduled" | "rollout" | "archived" | "killed" | "variants";

function FeaturesPage() {
  const caps = useAdminCaps();
  const list = useServerFn(adminListFeatureFlags);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["feature-flags"], queryFn: () => list(), retry: 1 });

  const initialQ = Route.useSearch().q ?? "";
  const [search, setSearch] = useState(initialQ);
  const [category, setCategory] = useState<string>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showSimulator, setShowSimulator] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const flags = q.data ?? [];
  const now = Date.now();
  const stats = useMemo(() => {
    let enabled = 0,
      rollout = 0,
      scheduled = 0,
      archived = 0,
      killed = 0,
      variants = 0,
      impressions = 0;
    for (const f of flags) {
      if (f.archived) archived++;
      else if (f.enabled && !f.kill_switch) enabled++;
      if (f.kill_switch && !f.archived) killed++;
      if (!f.archived && f.rollout_percentage < 100 && f.rollout_percentage > 0) rollout++;
      if (!f.archived && (f.variants?.length ?? 0) > 0) variants++;
      impressions += f.impressions ?? 0;
      if (
        (f.enable_at && new Date(f.enable_at).getTime() > now) ||
        (f.disable_at && new Date(f.disable_at).getTime() > now)
      )
        scheduled++;
    }
    return {
      total: flags.length,
      enabled,
      rollout,
      scheduled,
      archived,
      killed,
      variants,
      impressions,
    };
  }, [flags, now]);

  const categories = useMemo(() => {
    const set = new Set(flags.map((f) => f.category));
    return [
      ...CATEGORY_ORDER.filter((c) => set.has(c)),
      ...[...set].filter((c) => !CATEGORY_ORDER.includes(c)),
    ];
  }, [flags]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const f of flags) for (const t of f.tags ?? []) set.add(t);
    return [...set].sort();
  }, [flags]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return flags.filter((f) => {
      if (category !== "all" && f.category !== category) return false;
      if (tagFilter !== "all" && !(f.tags ?? []).includes(tagFilter)) return false;
      if (status === "on" && (!f.enabled || f.archived || f.kill_switch)) return false;
      if (status === "off" && (f.enabled || f.archived || f.kill_switch)) return false;
      if (status === "archived" && !f.archived) return false;
      if (status === "killed" && !f.kill_switch) return false;
      if (status === "variants" && !((f.variants?.length ?? 0) > 0)) return false;
      if (
        status === "rollout" &&
        !(f.rollout_percentage > 0 && f.rollout_percentage < 100 && !f.archived)
      )
        return false;
      if (status === "scheduled") {
        const hasWindow =
          (f.enable_at && new Date(f.enable_at).getTime() > now) ||
          (f.disable_at && new Date(f.disable_at).getTime() > now);
        if (!hasWindow) return false;
      }
      if (
        s &&
        !f.key.toLowerCase().includes(s) &&
        !f.label.toLowerCase().includes(s) &&
        !(f.description ?? "").toLowerCase().includes(s) &&
        !(f.tags ?? []).some((t) => t.toLowerCase().includes(s))
      )
        return false;
      return true;
    });
  }, [flags, search, category, tagFilter, status, now]);

  const grouped = useMemo(() => {
    const m = new Map<string, FeatureFlag[]>();
    for (const f of filtered) {
      const arr = m.get(f.category) ?? [];
      arr.push(f);
      m.set(f.category, arr);
    }
    return m;
  }, [filtered]);

  const orderedCats = [
    ...CATEGORY_ORDER.filter((c) => grouped.has(c)),
    ...[...grouped.keys()].filter((c) => !CATEGORY_ORDER.includes(c)),
  ];

  function toggleSelect(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const bulk = useServerFn(bulkSetFeatureFlags);
  async function runBulk(enabled: boolean) {
    if (selected.size === 0) return;
    try {
      await bulk({ data: { keys: [...selected], enabled } });
      toast.success(`${selected.size} flag(s) ${enabled ? "enabled" : "disabled"}`);
      setSelected(new Set());
      qc.invalidateQueries({ queryKey: ["feature-flags"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  const openFlag = flags.find((f) => f.key === openKey) ?? null;

  if (!caps.loading && !caps.error && !caps.isAdmin) {
    return (
      <AdminShell>
        <AdminPageHeader
          eyebrow="Configuration"
          title="Feature flags"
          description="Only admins can manage feature flags."
        />
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <div className="max-w-6xl">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <AdminPageHeader
            eyebrow="Configuration"
            title={
              <span className="inline-flex items-center gap-3">
                <Flag size={20} />
                Feature flags
              </span>
            }
            description="Rollouts, audience targeting, schedules, and change history. Changes take effect within a minute."
          />
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setShowSimulator(true)}
              className="inline-flex items-center gap-2 border border-border px-4 py-2 text-xs uppercase tracking-[0.18em] hover:bg-neutral-50 transition"
              title="Preview how a flag evaluates for a given user"
            >
              <FlaskConical size={14} /> Simulator
            </button>
            <ExportButton />
            <button
              onClick={() => setShowImport(true)}
              className="inline-flex items-center gap-2 border border-border px-4 py-2 text-xs uppercase tracking-[0.18em] hover:bg-neutral-50 transition"
            >
              <Upload size={14} /> Import
            </button>
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-2 border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.18em] text-background hover:bg-background hover:text-foreground transition-colors"
            >
              <Plus size={14} /> New flag
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          <AdminStatCard label="Total" value={stats.total} />
          <AdminStatCard label="Enabled" value={stats.enabled} />
          <AdminStatCard label="Rollout" value={stats.rollout} />
          <AdminStatCard label="Scheduled" value={stats.scheduled} />
          <AdminStatCard label="Variants" value={stats.variants} />
          <AdminStatCard label="Killed" value={stats.killed} />
          <AdminStatCard label="Impressions" value={stats.impressions.toLocaleString()} />
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              placeholder="Search key, label, description…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full border border-border bg-white pl-9 pr-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="border border-border bg-white px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as StatusFilter)}
            className="border border-border bg-white px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          >
            <option value="all">Any status</option>
            <option value="on">Enabled</option>
            <option value="off">Disabled</option>
            <option value="rollout">Partial rollout</option>
            <option value="scheduled">Scheduled</option>
            <option value="variants">Multivariate</option>
            <option value="killed">Kill switch on</option>
            <option value="archived">Archived</option>
          </select>
          {allTags.length > 0 && (
            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              className="border border-border bg-white px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            >
              <option value="all">All tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>
          )}
        </div>

        {selected.size > 0 && (
          <div className="mt-3 flex items-center gap-2 border border-foreground bg-neutral-50 px-3 py-2 text-xs">
            <span className="font-medium">{selected.size} selected</span>
            <button
              onClick={() => runBulk(true)}
              className="border border-foreground bg-foreground px-3 py-1 text-background hover:bg-background hover:text-foreground transition"
            >
              Enable
            </button>
            <button
              onClick={() => runBulk(false)}
              className="border border-foreground px-3 py-1 hover:bg-foreground hover:text-background transition"
            >
              Disable
            </button>
            <button
              onClick={() => setSelected(new Set())}
              className="ml-auto text-muted-foreground hover:text-foreground"
            >
              Clear
            </button>
          </div>
        )}

        {q.isLoading && <p className="mt-6 text-sm text-muted-foreground">Loading…</p>}
        {q.error && (
          <div className="mt-6 border border-red-600 bg-red-50 p-4 text-sm text-red-800">
            {q.error instanceof Error ? q.error.message : "Failed to load"}
          </div>
        )}

        {!q.isLoading && filtered.length === 0 && (
          <p className="mt-8 text-sm text-muted-foreground">No flags match these filters.</p>
        )}

        {orderedCats.map((cat) => (
          <section key={cat} className="mt-6">
            <h2 className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              {cat}
            </h2>
            <div className="mt-2 divide-y divide-border border border-border bg-white">
              {(grouped.get(cat) ?? []).map((f) => (
                <FlagRow
                  key={f.key}
                  flag={f}
                  selected={selected.has(f.key)}
                  onToggleSelect={() => toggleSelect(f.key)}
                  onOpen={() => setOpenKey(f.key)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      {openFlag && <FlagDrawer flag={openFlag} onClose={() => setOpenKey(null)} allFlags={flags} />}
      {showCreate && <CreateFlagDialog onClose={() => setShowCreate(false)} />}
      {showSimulator && <SimulatorDialog flags={flags} onClose={() => setShowSimulator(false)} />}
      {showImport && <ImportDialog onClose={() => setShowImport(false)} />}
    </AdminShell>
  );
}

function ExportButton() {
  const exp = useServerFn(exportFeatureFlags);
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const bundle = await exp();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `feature-flags-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${bundle.flags.length} flags`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button
      onClick={run}
      disabled={busy}
      className="inline-flex items-center gap-2 border border-border px-4 py-2 text-xs uppercase tracking-[0.18em] hover:bg-neutral-50 transition disabled:opacity-50"
    >
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Export
    </button>
  );
}

function FlagRow({
  flag,
  selected,
  onToggleSelect,
  onOpen,
}: {
  flag: FeatureFlag;
  selected: boolean;
  onToggleSelect: () => void;
  onOpen: () => void;
}) {
  const save = useServerFn(setFeatureFlag);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    try {
      await save({ data: { key: flag.key, enabled: !flag.enabled } });
      qc.invalidateQueries({ queryKey: ["feature-flags"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  const now = Date.now();
  const scheduled =
    (flag.enable_at && new Date(flag.enable_at).getTime() > now) ||
    (flag.disable_at && new Date(flag.disable_at).getTime() > now);

  return (
    <div className="flex items-start gap-3 p-4 hover:bg-neutral-50">
      <input
        type="checkbox"
        checked={selected}
        onChange={onToggleSelect}
        className="mt-1"
        aria-label={`Select ${flag.label}`}
      />
      <button onClick={onOpen} className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-sm font-medium">{flag.label}</p>
          {flag.coming_soon && (
            <span className="border border-amber-600 bg-amber-50 px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-amber-800">
              Coming Soon
            </span>
          )}
          {flag.archived && (
            <span className="border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-muted-foreground">
              Archived
            </span>
          )}
          {flag.rollout_percentage < 100 && flag.rollout_percentage > 0 && !flag.archived && (
            <span className="border border-foreground px-1.5 py-0.5 text-[9px] uppercase tracking-widest">
              {flag.rollout_percentage}%
            </span>
          )}
          {flag.audience !== "all" && (
            <span className="inline-flex items-center gap-1 border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-muted-foreground">
              <Users size={9} /> {flag.audience}
            </span>
          )}
          {scheduled && (
            <span className="inline-flex items-center gap-1 border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-muted-foreground">
              <Calendar size={9} /> scheduled
            </span>
          )}
          {flag.kill_switch && (
            <span className="inline-flex items-center gap-1 border border-red-600 bg-red-50 px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-red-700">
              <ShieldAlert size={9} /> killed
            </span>
          )}
          {(flag.variants?.length ?? 0) > 0 && (
            <span className="inline-flex items-center gap-1 border border-foreground px-1.5 py-0.5 text-[9px] uppercase tracking-widest">
              <Zap size={9} /> {flag.variants.length} variants
            </span>
          )}
          {(flag.tags ?? []).slice(0, 3).map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1 border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-muted-foreground"
            >
              <Tag size={9} /> {t}
            </span>
          ))}
        </div>
        {flag.description && (
          <p className="mt-1 text-xs text-muted-foreground">{flag.description}</p>
        )}
        <p className="mt-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
          <code>{flag.key}</code>
          {flag.owner ? <span className="ml-2">· owner: {flag.owner}</span> : null}
        </p>
      </button>
      <div className="flex items-center gap-2">
        {busy && <Loader2 size={14} className="animate-spin text-muted-foreground" />}
        <button
          type="button"
          onClick={toggle}
          disabled={busy || flag.archived || flag.coming_soon}
          aria-pressed={flag.enabled && !flag.archived && !flag.coming_soon}
          aria-label={flag.enabled ? "Disable" : "Enable"}
          title={flag.coming_soon ? "Not yet implemented — cannot toggle" : undefined}
          className={`relative inline-flex h-6 w-11 items-center border transition ${
            flag.enabled && !flag.archived && !flag.coming_soon
              ? "border-foreground bg-foreground"
              : "border-border bg-neutral-100"
          } disabled:opacity-50`}
        >
          <span
            className={`inline-block h-4 w-4 bg-white transition-transform ${
              flag.enabled && !flag.archived && !flag.coming_soon
                ? "translate-x-6"
                : "translate-x-1"
            }`}
          />
        </button>
      </div>
    </div>
  );
}

function FlagDrawer({
  flag,
  onClose,
  allFlags,
}: {
  flag: FeatureFlag;
  onClose: () => void;
  allFlags: FeatureFlag[];
}) {
  const save = useServerFn(setFeatureFlag);
  const historyFn = useServerFn(getFeatureFlagHistory);
  const clone = useServerFn(cloneFeatureFlag);
  const del = useServerFn(deleteFeatureFlag);
  const qc = useQueryClient();
  const [rollout, setRollout] = useState(flag.rollout_percentage);
  const [audience, setAudience] = useState<FeatureAudience>(flag.audience);
  const [enableAt, setEnableAt] = useState(flag.enable_at ?? "");
  const [disableAt, setDisableAt] = useState(flag.disable_at ?? "");
  const [owner, setOwner] = useState(flag.owner ?? "");
  const [description, setDescription] = useState(flag.description ?? "");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<"basic" | "targeting" | "variants" | "advanced">("basic");

  const history = useQuery({
    queryKey: ["feature-flag-history", flag.key],
    queryFn: () => historyFn({ data: { key: flag.key } }),
  });

  function toIsoOrNull(v: string): string | null {
    if (!v) return null;
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  async function persist(patch: Record<string, any>) {
    setSaving(true);
    try {
      await save({ data: { key: flag.key, ...patch } });
      qc.invalidateQueries({ queryKey: ["feature-flags"] });
      qc.invalidateQueries({ queryKey: ["feature-flag-history", flag.key] });
      toast.success("Saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true">
      <button aria-label="Close" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative ml-auto flex h-full w-full max-w-lg flex-col overflow-y-auto border-l border-border bg-white">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border bg-white p-4">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
              {flag.category}
            </p>
            <h2 className="mt-1 text-lg font-medium truncate">{flag.label}</h2>
            <p className="mt-1 text-[10px] uppercase tracking-widest text-muted-foreground">
              <code>{flag.key}</code>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
          >
            <X size={16} />
          </button>
        </div>

        <div className="sticky top-[85px] z-10 flex gap-1 border-b border-border bg-white px-4 py-2 text-[10px] uppercase tracking-widest">
          {(["basic", "targeting", "variants", "advanced"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-2 py-1 border ${
                tab === t
                  ? "border-foreground bg-foreground text-background"
                  : "border-border hover:bg-neutral-50"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="p-4 space-y-6">
          {tab === "basic" && (
            <>
              <section>
                <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                  Description
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() =>
                    description !== (flag.description ?? "") && persist({ description })
                  }
                  rows={2}
                  className="mt-2 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                />
              </section>

              <section>
                <div className="flex items-center justify-between">
                  <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                    Rollout percentage
                  </label>
                  <span className="text-sm font-medium">{rollout}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={rollout}
                  onChange={(e) => setRollout(Number(e.target.value))}
                  onMouseUp={() =>
                    rollout !== flag.rollout_percentage && persist({ rollout_percentage: rollout })
                  }
                  onTouchEnd={() =>
                    rollout !== flag.rollout_percentage && persist({ rollout_percentage: rollout })
                  }
                  className="mt-2 w-full"
                />
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Deterministic per user id. 0% off, 100% everyone.
                </p>
              </section>

              <section>
                <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                  Audience
                </label>
                <select
                  value={audience}
                  onChange={(e) => {
                    const v = e.target.value as FeatureAudience;
                    setAudience(v);
                    persist({ audience: v });
                  }}
                  className="mt-2 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                >
                  <option value="all">Everyone</option>
                  <option value="anon">Signed-out visitors only</option>
                  <option value="authenticated">Signed-in customers</option>
                  <option value="staff">Staff only</option>
                  <option value="admin">Admins only</option>
                </select>
              </section>

              <section className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                    Enable at
                  </label>
                  <input
                    type="datetime-local"
                    value={enableAt ? new Date(enableAt).toISOString().slice(0, 16) : ""}
                    onChange={(e) => setEnableAt(e.target.value)}
                    onBlur={() => persist({ enable_at: toIsoOrNull(enableAt) })}
                    className="mt-2 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                  />
                </div>
                <div>
                  <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                    Disable at
                  </label>
                  <input
                    type="datetime-local"
                    value={disableAt ? new Date(disableAt).toISOString().slice(0, 16) : ""}
                    onChange={(e) => setDisableAt(e.target.value)}
                    onBlur={() => persist({ disable_at: toIsoOrNull(disableAt) })}
                    className="mt-2 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                  />
                </div>
              </section>

              <section>
                <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
                  Owner
                </label>
                <input
                  type="text"
                  placeholder="team or person accountable"
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  onBlur={() => owner !== (flag.owner ?? "") && persist({ owner: owner || null })}
                  className="mt-2 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                />
              </section>

              <section className="flex items-center justify-between border-t border-border pt-4">
                <div>
                  <p className="text-sm font-medium">Archive flag</p>
                  <p className="text-xs text-muted-foreground">
                    Hidden from evaluation without deleting history.
                  </p>
                </div>
                <button
                  onClick={() => persist({ archived: !flag.archived })}
                  className="inline-flex items-center gap-1 border border-foreground px-3 py-1.5 text-xs uppercase tracking-widest hover:bg-foreground hover:text-background transition"
                >
                  {flag.archived ? (
                    <>
                      <ArchiveRestore size={12} /> Restore
                    </>
                  ) : (
                    <>
                      <Archive size={12} /> Archive
                    </>
                  )}
                </button>
              </section>
            </>
          )}

          {tab === "targeting" && (
            <TargetingPanel flag={flag} persist={persist} allFlags={allFlags} />
          )}
          {tab === "variants" && <VariantsPanel flag={flag} persist={persist} />}
          {tab === "advanced" && (
            <AdvancedPanel
              flag={flag}
              persist={persist}
              onClone={async () => {
                const newKey = window.prompt("New flag key", `${flag.key}_copy`);
                if (!newKey) return;
                try {
                  await clone({ data: { sourceKey: flag.key, newKey } });
                  qc.invalidateQueries({ queryKey: ["feature-flags"] });
                  toast.success(`Cloned to ${newKey}`);
                  onClose();
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Clone failed");
                }
              }}
              onDelete={async () => {
                if (!window.confirm(`Delete "${flag.key}"? This cannot be undone.`)) return;
                try {
                  await del({ data: { key: flag.key } });
                  qc.invalidateQueries({ queryKey: ["feature-flags"] });
                  toast.success("Deleted");
                  onClose();
                } catch (e) {
                  toast.error(e instanceof Error ? e.message : "Delete failed");
                }
              }}
            />
          )}

          <section>
            <div className="flex items-center gap-2 border-t border-border pt-4">
              <History size={14} />
              <h3 className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                Change history
              </h3>
              {saving && <Loader2 size={12} className="animate-spin text-muted-foreground" />}
            </div>
            {history.isLoading && <p className="mt-2 text-xs text-muted-foreground">Loading…</p>}
            {history.data && history.data.length === 0 && (
              <p className="mt-2 text-xs text-muted-foreground">No changes yet.</p>
            )}
            <ul className="mt-2 space-y-2">
              {(history.data ?? []).map((h) => (
                <li key={h.id} className="border border-border p-2 text-xs">
                  <p className="text-muted-foreground">{new Date(h.changed_at).toLocaleString()}</p>
                  <ul className="mt-1 space-y-0.5">
                    {h.diff &&
                      Object.entries(h.diff).map(([k, v]) => (
                        <li key={k} className="font-mono text-[11px]">
                          <span className="text-muted-foreground">{k}:</span>{" "}
                          <span className="line-through opacity-60">{JSON.stringify(v.from)}</span>{" "}
                          → <span>{JSON.stringify(v.to)}</span>
                        </li>
                      ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

function CreateFlagDialog({ onClose }: { onClose: () => void }) {
  const create = useServerFn(createFeatureFlag);
  const qc = useQueryClient();
  const [key, setKey] = useState("");
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState("general");
  const [description, setDescription] = useState("");
  const [audience, setAudience] = useState<FeatureAudience>("all");
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await create({
        data: {
          key: key.trim().toLowerCase(),
          label: label.trim(),
          category: category.trim() || "general",
          description: description.trim() || undefined,
          audience,
          enabled: false,
          rollout_percentage: 0,
        },
      });
      toast.success("Flag created (disabled). Toggle when ready.");
      qc.invalidateQueries({ queryKey: ["feature-flags"] });
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <button aria-label="Close" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <form
        onSubmit={submit}
        className="relative w-full max-w-md border border-border bg-white p-5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-medium">New feature flag</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
          >
            <X size={16} />
          </button>
        </div>
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Key</label>
          <input
            required
            value={key}
            onChange={(e) => setKey(e.target.value)}
            pattern="[a-z0-9_]+"
            placeholder="my_new_feature"
            className="mt-1 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          />
          <p className="mt-1 text-[10px] text-muted-foreground">
            lowercase letters, numbers, underscore
          </p>
        </div>
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">Label</label>
          <input
            required
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="mt-1 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          />
        </div>
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
            Category
          </label>
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="mt-1 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          />
        </div>
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
            Description
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className="mt-1 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          />
        </div>
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
            Audience
          </label>
          <select
            value={audience}
            onChange={(e) => setAudience(e.target.value as FeatureAudience)}
            className="mt-1 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          >
            <option value="all">Everyone</option>
            <option value="anon">Signed-out visitors only</option>
            <option value="authenticated">Signed-in customers</option>
            <option value="staff">Staff only</option>
            <option value="admin">Admins only</option>
          </select>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="border border-border px-4 py-2 text-xs uppercase tracking-widest hover:bg-neutral-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !key || !label}
            className="inline-flex items-center gap-2 border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-widest text-background hover:bg-background hover:text-foreground transition disabled:opacity-50"
          >
            {saving && <Loader2 size={12} className="animate-spin" />}
            Create
          </button>
        </div>
      </form>
    </div>
  );
}

// ============= v2 tab panels & dialogs =============

function ListEditor({
  label,
  help,
  values,
  onChange,
}: {
  label: string;
  help?: string;
  values: string[];
  onChange: (v: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  function add() {
    const v = draft.trim();
    if (!v || values.includes(v)) return;
    onChange([...values, v]);
    setDraft("");
  }
  return (
    <div>
      <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">{label}</label>
      {help && <p className="mt-1 text-[11px] text-muted-foreground">{help}</p>}
      <div className="mt-2 flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
          className="flex-1 border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          placeholder="Type and press Enter"
        />
        <button
          onClick={add}
          className="border border-foreground bg-foreground px-3 py-1 text-xs uppercase tracking-widest text-background"
        >
          Add
        </button>
      </div>
      {values.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {values.map((v) => (
            <span
              key={v}
              className="inline-flex items-center gap-1 border border-border px-2 py-1 text-[11px] font-mono"
            >
              {v}
              <button
                onClick={() => onChange(values.filter((x) => x !== v))}
                aria-label={`Remove ${v}`}
                className="text-muted-foreground hover:text-foreground"
              >
                <X size={10} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function TargetingPanel({
  flag,
  persist,
  allFlags,
}: {
  flag: FeatureFlag;
  persist: (patch: Record<string, any>) => Promise<void>;
  allFlags: FeatureFlag[];
}) {
  return (
    <div className="space-y-6">
      <ListEditor
        label="Allowlist — user IDs"
        help="These users always see the flag ON, ignoring rollout."
        values={flag.allowlist_user_ids ?? []}
        onChange={(v) => persist({ allowlist_user_ids: v })}
      />
      <ListEditor
        label="Blocklist — user IDs"
        help="These users always see the flag OFF."
        values={flag.blocklist_user_ids ?? []}
        onChange={(v) => persist({ blocklist_user_ids: v })}
      />
      <ListEditor
        label="Allowlist — emails"
        values={flag.allowlist_emails ?? []}
        onChange={(v) => persist({ allowlist_emails: v.map((x) => x.toLowerCase()) })}
      />
      <ListEditor
        label="Blocklist — emails"
        values={flag.blocklist_emails ?? []}
        onChange={(v) => persist({ blocklist_emails: v.map((x) => x.toLowerCase()) })}
      />

      <section>
        <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
          Prerequisites
        </label>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Only evaluate when these flags are also enabled.
        </p>
        <div className="mt-2 space-y-1 max-h-56 overflow-y-auto border border-border p-2">
          {allFlags
            .filter((f) => f.key !== flag.key && !f.archived)
            .map((f) => {
              const checked = (flag.prerequisites ?? []).includes(f.key);
              return (
                <label key={f.key} className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const cur = flag.prerequisites ?? [];
                      const next = checked ? cur.filter((k) => k !== f.key) : [...cur, f.key];
                      persist({ prerequisites: next });
                    }}
                  />
                  <span className="font-mono">{f.key}</span>
                  <span className="text-muted-foreground truncate">— {f.label}</span>
                </label>
              );
            })}
        </div>
      </section>
    </div>
  );
}

function VariantsPanel({
  flag,
  persist,
}: {
  flag: FeatureFlag;
  persist: (patch: Record<string, any>) => Promise<void>;
}) {
  const [variants, setVariants] = useState<FeatureVariant[]>(flag.variants ?? []);
  const [defaultVariant, setDefaultVariant] = useState(flag.default_variant ?? "");
  const total = variants.reduce((a, v) => a + (Number(v.weight) || 0), 0);

  function update(i: number, patch: Partial<FeatureVariant>) {
    setVariants((prev) => prev.map((v, idx) => (idx === i ? { ...v, ...patch } : v)));
  }
  function add() {
    setVariants((prev) => [...prev, { name: `variant_${prev.length + 1}`, weight: 0 }]);
  }
  function remove(i: number) {
    setVariants((prev) => prev.filter((_, idx) => idx !== i));
  }
  async function save() {
    await persist({ variants, default_variant: defaultVariant || null });
    toast.success("Variants saved");
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-medium">Multivariate</h3>
          <p className="text-[11px] text-muted-foreground">
            Weights are proportional; total right now is {total}.
          </p>
        </div>
        <button
          onClick={add}
          className="inline-flex items-center gap-1 border border-foreground px-2 py-1 text-[11px] uppercase tracking-widest"
        >
          <Plus size={12} /> Variant
        </button>
      </div>

      {variants.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No variants defined — flag behaves as a simple boolean.
        </p>
      )}

      <div className="space-y-2">
        {variants.map((v, i) => (
          <div key={i} className="grid grid-cols-[1fr_80px_auto] gap-2 items-center">
            <input
              value={v.name}
              onChange={(e) => update(i, { name: e.target.value })}
              placeholder="variant name"
              className="border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            />
            <input
              type="number"
              min={0}
              value={v.weight}
              onChange={(e) => update(i, { weight: Number(e.target.value) })}
              className="border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground text-right"
            />
            <button onClick={() => remove(i)} aria-label="Remove" className="p-2">
              <X size={14} />
            </button>
          </div>
        ))}
      </div>

      {variants.length > 0 && (
        <div>
          <label className="text-xs uppercase tracking-[0.18em] text-muted-foreground">
            Default variant
          </label>
          <select
            value={defaultVariant}
            onChange={(e) => setDefaultVariant(e.target.value)}
            className="mt-2 w-full border border-border bg-white p-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          >
            <option value="">— none —</option>
            {variants.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <button
        onClick={save}
        className="w-full border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.2em] text-background"
      >
        Save variants
      </button>
    </div>
  );
}

function AdvancedPanel({
  flag,
  persist,
  onClone,
  onDelete,
}: {
  flag: FeatureFlag;
  persist: (patch: Record<string, any>) => Promise<void>;
  onClone: () => void;
  onDelete: () => void;
}) {
  const [killReason, setKillReason] = useState(flag.kill_reason ?? "");
  const [tags, setTags] = useState<string[]>(flag.tags ?? []);
  return (
    <div className="space-y-6">
      <section className="border border-red-600 bg-red-50 p-3">
        <div className="flex items-center gap-2">
          <ShieldAlert size={14} className="text-red-700" />
          <h3 className="text-sm font-medium text-red-800">Kill switch</h3>
        </div>
        <p className="mt-1 text-[11px] text-red-700">
          When on, this flag evaluates OFF for everyone regardless of rules.
        </p>
        <div className="mt-2 flex items-center gap-2">
          <button
            onClick={() =>
              persist({ kill_switch: !flag.kill_switch, kill_reason: killReason || null })
            }
            className={`px-3 py-1 text-xs uppercase tracking-widest border ${
              flag.kill_switch
                ? "border-red-700 bg-red-700 text-white"
                : "border-red-700 text-red-700"
            }`}
          >
            {flag.kill_switch ? "Deactivate" : "Activate"}
          </button>
          <input
            value={killReason}
            onChange={(e) => setKillReason(e.target.value)}
            onBlur={() => persist({ kill_reason: killReason || null })}
            placeholder="Reason (audit trail)"
            className="flex-1 border border-red-300 bg-white p-1.5 text-xs outline-none focus:border-red-700"
          />
        </div>
      </section>

      <ListEditor
        label="Tags"
        help="Used for filtering and grouping in the console."
        values={tags}
        onChange={(v) => {
          setTags(v);
          persist({ tags: v });
        }}
      />

      <section className="grid grid-cols-2 gap-3 text-xs">
        <div className="border border-border p-2">
          <p className="text-muted-foreground uppercase tracking-widest text-[10px]">Impressions</p>
          <p className="mt-1 text-lg font-medium">{(flag.impressions ?? 0).toLocaleString()}</p>
        </div>
        <div className="border border-border p-2">
          <p className="text-muted-foreground uppercase tracking-widest text-[10px]">
            Last evaluated
          </p>
          <p className="mt-1 text-[11px]">
            {flag.last_evaluated_at ? new Date(flag.last_evaluated_at).toLocaleString() : "Never"}
          </p>
        </div>
      </section>

      <section className="flex flex-col gap-2 border-t border-border pt-4">
        <button
          onClick={onClone}
          className="inline-flex items-center justify-center gap-2 border border-foreground px-3 py-2 text-xs uppercase tracking-widest hover:bg-foreground hover:text-background transition"
        >
          <Copy size={12} /> Clone flag
        </button>
        <button
          onClick={onDelete}
          className="inline-flex items-center justify-center gap-2 border border-red-600 px-3 py-2 text-xs uppercase tracking-widest text-red-700 hover:bg-red-600 hover:text-white transition"
        >
          <Trash2 size={12} /> Delete permanently
        </button>
      </section>
    </div>
  );
}

function SimulatorDialog({ flags, onClose }: { flags: FeatureFlag[]; onClose: () => void }) {
  const run = useServerFn(simulateFeatureFlag);
  const [key, setKey] = useState(flags[0]?.key ?? "");
  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<EvalResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function simulate() {
    if (!key) return;
    setBusy(true);
    try {
      const r = await run({
        data: {
          key,
          user_id: userId || null,
          email: email || null,
        },
      });
      setResult(r);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Simulation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <button className="absolute inset-0 bg-black/40" onClick={onClose} aria-label="Close" />
      <div className="relative w-full max-w-md border border-border bg-white p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FlaskConical size={16} />
            <h2 className="text-sm font-medium uppercase tracking-widest">Simulator</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
          >
            <X size={16} />
          </button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Preview how a flag evaluates for a specific identity.
        </p>

        <div className="mt-4 space-y-3">
          <div>
            <label className="text-[10px] uppercase tracking-widest text-muted-foreground">
              Flag
            </label>
            <select
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="mt-1 w-full border border-border bg-white p-2 text-sm"
            >
              {flags.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label} — {f.key}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] uppercase tracking-widest text-muted-foreground">
              User ID (UUID)
            </label>
            <input
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="optional"
              className="mt-1 w-full border border-border bg-white p-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="text-[10px] uppercase tracking-widest text-muted-foreground">
              Email
            </label>
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="optional"
              className="mt-1 w-full border border-border bg-white p-2 text-sm"
            />
          </div>
          <button
            onClick={simulate}
            disabled={busy || !key}
            className="w-full border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.2em] text-background disabled:opacity-50"
          >
            {busy ? "Evaluating…" : "Simulate"}
          </button>
        </div>

        {result && (
          <div className="mt-4 border border-border p-3 text-xs">
            <p>
              <span className="text-muted-foreground uppercase tracking-widest text-[10px]">
                Enabled:{" "}
              </span>
              <span
                className={
                  result.enabled ? "text-green-700 font-medium" : "text-red-700 font-medium"
                }
              >
                {result.enabled ? "YES" : "NO"}
              </span>
            </p>
            <p className="mt-1">
              <span className="text-muted-foreground uppercase tracking-widest text-[10px]">
                Variant:{" "}
              </span>
              <span className="font-mono">{result.variant ?? "—"}</span>
            </p>
            <p className="mt-1">
              <span className="text-muted-foreground uppercase tracking-widest text-[10px]">
                Reason:{" "}
              </span>
              <span className="font-mono">{result.reason}</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  const imp = useServerFn(importFeatureFlags);
  const qc = useQueryClient();
  const [mode, setMode] = useState<"upsert" | "replace">("upsert");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const parsed = JSON.parse(text);
      const flags = Array.isArray(parsed?.flags) ? parsed.flags : parsed;
      if (!Array.isArray(flags)) throw new Error("Expected an array of flags or { flags: [...] }");
      const res = await imp({ data: { mode, flags } });
      toast.success(`Imported ${res.imported} flags`);
      qc.invalidateQueries({ queryKey: ["feature-flags"] });
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
    >
      <button className="absolute inset-0 bg-black/40" onClick={onClose} aria-label="Close" />
      <div className="relative w-full max-w-lg border border-border bg-white p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Upload size={16} />
            <h2 className="text-sm font-medium uppercase tracking-widest">Import flags</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 min-h-[36px] min-w-[36px] items-center justify-center text-muted-foreground transition-colors hover:text-foreground touch-manipulation"
          >
            <X size={16} />
          </button>
        </div>

        <div className="mt-4">
          <label className="text-[10px] uppercase tracking-widest text-muted-foreground">
            Mode
          </label>
          <div className="mt-1 flex gap-2 text-xs">
            <label className="inline-flex items-center gap-2">
              <input type="radio" checked={mode === "upsert"} onChange={() => setMode("upsert")} />
              Upsert (safe)
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="radio"
                checked={mode === "replace"}
                onChange={() => setMode("replace")}
              />
              Replace (archive missing)
            </label>
          </div>
        </div>

        <div className="mt-3">
          <label className="text-[10px] uppercase tracking-widest text-muted-foreground">
            JSON
          </label>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={10}
            placeholder='{ "flags": [ ... ] }'
            className="mt-1 w-full border border-border bg-white p-2 text-xs font-mono outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
          />
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="border border-border px-3 py-2 text-xs uppercase tracking-widest"
          >
            Cancel
          </button>
          <button
            onClick={run}
            disabled={busy || !text.trim()}
            className="inline-flex items-center gap-2 border border-foreground bg-foreground px-3 py-2 text-xs uppercase tracking-widest text-background disabled:opacity-50"
          >
            {busy && <Loader2 size={12} className="animate-spin" />} Import
          </button>
        </div>
      </div>
    </div>
  );
}
