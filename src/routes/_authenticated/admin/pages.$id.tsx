/**
 * Admin — CMS page editor. Add/edit/reorder/duplicate/hide/delete blocks,
 * edit page-level SEO metadata, publish or archive.
 *
 * Block config editing uses a generic form driven by the registry in
 * `src/lib/cms/blocks.ts` — no per-block admin code required to add new
 * block kinds.
 */
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowUp,
  ArrowDown,
  Copy,
  Trash2,
  Eye,
  EyeOff,
  Save,
  History,
  Plus,
  ExternalLink,
} from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import {
  getPageAdmin,
  upsertPage,
  publishPage,
  insertBlock,
  updateBlock,
  deleteBlock,
  reorderBlocks,
  duplicateBlock,
  snapshotPage,
  listVersions,
  restoreVersion,
  listGlobalSectionsAdmin,
  type CmsBlockRow,
  type CmsPageRow,
  exportPageBundle,
} from "@/lib/cms.functions";

import {
  CMS_BLOCKS,
  getBlockDefinition,
  RESPONSIVE_DEFAULT,
  VISIBILITY_DEFAULT,
} from "@/lib/cms/blocks";
import { EnterpriseImagePicker } from "@/components/enterprise-image-picker";
import { SeoPanel } from "@/components/admin/seo-panel";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/admin/pages/$id")({
  head: () => ({
    meta: [{ title: "Edit page — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: EditPage,
  errorComponent: adminErrorComponent("CMS page"),
  notFoundComponent: AdminNotFound,
});

type Cfg = Record<string, unknown>;

function EditPage() {
  const { id } = Route.useParams();
  const get = useServerFn(getPageAdmin);
  const savePage = useServerFn(upsertPage);
  const publish = useServerFn(publishPage);
  const insBlock = useServerFn(insertBlock);
  const updBlock = useServerFn(updateBlock);
  const delBlock = useServerFn(deleteBlock);
  const reorder = useServerFn(reorderBlocks);
  const dupBlock = useServerFn(duplicateBlock);
  const snap = useServerFn(snapshotPage);
  const versions = useServerFn(listVersions);
  const restore = useServerFn(restoreVersion);
  const exportFn = useServerFn(exportPageBundle);
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ["admin-cms-page", id],
    queryFn: async () => {
      const res = await get({ data: { id } });
      if (!res) throw notFound();
      return res;
    },
  });

  const page = query.data?.page;
  const blocks = query.data?.blocks ?? [];

  const [meta, setMeta] = useState<Partial<CmsPageRow> | null>(null);
  useEffect(() => {
    if (page) setMeta({ ...page });
  }, [page?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const [addOpen, setAddOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [editingBlockId, setEditingBlockId] = useState<string | null>(null);

  const savePageMut = useMutation({
    mutationFn: async () => {
      if (!meta || !page) return;
      return savePage({
        data: {
          id: page.id,
          slug: meta.slug || page.slug,
          title: meta.title || page.title,
          status: (meta.status as "draft" | "published" | "archived") || page.status,
          seo_title: meta.seo_title ?? null,
          seo_description: meta.seo_description ?? null,
          og_image_url: meta.og_image_url ?? null,
          canonical_url: meta.canonical_url ?? null,
          custom_head: meta.custom_head ?? null,
          publish_at: meta.publish_at ?? null,
          unpublish_at: meta.unpublish_at ?? null,
          is_global_section: !!meta.is_global_section,
          og_title: meta.og_title ?? null,
          og_description: meta.og_description ?? null,
          og_type: meta.og_type ?? "website",
          twitter_card:
            (meta.twitter_card as "summary" | "summary_large_image" | "app" | "player") ||
            "summary_large_image",
          twitter_image_url: meta.twitter_image_url ?? null,
          robots_index: meta.robots_index ?? true,
          robots_follow: meta.robots_follow ?? true,
          keywords: meta.keywords ?? [],
          author: meta.author ?? null,
          jsonld_schemas: (meta.jsonld_schemas as unknown as Record<string, unknown>[]) ?? [],
        },
      });

    },

    onSuccess: () => {
      toast.success("Page saved");
      qc.invalidateQueries({ queryKey: ["admin-cms-page", id] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const publishMut = useMutation({
    mutationFn: async (on: boolean) => publish({ data: { id, publish: on } }),
    onSuccess: () => {
      toast.success("Updated");
      qc.invalidateQueries({ queryKey: ["admin-cms-page", id] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const addBlockMut = useMutation({
    mutationFn: async (kind: string) => insBlock({ data: { page_id: id, kind } }),
    onSuccess: (row) => {
      setAddOpen(false);
      setEditingBlockId(row.id);
      qc.invalidateQueries({ queryKey: ["admin-cms-page", id] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  async function moveBlock(idx: number, dir: -1 | 1) {
    const next = [...blocks];
    const target = idx + dir;
    if (target < 0 || target >= next.length) return;
    [next[idx], next[target]] = [next[target], next[idx]];
    // Optimistic-ish: send new sort_order set.
    await reorder({
      data: {
        page_id: id,
        order: next.map((b, i) => ({ id: b.id, sort_order: i })),
      },
    });
    qc.invalidateQueries({ queryKey: ["admin-cms-page", id] });
  }

  async function toggleHidden(b: CmsBlockRow) {
    await updBlock({ data: { id: b.id, hidden: !b.hidden } });
    qc.invalidateQueries({ queryKey: ["admin-cms-page", id] });
  }

  async function deleteBlockAction(b: CmsBlockRow) {
    if (!confirm("Delete this block?")) return;
    await delBlock({ data: { id: b.id } });
    qc.invalidateQueries({ queryKey: ["admin-cms-page", id] });
  }

  async function duplicateBlockAction(b: CmsBlockRow) {
    await dupBlock({ data: { id: b.id } });
    qc.invalidateQueries({ queryKey: ["admin-cms-page", id] });
  }

  async function saveSnapshot() {
    try {
      await snap({ data: { page_id: id, note: "Manual snapshot" } });
      toast.success("Snapshot saved");
      qc.invalidateQueries({ queryKey: ["cms-page-versions", id] });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function exportBundle() {
    try {
      const bundle = await exportFn({ data: { id } });
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `page-${bundle.page.slug || id}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Bundle downloaded");
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  if (query.isLoading || !page || !meta) {
    return (
      <AdminShell>
        <div className="p-10 text-center text-sm text-muted-foreground">Loading…</div>
      </AdminShell>
    );
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow={
          <Link to="/admin/pages" className="hover:underline">
            ← All pages
          </Link>
        }
        title={meta.title || "Untitled"}
        description={`/p/${meta.slug}`}
        actions={
          <div className="flex gap-2">
            <a
              href={`/p/${meta.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.25em]"
            >
              <ExternalLink className="h-4 w-4" /> Preview
            </a>
            <button
              onClick={() => setHistoryOpen(true)}
              className="inline-flex items-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.25em]"
            >
              <History className="h-4 w-4" /> History
            </button>
            <button
              onClick={saveSnapshot}
              className="inline-flex items-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.25em]"
            >
              <Save className="h-4 w-4" /> Snapshot
            </button>
            <button
              onClick={exportBundle}
              className="inline-flex items-center gap-1 border border-border px-3 py-2 text-xs uppercase tracking-[0.25em]"
              title="Download page + blocks as JSON"
            >
              Export
            </button>
            <button
              onClick={() => publishMut.mutate(page.status !== "published")}
              className={
                "px-4 py-2 text-xs uppercase tracking-[0.25em] " +
                (page.status === "published"
                  ? "border border-border"
                  : "bg-foreground text-background")
              }
            >
              {page.status === "published" ? "Unpublish" : "Publish"}
            </button>
          </div>
        }
      />

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
        {/* Blocks list */}
        <div>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Blocks</h2>
            <button
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1 border border-foreground px-3 py-2 text-xs uppercase tracking-[0.25em]"
            >
              <Plus className="h-4 w-4" /> Add block
            </button>
          </div>

          {blocks.length === 0 ? (
            <div className="border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
              No blocks yet. Click "Add block" to start building.
            </div>
          ) : (
            <ul className="space-y-2">
              {blocks.map((b, i) => (
                <BlockRow
                  key={b.id}
                  block={b}
                  isFirst={i === 0}
                  isLast={i === blocks.length - 1}
                  onMoveUp={() => moveBlock(i, -1)}
                  onMoveDown={() => moveBlock(i, 1)}
                  onToggleHidden={() => toggleHidden(b)}
                  onDuplicate={() => duplicateBlockAction(b)}
                  onDelete={() => deleteBlockAction(b)}
                  isEditing={editingBlockId === b.id}
                  onEdit={() => setEditingBlockId(b.id)}
                  onClose={() => setEditingBlockId(null)}
                  onSave={async (patch) => {
                    await updBlock({ data: { id: b.id, ...patch } });
                    qc.invalidateQueries({ queryKey: ["admin-cms-page", id] });
                  }}
                />
              ))}
            </ul>
          )}
        </div>

        {/* Page metadata */}
        <aside className="space-y-6">
          <div className="border border-border p-4">
            <h3 className="text-xs uppercase tracking-[0.25em] text-muted-foreground mb-3">Page</h3>
            <Field label="Title">
              <input
                value={meta.title ?? ""}
                onChange={(e) => setMeta({ ...meta, title: e.target.value })}
                className="w-full border border-input bg-background px-3 py-2"
              />
            </Field>
            <Field label="Slug">
              <input
                value={meta.slug ?? ""}
                onChange={(e) =>
                  setMeta({ ...meta, slug: e.target.value.toLowerCase().replace(/\s+/g, "-") })
                }
                className="w-full border border-input bg-background px-3 py-2 font-mono text-sm"
              />
            </Field>
          </div>

          <div className="border border-border p-4">
            <h3 className="text-xs uppercase tracking-[0.25em] text-muted-foreground mb-3">
              Advanced
            </h3>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={!!meta.is_global_section}
                onChange={(e) => setMeta({ ...meta, is_global_section: e.target.checked })}
                className="mt-1"
              />
              <span className="text-sm">
                Global Section
                <span className="block text-xs text-muted-foreground mt-1">
                  Mark this page as a reusable section (header, footer, promo strip). Other pages
                  can embed it via the "Global Section" block.
                </span>
              </span>
            </label>
          </div>

          <SeoPanel meta={meta} setMeta={setMeta} pageId={id} slug={(meta.slug as string) || ""} />


          <div className="border border-border p-4">
            <h3 className="text-xs uppercase tracking-[0.25em] text-muted-foreground mb-3">
              Schedule
            </h3>
            <Field label="Publish at">
              <input
                type="datetime-local"
                value={toLocalDateTime(meta.publish_at)}
                onChange={(e) =>
                  setMeta({ ...meta, publish_at: fromLocalDateTime(e.target.value) })
                }
                className="w-full border border-input bg-background px-3 py-2 text-sm"
              />
            </Field>
            <Field label="Unpublish at">
              <input
                type="datetime-local"
                value={toLocalDateTime(meta.unpublish_at)}
                onChange={(e) =>
                  setMeta({ ...meta, unpublish_at: fromLocalDateTime(e.target.value) })
                }
                className="w-full border border-input bg-background px-3 py-2 text-sm"
              />
            </Field>
          </div>

          <button
            onClick={() => savePageMut.mutate()}
            disabled={savePageMut.isPending}
            className="w-full border border-foreground bg-foreground text-background px-4 py-3 text-xs uppercase tracking-[0.25em] disabled:opacity-50"
          >
            <Save className="h-4 w-4 inline mr-2" /> Save page
          </button>
        </aside>
      </div>

      {/* Add-block picker */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add block</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {CMS_BLOCKS.map((b) => (
              <button
                key={b.kind}
                onClick={() => addBlockMut.mutate(b.kind)}
                disabled={addBlockMut.isPending}
                className="border border-border p-4 text-left hover:bg-muted disabled:opacity-40"
              >
                <div className="font-medium">{b.label}</div>
                <div className="text-xs text-muted-foreground mt-1">{b.description}</div>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* History dialog */}
      <VersionHistoryDialog
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        pageId={id}
        listFn={versions}
        restoreFn={async (versionId) => {
          await restore({ data: { version_id: versionId } });
          qc.invalidateQueries({ queryKey: ["admin-cms-page", id] });
          toast.success("Restored");
        }}
      />
    </AdminShell>
  );
}

// ---------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block mb-3">
      <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
        {label}
      </span>
      {children}
    </label>
  );
}

function BlockRow(props: {
  block: CmsBlockRow;
  isFirst: boolean;
  isLast: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onToggleHidden: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  isEditing: boolean;
  onEdit: () => void;
  onClose: () => void;
  onSave: (patch: {
    config?: Record<string, unknown>;
    responsive?: Record<string, unknown>;
    visibility_rules?: Record<string, unknown>;
  }) => Promise<void>;
}) {
  const {
    block,
    isFirst,
    isLast,
    onMoveUp,
    onMoveDown,
    onToggleHidden,
    onDuplicate,
    onDelete,
    isEditing,
    onEdit,
    onClose,
    onSave,
  } = props;
  const def = getBlockDefinition(block.kind);

  return (
    <li
      className={
        "border " + (block.hidden ? "border-dashed border-muted-foreground/40" : "border-border")
      }
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <div className="flex-1">
          <div className="font-medium text-sm">{def?.label ?? block.kind}</div>
          <div className="text-xs text-muted-foreground">{def?.description}</div>
        </div>
        <button
          onClick={onMoveUp}
          disabled={isFirst}
          className="p-1 hover:bg-muted rounded disabled:opacity-30"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
        <button
          onClick={onMoveDown}
          disabled={isLast}
          className="p-1 hover:bg-muted rounded disabled:opacity-30"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
        <button
          onClick={onToggleHidden}
          className="p-1 hover:bg-muted rounded"
          title={block.hidden ? "Show" : "Hide"}
        >
          {block.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
        <button onClick={onDuplicate} className="p-1 hover:bg-muted rounded" title="Duplicate">
          <Copy className="h-4 w-4" />
        </button>
        <button
          onClick={onDelete}
          className="p-1 hover:bg-muted rounded text-destructive"
          title="Delete"
        >
          <Trash2 className="h-4 w-4" />
        </button>
        <button
          onClick={isEditing ? onClose : onEdit}
          className="ml-2 border border-border px-3 py-1 text-[10px] uppercase tracking-[0.2em]"
        >
          {isEditing ? "Close" : "Edit"}
        </button>
      </div>
      {isEditing && def ? <BlockEditor block={block} onSave={onSave} /> : null}
    </li>
  );
}

function BlockEditor({
  block,
  onSave,
}: {
  block: CmsBlockRow;
  onSave: (patch: {
    config?: Record<string, unknown>;
    responsive?: Record<string, unknown>;
    visibility_rules?: Record<string, unknown>;
  }) => Promise<void>;
}) {
  const def = useMemo(() => getBlockDefinition(block.kind), [block.kind]);
  const [cfg, setCfg] = useState<Cfg>(readObj(block.config) as Cfg);
  const [resp, setResp] = useState(() => ({
    ...RESPONSIVE_DEFAULT,
    ...(readObj(block.responsive) as Partial<typeof RESPONSIVE_DEFAULT>),
  }));
  const [vis, setVis] = useState(() => ({
    ...VISIBILITY_DEFAULT,
    ...(readObj(block.visibility_rules) as Partial<typeof VISIBILITY_DEFAULT>),
  }));
  const [saving, setSaving] = useState(false);

  // Grouping runs before the `!def` early return: a hook after a conditional
  // return changes hook order the moment an unknown block kind renders.
  const groups = useMemo(() => {
    const g: Record<string, NonNullable<typeof def>["fields"][number][]> = {};
    for (const f of def?.fields ?? []) {
      const key = f.group ?? "Content";
      (g[key] ||= []).push(f);
    }
    return g;
  }, [def]);

  if (!def) return null;


  async function save() {
    setSaving(true);
    try {
      await onSave({ config: cfg, responsive: resp, visibility_rules: vis });
      toast.success("Saved");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="border-t border-border bg-muted/20 p-4 space-y-5">
      {Object.entries(groups).map(([group, fields]) => (
        <div key={group}>
          <h4 className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground mb-2">
            {group}
          </h4>
          <div className="space-y-3">
            {fields.map((f) => (
              <FieldEditor
                key={f.key}
                field={f}
                value={cfg[f.key]}
                onChange={(v) => setCfg({ ...cfg, [f.key]: v })}
                blockId={block.id}
                pageContext={block.page_id}
              />
            ))}
          </div>
        </div>
      ))}

      {/* Responsive */}
      <div>
        <h4 className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground mb-2">
          Layout
        </h4>
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label="Vertical padding"
            value={resp.padding_y}
            onChange={(v) => setResp({ ...resp, padding_y: v as typeof resp.padding_y })}
            options={["none", "sm", "md", "lg", "xl"].map((v) => ({ value: v, label: v }))}
          />
          <SelectField
            label="Horizontal padding"
            value={resp.padding_x}
            onChange={(v) => setResp({ ...resp, padding_x: v as typeof resp.padding_x })}
            options={["none", "sm", "md", "lg", "xl"].map((v) => ({ value: v, label: v }))}
          />
          <SelectField
            label="Text alignment"
            value={resp.align}
            onChange={(v) => setResp({ ...resp, align: v as typeof resp.align })}
            options={[
              { value: "left", label: "Left" },
              { value: "center", label: "Center" },
              { value: "right", label: "Right" },
            ]}
          />
          <div>
            <label className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
              Background color
            </label>
            <input
              type="text"
              value={resp.background ?? ""}
              onChange={(e) => setResp({ ...resp, background: e.target.value })}
              placeholder="#ffffff or leave blank"
              className="w-full border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={resp.show_desktop}
              onChange={(e) => setResp({ ...resp, show_desktop: e.target.checked })}
            />
            Desktop
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={resp.show_tablet}
              onChange={(e) => setResp({ ...resp, show_tablet: e.target.checked })}
            />
            Tablet
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={resp.show_mobile}
              onChange={(e) => setResp({ ...resp, show_mobile: e.target.checked })}
            />
            Mobile
          </label>
        </div>
      </div>

      {/* Visibility rules */}
      <div>
        <h4 className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground mb-2">
          Visibility & Personalization
        </h4>
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label="Audience"
            value={vis.audience}
            onChange={(v) => setVis({ ...vis, audience: v as typeof vis.audience })}
            options={[
              { value: "all", label: "Everyone" },
              { value: "guest", label: "Guests only" },
              { value: "logged_in", label: "Signed-in only" },
            ]}
          />
          <div />
          <div>
            <label className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
              Starts at
            </label>
            <input
              type="datetime-local"
              value={toLocalDateTime(vis.starts_at)}
              onChange={(e) => setVis({ ...vis, starts_at: fromLocalDateTime(e.target.value) })}
              className="w-full border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
              Ends at
            </label>
            <input
              type="datetime-local"
              value={toLocalDateTime(vis.ends_at)}
              onChange={(e) => setVis({ ...vis, ends_at: fromLocalDateTime(e.target.value) })}
              className="w-full border border-input bg-background px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <CsvField
            label="Countries (ISO codes)"
            value={vis.countries}
            onChange={(v) => setVis({ ...vis, countries: v })}
            placeholder="BD, IN, US"
          />
          <CsvField
            label="Languages"
            value={vis.languages}
            onChange={(v) => setVis({ ...vis, languages: v })}
            placeholder="en, bn"
          />
          <CsvField
            label="Currencies"
            value={vis.currencies}
            onChange={(v) => setVis({ ...vis, currencies: v })}
            placeholder="BDT, USD"
          />
          <CsvField
            label="Referrer domains"
            value={vis.referrer_domains}
            onChange={(v) => setVis({ ...vis, referrer_domains: v })}
            placeholder="facebook.com, google.com"
          />
          <CsvField
            label="UTM source"
            value={vis.utm_sources}
            onChange={(v) => setVis({ ...vis, utm_sources: v })}
            placeholder="facebook, google"
          />
          <CsvField
            label="UTM medium"
            value={vis.utm_mediums}
            onChange={(v) => setVis({ ...vis, utm_mediums: v })}
            placeholder="cpc, email"
          />
          <CsvField
            label="UTM campaign"
            value={vis.utm_campaigns}
            onChange={(v) => setVis({ ...vis, utm_campaigns: v })}
            placeholder="eid-2026, launch"
          />
          <CsvField
            label="Customer groups"
            value={vis.customer_groups_any}
            onChange={(v) => setVis({ ...vis, customer_groups_any: v })}
            placeholder="wholesale, insider"
          />
          <CsvField
            label="Viewed categories (any)"
            value={vis.viewed_categories_any}
            onChange={(v) => setVis({ ...vis, viewed_categories_any: v })}
            placeholder="t-shirts, polo"
          />
          <CsvField
            label="Segments"
            value={vis.segments}
            onChange={(v) =>
              setVis({
                ...vis,
                segments: v.filter((x): x is (typeof vis.segments)[number] =>
                  ["returning", "vip", "new", "abandoned_cart"].includes(x),
                ),
              })
            }
            placeholder="returning, vip, new, abandoned_cart"
          />
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          <NumField
            label="Min orders"
            value={vis.min_orders}
            onChange={(v) => setVis({ ...vis, min_orders: v })}
          />
          <NumField
            label="Max orders"
            value={vis.max_orders}
            onChange={(v) => setVis({ ...vis, max_orders: v })}
          />
          <NumField
            label="Min total spent (BDT)"
            value={vis.min_total_spent_bdt}
            onChange={(v) => setVis({ ...vis, min_total_spent_bdt: v })}
          />
        </div>

        <label className="mt-4 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={!!vis.requires_wishlist}
            onChange={(e) => setVis({ ...vis, requires_wishlist: e.target.checked })}
          />
          Requires items in wishlist
        </label>

        <div className="mt-4">
          <label className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
            Fallback block (block ID shown when this block is hidden)
          </label>
          <input
            type="text"
            value={vis.fallback_block_id ?? ""}
            onChange={(e) =>
              setVis({ ...vis, fallback_block_id: e.target.value.trim() || null })
            }
            placeholder="UUID of another block on this page"
            className="w-full border border-input bg-background px-3 py-2 text-sm font-mono"
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          onClick={save}
          disabled={saving}
          className="border border-foreground bg-foreground text-background px-5 py-2 text-xs uppercase tracking-[0.25em] disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save block"}
        </button>
      </div>
    </div>
  );
}

function FieldEditor({
  field,
  value,
  onChange,
  pageContext,
}: {
  field: {
    key: string;
    label: string;
    kind: string;
    placeholder?: string;
    options?: readonly { value: string; label: string }[];
  };
  value: unknown;
  onChange: (v: unknown) => void;
  blockId: string;
  pageContext: string;
}) {
  const label = (
    <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
      {field.label}
    </span>
  );

  switch (field.kind) {
    case "global_section":
      return <GlobalSectionPicker value={String(value ?? "")} onChange={onChange} label={label} />;

    case "textarea":
      return (
        <label className="block">
          {label}
          <textarea
            rows={3}
            value={String(value ?? "")}
            onChange={(e) => onChange(e.target.value)}
            className="w-full border border-input bg-background px-3 py-2"
          />
        </label>
      );
    case "html":
    case "richtext":
      return (
        <label className="block">
          {label}
          <textarea
            rows={6}
            value={String(value ?? "")}
            onChange={(e) => onChange(e.target.value)}
            className="w-full border border-input bg-background px-3 py-2 font-mono text-xs"
          />
        </label>
      );
    case "number":
      return (
        <label className="block">
          {label}
          <input
            type="number"
            value={typeof value === "number" ? value : ""}
            onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
            className="w-full border border-input bg-background px-3 py-2"
          />
        </label>
      );
    case "boolean":
      return (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
          <span>{field.label}</span>
        </label>
      );
    case "select":
      return (
        <label className="block">
          {label}
          <select
            value={String(value ?? field.options?.[0]?.value ?? "")}
            onChange={(e) => {
              const v = e.target.value;
              // Cast to number if all option values are numeric strings
              onChange(/^\d+$/.test(v) ? Number(v) : v);
            }}
            className="w-full border border-input bg-background px-3 py-2"
          >
            {field.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      );
    case "color":
      return (
        <label className="block">
          {label}
          <input
            type="color"
            value={typeof value === "string" && value ? value : "#e5e5e5"}
            onChange={(e) => onChange(e.target.value)}
            className="h-10 w-24 border border-input bg-background"
          />
        </label>
      );
    case "image":
      return (
        <div>
          {label}
          <EnterpriseImagePicker
            value={typeof value === "string" ? value : ""}
            onChange={(v) => onChange(v)}
            area="settings"
            keyPrefix={`cms/${pageContext}`}
          />
        </div>
      );
    case "url":
    case "text":
    default:
      return (
        <label className="block">
          {label}
          <input
            type="text"
            value={String(value ?? "")}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder}
            className="w-full border border-input bg-background px-3 py-2"
          />
        </label>
      );
  }
}

function GlobalSectionPicker({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (v: unknown) => void;
  label: React.ReactNode;
}) {
  const listFn = useServerFn(listGlobalSectionsAdmin);
  const q = useQuery({
    queryKey: ["admin-cms-global-sections"],
    queryFn: () => listFn(),
    staleTime: 60_000,
  });
  const options = q.data ?? [];
  return (
    <label className="block">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border border-input bg-background px-3 py-2 text-sm"
      >
        <option value="">— Select a global section —</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.title} ({o.status}) — /p/{o.slug}
          </option>
        ))}
      </select>
      {options.length === 0 && !q.isLoading ? (
        <p className="mt-1 text-xs text-muted-foreground">
          No Global Sections exist yet. Create a page and enable "Global Section" under Advanced.
        </p>
      ) : null}
    </label>
  );
}



function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block">
      <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
        {label}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full border border-input bg-background px-3 py-2 text-sm"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function CsvField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
        {label}
      </span>
      <input
        type="text"
        value={value.join(", ")}
        onChange={(e) =>
          onChange(
            e.target.value
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          )
        }
        placeholder={placeholder}
        className="w-full border border-input bg-background px-3 py-2 text-sm"
      />
    </label>
  );
}

function NumField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <label className="block">
      <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
        {label}
      </span>
      <input
        type="number"
        value={value ?? ""}
        onChange={(e) => {
          const t = e.target.value.trim();
          if (!t) onChange(null);
          else {
            const n = Number(t);
            onChange(Number.isFinite(n) ? n : null);
          }
        }}
        className="w-full border border-input bg-background px-3 py-2 text-sm"
      />
    </label>
  );
}



function VersionHistoryDialog({
  open,
  onClose,
  pageId,
  listFn,
  restoreFn,
}: {
  open: boolean;
  onClose: () => void;
  pageId: string;
  listFn: (opts: { data: { page_id: string } }) => Promise<unknown>;
  restoreFn: (versionId: string) => Promise<void>;
}) {
  const q = useQuery({
    queryKey: ["cms-page-versions", pageId],
    queryFn: () => listFn({ data: { page_id: pageId } }),
    enabled: open,
  });
  const rows =
    (q.data as Array<{ id: string; note: string | null; created_at: string }> | undefined) ?? [];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Version history</DialogTitle>
        </DialogHeader>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No snapshots yet.</p>
        ) : (
          <ul className="space-y-2 max-h-80 overflow-auto">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center justify-between border border-border p-3">
                <div>
                  <div className="text-sm font-medium">
                    {new Date(r.created_at).toLocaleString()}
                  </div>
                  <div className="text-xs text-muted-foreground">{r.note ?? "—"}</div>
                </div>
                <button
                  onClick={async () => {
                    if (confirm("Restore this snapshot? Current blocks will be replaced.")) {
                      await restoreFn(r.id);
                    }
                  }}
                  className="text-xs uppercase tracking-[0.2em] border border-border px-3 py-1"
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs uppercase tracking-[0.25em] border border-border"
          >
            Close
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------
// Small utils
// ---------------------------------------------------------------

function readObj(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  return {};
}
function toLocalDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalDateTime(s: string): string | null {
  if (!s) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}
