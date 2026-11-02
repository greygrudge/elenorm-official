/**
 * Manage the trust badges shown at checkout (secure payment, easy returns, etc.).
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminTableSkeleton, AdminEmptyState } from "@/components/patterns/admin";
import { ShieldCheck } from "lucide-react";
import {
  adminListTrustBadges,
  adminUpsertTrustBadge,
  adminDeleteTrustBadge,
  adminReorderTrustBadges,
  type TrustBadge,
  type TrustBadgeLocation,
} from "@/lib/trust-badges.functions";
import { resolveTrustIcon, TRUST_ICONS } from "@/components/trust-badges";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/admin/trust-badges")({
  head: () => ({
    meta: [{ title: "Trust Badges — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: TrustBadgesAdminPage,
  errorComponent: adminErrorComponent("trust badges"),
  notFoundComponent: AdminNotFound,
});

const LOCATIONS: TrustBadgeLocation[] = ["homepage", "product", "cart", "checkout", "footer"];

type Draft = {
  id?: string;
  title: string;
  description: string;
  icon_name: string;
  link_url: string;
  locations: TrustBadgeLocation[];
  display_order: number;
  enabled: boolean;
};

const EMPTY_DRAFT: Draft = {
  title: "",
  description: "",
  icon_name: "ShieldCheck",
  link_url: "",
  locations: ["homepage"],
  display_order: 0,
  enabled: true,
};

function TrustBadgesAdminPage() {
  const list = useServerFn(adminListTrustBadges);
  const save = useServerFn(adminUpsertTrustBadge);
  const del = useServerFn(adminDeleteTrustBadge);
  const reorder = useServerFn(adminReorderTrustBadges);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin-trust-badges"], queryFn: () => list() });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "active" | "disabled">("all");
  const [editing, setEditing] = useState<Draft | null>(null);

  const rows = useMemo(() => {
    const all = (q.data ?? []) as TrustBadge[];
    return all
      .filter((b) => (filter === "active" ? b.enabled : filter === "disabled" ? !b.enabled : true))
      .filter(
        (b) =>
          !search.trim() ||
          b.title.toLowerCase().includes(search.toLowerCase()) ||
          b.description.toLowerCase().includes(search.toLowerCase()),
      );
  }, [q.data, search, filter]);

  async function persist(draft: Draft) {
    try {
      await save({
        data: {
          id: draft.id,
          title: draft.title.trim(),
          description: draft.description.trim(),
          icon_name: draft.icon_name,
          link_url: draft.link_url.trim() || null,
          locations: draft.locations,
          display_order: draft.display_order,
          enabled: draft.enabled,
        },
      });
      toast.success(draft.id ? "Badge updated" : "Badge created");
      setEditing(null);
      qc.invalidateQueries({ queryKey: ["admin-trust-badges"] });
      qc.invalidateQueries({ queryKey: ["trust-badges"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this trust badge?")) return;
    try {
      await del({ data: { id } });
      toast.success("Deleted");
      qc.invalidateQueries({ queryKey: ["admin-trust-badges"] });
      qc.invalidateQueries({ queryKey: ["trust-badges"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  async function duplicate(b: TrustBadge) {
    setEditing({
      title: `${b.title} (copy)`,
      description: b.description,
      icon_name: b.icon_name,
      link_url: b.link_url ?? "",
      locations: b.locations as TrustBadgeLocation[],
      display_order: b.display_order + 1,
      enabled: b.enabled,
    });
  }

  async function move(i: number, dir: -1 | 1) {
    const list = (q.data ?? []) as TrustBadge[];
    const arr = [...list];
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
    try {
      await reorder({ data: { ids: arr.map((b) => b.id) } });
      qc.invalidateQueries({ queryKey: ["admin-trust-badges"] });
      qc.invalidateQueries({ queryKey: ["trust-badges"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Reorder failed");
    }
  }

  async function toggle(b: TrustBadge) {
    try {
      await save({
        data: {
          id: b.id,
          title: b.title,
          description: b.description,
          icon_name: b.icon_name,
          link_url: b.link_url,
          locations: b.locations as any,
          display_order: b.display_order,
          enabled: !b.enabled,
        },
      });
      qc.invalidateQueries({ queryKey: ["admin-trust-badges"] });
      qc.invalidateQueries({ queryKey: ["trust-badges"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Storefront"
        title="Trust Badges"
        description="Admin-managed guarantees shown across the storefront. Grayscale flat design, no color pickers."
        actions={
          <button onClick={() => setEditing({ ...EMPTY_DRAFT })} className="btn-elenorm">
            + New badge
          </button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search badges…"
          className="flex-1 min-w-[12rem] border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
        />
        <div className="flex border border-border">
          {(["all", "active", "disabled"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-2 text-xs uppercase tracking-[0.15em] ${filter === f ? "bg-foreground text-background" : "hover:bg-neutral-100"}`}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {q.isLoading ? (
        <AdminTableSkeleton rows={4} columns={3} />
      ) : rows.length === 0 ? (
        <AdminEmptyState
          icon={<ShieldCheck size={28} strokeWidth={1.5} />}
          title="No trust badges yet"
          description="Click + New badge to add reassurance badges (secure payment, easy returns, etc.) at checkout and product pages."
        />
      ) : (
        <div className="border border-border">
          {rows.map((b, i) => {
            const Icon = resolveTrustIcon(b.icon_name);
            return (
              <div
                key={b.id}
                className="flex flex-col gap-3 border-b border-border p-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <Icon
                    size={22}
                    strokeWidth={1.5}
                    className="shrink-0 text-foreground"
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium truncate">{b.title}</p>
                      {!b.enabled && (
                        <span className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                          Disabled
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                      {b.description || <em>No description</em>}
                    </p>
                    <p className="mt-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                      {b.locations.join(" · ") || "no locations"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.15em] disabled:opacity-30"
                  >
                    Up
                  </button>
                  <button
                    onClick={() => move(i, 1)}
                    disabled={i === rows.length - 1}
                    className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.15em] disabled:opacity-30"
                  >
                    Down
                  </button>
                  <button
                    onClick={() => toggle(b)}
                    className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.15em] hover:bg-neutral-100"
                  >
                    {b.enabled ? "Disable" : "Enable"}
                  </button>
                  <button
                    onClick={() => duplicate(b)}
                    className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.15em] hover:bg-neutral-100"
                  >
                    Duplicate
                  </button>
                  <button
                    onClick={() =>
                      setEditing({
                        id: b.id,
                        title: b.title,
                        description: b.description,
                        icon_name: b.icon_name,
                        link_url: b.link_url ?? "",
                        locations: b.locations as TrustBadgeLocation[],
                        display_order: b.display_order,
                        enabled: b.enabled,
                      })
                    }
                    className="border border-foreground bg-foreground px-2 py-1 text-[10px] uppercase tracking-[0.15em] text-background"
                  >
                    Edit
                  </button>
                  <button
                    onClick={() => remove(b.id)}
                    className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.15em] text-red-700 hover:bg-neutral-100"
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <EditDialog draft={editing} onClose={() => setEditing(null)} onSave={persist} />
    </AdminShell>
  );
}

function EditDialog({
  draft,
  onClose,
  onSave,
}: {
  draft: Draft | null;
  onClose: () => void;
  onSave: (d: Draft) => void;
}) {
  const [d, setD] = useState<Draft | null>(draft);
  // Reset when draft prop changes
  useMemo(() => setD(draft), [draft]);
  if (!d) return null;

  function toggleLoc(loc: TrustBadgeLocation) {
    setD((prev) => {
      if (!prev) return prev;
      const has = prev.locations.includes(loc);
      return {
        ...prev,
        locations: has ? prev.locations.filter((l) => l !== loc) : [...prev.locations, loc],
      };
    });
  }

  return (
    <Dialog open={!!draft} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{d.id ? "Edit trust badge" : "New trust badge"}</DialogTitle>
        </DialogHeader>
        <div className="max-h-[70vh] space-y-4 overflow-y-auto">
          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em]">Title</span>
            <input
              value={d.title}
              onChange={(e) => setD({ ...d, title: e.target.value })}
              className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em]">Description</span>
            <textarea
              value={d.description}
              onChange={(e) => setD({ ...d, description: e.target.value })}
              rows={2}
              className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
            />
          </label>
          <div>
            <p className="text-xs uppercase tracking-[0.15em]">Icon</p>
            <div className="mt-2 grid grid-cols-6 gap-2 sm:grid-cols-10">
              {TRUST_ICONS.map((name) => {
                const Icon = resolveTrustIcon(name);
                const active = d.icon_name === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => setD({ ...d, icon_name: name })}
                    title={name}
                    className={`flex aspect-square items-center justify-center border transition-colors ${active ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground"}`}
                  >
                    <Icon size={18} strokeWidth={1.5} />
                  </button>
                );
              })}
            </div>
          </div>
          <label className="block">
            <span className="text-xs uppercase tracking-[0.15em]">Link URL (optional)</span>
            <input
              value={d.link_url}
              onChange={(e) => setD({ ...d, link_url: e.target.value })}
              placeholder="/shipping or https://…"
              className="mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
            />
          </label>
          <div>
            <p className="text-xs uppercase tracking-[0.15em]">Show on</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {LOCATIONS.map((loc) => {
                const active = d.locations.includes(loc);
                return (
                  <button
                    key={loc}
                    type="button"
                    onClick={() => toggleLoc(loc)}
                    className={`border px-3 py-1.5 text-[10px] uppercase tracking-[0.15em] ${active ? "border-foreground bg-foreground text-background" : "border-border hover:border-foreground"}`}
                  >
                    {loc}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={d.enabled}
              onChange={(e) => setD({ ...d, enabled: e.target.checked })}
            />
            Enabled
          </label>
        </div>
        <DialogFooter>
          <button
            onClick={onClose}
            className="border border-border px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
          >
            Cancel
          </button>
          <button
            onClick={() => onSave(d)}
            disabled={!d.title.trim() || d.locations.length === 0}
            className="border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background disabled:opacity-40"
          >
            Save
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
