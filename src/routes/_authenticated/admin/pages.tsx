/**
 * Admin — CMS pages list. Create, publish, archive, duplicate, delete.
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import {
  listPagesAdmin,
  upsertPage,
  publishPage,
  archivePage,
  deletePage,
  duplicatePage,
  importPageBundle,
  type CmsPageRow,
} from "@/lib/cms.functions";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Copy, Trash2, Archive, Eye, EyeOff, Plus, Pencil, Upload } from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/pages")({
  head: () => ({
    meta: [{ title: "Pages — ELENORM Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: PagesAdmin,
  errorComponent: adminErrorComponent("pages"),
  notFoundComponent: AdminNotFound,
});

function PagesAdmin() {
  const list = useServerFn(listPagesAdmin);
  const upsert = useServerFn(upsertPage);
  const publish = useServerFn(publishPage);
  const archive = useServerFn(archivePage);
  const remove = useServerFn(deletePage);
  const duplicate = useServerFn(duplicatePage);
  const importFn = useServerFn(importPageBundle);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["admin-cms-pages"], queryFn: () => list() });
  const [creating, setCreating] = useState(false);
  const [dupOf, setDupOf] = useState<CmsPageRow | null>(null);
  const [newSlug, setNewSlug] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newIsGlobal, setNewIsGlobal] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importBundle, setImportBundle] = useState<unknown>(null);
  const [importSlug, setImportSlug] = useState("");
  const [importTitle, setImportTitle] = useState("");

  async function onImportFile(file: File) {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed?.schema !== "elenorm.cms.page/v1") {
        toast.error("Not a valid page bundle (schema mismatch)");
        return;
      }
      setImportBundle(parsed);
      setImportSlug(String(parsed?.page?.slug ?? "") + "-imported");
      setImportTitle(String(parsed?.page?.title ?? "Imported page"));
      setImportOpen(true);
    } catch (e) {
      toast.error("Could not parse JSON: " + (e as Error).message);
    }
  }

  async function handleImport() {
    if (!importBundle || !importSlug || !importTitle) {
      toast.error("Slug and title are required");
      return;
    }
    try {
      const page = await importFn({
        data: {
          new_slug: importSlug.trim(),
          new_title: importTitle.trim(),
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          bundle: importBundle as any,
        },
      });
      setImportOpen(false);
      setImportBundle(null);
      toast.success("Page imported");
      qc.invalidateQueries({ queryKey: ["admin-cms-pages"] });
      navigate({ to: "/admin/pages/$id", params: { id: page.id } });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }


  const rows = q.data ?? [];

  async function handleCreate() {
    if (!newSlug || !newTitle) {
      toast.error("Slug and title are required");
      return;
    }
    try {
      const page = await upsert({
        data: {
          slug: newSlug.trim(),
          title: newTitle.trim(),
          status: "draft",
          is_global_section: newIsGlobal,
        },
      });
      setCreating(false);
      setNewSlug("");
      setNewTitle("");
      setNewIsGlobal(false);
      toast.success(newIsGlobal ? "Global section created" : "Page created");
      qc.invalidateQueries({ queryKey: ["admin-cms-pages"] });
      navigate({ to: "/admin/pages/$id", params: { id: page.id } });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }


  async function handleDuplicate() {
    if (!dupOf) return;
    if (!newSlug || !newTitle) {
      toast.error("Slug and title are required");
      return;
    }
    try {
      const page = await duplicate({
        data: { id: dupOf.id, new_slug: newSlug.trim(), new_title: newTitle.trim() },
      });
      setDupOf(null);
      setNewSlug("");
      setNewTitle("");
      toast.success("Page duplicated");
      qc.invalidateQueries({ queryKey: ["admin-cms-pages"] });
      navigate({ to: "/admin/pages/$id", params: { id: page.id } });
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function handlePublish(row: CmsPageRow, on: boolean) {
    setBusy(row.id);
    try {
      await publish({ data: { id: row.id, publish: on } });
      qc.invalidateQueries({ queryKey: ["admin-cms-pages"] });
      toast.success(on ? "Published" : "Unpublished");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleArchive(row: CmsPageRow) {
    if (!confirm(`Archive "${row.title}"?`)) return;
    setBusy(row.id);
    try {
      await archive({ data: { id: row.id } });
      qc.invalidateQueries({ queryKey: ["admin-cms-pages"] });
      toast.success("Archived");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(row: CmsPageRow) {
    if (!confirm(`Delete "${row.title}"? This cannot be undone.`)) return;
    setBusy(row.id);
    try {
      await remove({ data: { id: row.id } });
      qc.invalidateQueries({ queryKey: ["admin-cms-pages"] });
      toast.success("Deleted");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Content"
        title="Pages"
        description="Build reusable landing, campaign, and seasonal pages from content blocks."
        actions={
          <div className="flex gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 border border-border px-4 py-2 text-xs uppercase tracking-[0.25em]">
              <Upload className="h-4 w-4" /> Import JSON
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportFile(f);
                  e.target.value = "";
                }}
              />
            </label>
            <button
              onClick={() => setCreating(true)}
              className="inline-flex items-center gap-2 border border-foreground bg-foreground text-background px-4 py-2 text-xs uppercase tracking-[0.25em]"
            >
              <Plus className="h-4 w-4" /> New page
            </button>
          </div>
        }
      />

      <div className="mt-6 overflow-x-auto border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left uppercase tracking-[0.2em] text-[10px] text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Slug</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Updated</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 && !q.isLoading ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-muted-foreground">
                  No pages yet. Click "New page" to create your first CMS page.
                </td>
              </tr>
            ) : null}
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-muted/20">
                <td className="px-4 py-3">
                  <Link
                    to="/admin/pages/$id"
                    params={{ id: r.id }}
                    className="font-medium hover:underline"
                  >
                    {r.title}
                  </Link>
                  {r.is_global_section ? (
                    <span className="ml-2 inline-block border border-foreground px-1.5 py-0.5 text-[9px] uppercase tracking-[0.2em] align-middle">
                      Global section
                    </span>
                  ) : null}
                </td>
                <td className="px-4 py-3 font-mono text-xs text-muted-foreground">/p/{r.slug}</td>

                <td className="px-4 py-3">
                  <div className="flex flex-col gap-1">
                    <span
                      className={
                        "inline-block px-2 py-1 text-[10px] uppercase tracking-[0.2em] w-fit " +
                        (r.status === "published"
                          ? "bg-foreground text-background"
                          : r.status === "archived"
                            ? "bg-muted text-muted-foreground"
                            : "border border-border text-muted-foreground")
                      }
                    >
                      {r.status}
                    </span>
                    {r.status === "draft" && r.publish_at ? (
                      <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                        ▸ publishes {new Date(r.publish_at).toLocaleString()}
                      </span>
                    ) : null}
                    {r.status === "published" && r.unpublish_at ? (
                      <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                        ▸ unpublishes {new Date(r.unpublish_at).toLocaleString()}
                      </span>
                    ) : null}
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-muted-foreground">
                  {new Date(r.updated_at).toLocaleString()}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1">
                    <Link
                      to="/admin/pages/$id"
                      params={{ id: r.id }}
                      className="p-2 hover:bg-muted rounded"
                      title="Edit"
                    >
                      <Pencil className="h-4 w-4" />
                    </Link>
                    <button
                      onClick={() => handlePublish(r, r.status !== "published")}
                      disabled={busy === r.id}
                      className="p-2 hover:bg-muted rounded disabled:opacity-40"
                      title={r.status === "published" ? "Unpublish" : "Publish"}
                    >
                      {r.status === "published" ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      onClick={() => {
                        setDupOf(r);
                        setNewSlug(`${r.slug}-copy`);
                        setNewTitle(`${r.title} (Copy)`);
                      }}
                      className="p-2 hover:bg-muted rounded"
                      title="Duplicate"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleArchive(r)}
                      disabled={busy === r.id}
                      className="p-2 hover:bg-muted rounded disabled:opacity-40"
                      title="Archive"
                    >
                      <Archive className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => handleDelete(r)}
                      disabled={busy === r.id}
                      className="p-2 hover:bg-muted rounded text-destructive disabled:opacity-40"
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog
        open={creating || !!dupOf}
        onOpenChange={(o) => {
          if (!o) {
            setCreating(false);
            setDupOf(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dupOf ? `Duplicate "${dupOf.title}"` : "Create page"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
                Title
              </label>
              <input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full border border-input bg-background px-3 py-2"
                placeholder="e.g. Summer Campaign"
              />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
                Slug
              </label>
              <input
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value.toLowerCase().replace(/\s+/g, "-"))}
                className="w-full border border-input bg-background px-3 py-2 font-mono text-sm"
                placeholder="summer-campaign"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Public URL: /p/{newSlug || "your-slug"}
              </p>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={newIsGlobal}
                onChange={(e) => setNewIsGlobal(e.target.checked)}
                className="mt-1"
              />
              <span>
                Global Section
                <span className="block text-xs text-muted-foreground">
                  Reusable block group (header, footer, promo strip). Not routed publicly at /p/*.
                </span>
              </span>
            </label>
          </div>



          <DialogFooter>
            <button
              onClick={() => {
                setCreating(false);
                setDupOf(null);
              }}
              className="px-4 py-2 text-xs uppercase tracking-[0.25em] border border-border"
            >
              Cancel
            </button>
            <button
              onClick={dupOf ? handleDuplicate : handleCreate}
              className="px-4 py-2 text-xs uppercase tracking-[0.25em] bg-foreground text-background"
            >
              {dupOf ? "Duplicate" : "Create"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={(o) => !o && setImportOpen(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import page bundle</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
                New title
              </label>
              <input
                value={importTitle}
                onChange={(e) => setImportTitle(e.target.value)}
                className="w-full border border-input bg-background px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
                New slug
              </label>
              <input
                value={importSlug}
                onChange={(e) => setImportSlug(e.target.value.toLowerCase().replace(/\s+/g, "-"))}
                className="w-full border border-input bg-background px-3 py-2 font-mono text-sm"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Imported as draft. Unknown block kinds will be skipped.
              </p>
            </div>
          </div>
          <DialogFooter>
            <button
              onClick={() => setImportOpen(false)}
              className="px-4 py-2 text-xs uppercase tracking-[0.25em] border border-border"
            >
              Cancel
            </button>
            <button
              onClick={handleImport}
              className="px-4 py-2 text-xs uppercase tracking-[0.25em] bg-foreground text-background"
            >
              Import
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}
