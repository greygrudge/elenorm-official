/**
 * Admin — CMS Media Library. Staff-facing gallery of reusable assets
 * (images/videos) that back CMS blocks. Uploads land in R2 via the
 * enterprise image picker; this screen catalogs, tags, and searches them.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Plus, Search, Trash2, Tag as TagIcon } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { AdminEmptyState } from "@/components/patterns/admin/AdminEmptyState";
import {
  listCmsMedia,
  upsertCmsMedia,
  deleteCmsMedia,
  type CmsMediaRow,
} from "@/lib/cms/media.functions";
import { EnterpriseImagePicker } from "@/components/enterprise-image-picker";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/admin/media")({
  head: () => ({
    meta: [
      { title: "Media Library — ELENORM Admin" },
      { name: "robots", content: "noindex" },
    ],
  }),
  errorComponent: adminErrorComponent("Media library"),
  notFoundComponent: AdminNotFound,
  component: MediaLibraryPage,
});

function MediaLibraryPage() {
  const list = useServerFn(listCmsMedia);
  const upsert = useServerFn(upsertCmsMedia);
  const del = useServerFn(deleteCmsMedia);
  const qc = useQueryClient();

  const [q, setQ] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  const query = useQuery({
    queryKey: ["admin-cms-media", q],
    queryFn: () => list({ data: { q: q || undefined, limit: 100 } }),
  });

  const items = query.data ?? [];

  const delMut = useMutation({
    mutationFn: async (id: string) => del({ data: { id } }),
    onSuccess: () => {
      toast.success("Deleted");
      qc.invalidateQueries({ queryKey: ["admin-cms-media"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <AdminShell>
      <AdminPageHeader
        title="Media library"
        description="Shared images and videos used by CMS blocks."
        actions={
          <button
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-2 border border-foreground bg-foreground text-background px-4 py-2 text-xs uppercase tracking-[0.25em]"
          >
            <Plus className="h-4 w-4" /> Add media
          </button>
        }
      />

      <div className="mt-6 flex items-center gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search alt text or URL…"
            className="w-full border border-input bg-background pl-9 pr-3 py-2 text-sm"
          />
        </div>
        <span className="text-xs text-muted-foreground">{items.length} items</span>
      </div>

      <div className="mt-6">
        {query.isLoading ? (
          <div className="p-10 text-center text-sm text-muted-foreground">Loading…</div>
        ) : items.length === 0 ? (
          <AdminEmptyState
            title="No media yet"
            description="Add your first asset to reuse it across CMS blocks."
          />
        ) : (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {items.map((m) => (
              <MediaCard key={m.id} item={m} onDelete={() => delMut.mutate(m.id)} />
            ))}
          </ul>
        )}
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add media</DialogTitle>
          </DialogHeader>
          <AddMediaForm
            onSaved={() => {
              setAddOpen(false);
              qc.invalidateQueries({ queryKey: ["admin-cms-media"] });
            }}
            upsert={upsert}
          />
        </DialogContent>
      </Dialog>
    </AdminShell>
  );
}

function MediaCard({ item, onDelete }: { item: CmsMediaRow; onDelete: () => void }) {
  return (
    <li className="group relative border border-border overflow-hidden">
      <div className="aspect-square bg-muted">
        {item.kind === "video" ? (
          <video src={item.url} muted className="h-full w-full object-cover" />
        ) : (
          <img
            src={item.url}
            alt={item.alt_text ?? ""}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        )}
      </div>
      <div className="p-2">
        <div className="truncate text-xs">{item.alt_text || "(no alt)"}</div>
        {item.tags.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1">
            {item.tags.slice(0, 3).map((t) => (
              <span
                key={t}
                className="inline-flex items-center gap-1 border border-border px-1.5 py-0.5 text-[10px]"
              >
                <TagIcon className="h-2.5 w-2.5" />
                {t}
              </span>
            ))}
          </div>
        )}
      </div>
      <button
        onClick={() => {
          if (confirm("Delete this asset from the library? (R2 file is not removed.)")) {
            onDelete();
          }
        }}
        className="absolute top-2 right-2 p-1 bg-background/90 border border-border opacity-0 group-hover:opacity-100 transition"
        title="Remove from library"
      >
        <Trash2 className="h-3.5 w-3.5 text-destructive" />
      </button>
    </li>
  );
}

function AddMediaForm({
  onSaved,
  upsert,
}: {
  onSaved: () => void;
  upsert: ReturnType<typeof useServerFn<typeof upsertCmsMedia>>;
}) {
  const [url, setUrl] = useState("");
  const [alt, setAlt] = useState("");
  const [folder, setFolder] = useState("");
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!url) {
      toast.error("Upload or paste a URL first");
      return;
    }
    setBusy(true);
    try {
      await upsert({
        data: {
          url,
          alt_text: alt || null,
          folder: folder || null,
          tags: tags
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 20),
          kind: "image",
        },
      });
      toast.success("Added");
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
          Image
        </span>
        <EnterpriseImagePicker
          value={url}
          onChange={(v) => setUrl(v || "")}
          area="settings"
          keyPrefix="cms/library"
        />
      </label>
      <label className="block">
        <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
          Alt text
        </span>
        <input
          value={alt}
          onChange={(e) => setAlt(e.target.value)}
          className="w-full border border-input bg-background px-3 py-2"
          placeholder="Describe the image for accessibility"
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
            Folder
          </span>
          <input
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            placeholder="e.g. home/hero"
            className="w-full border border-input bg-background px-3 py-2"
          />
        </label>
        <label className="block">
          <span className="block text-xs uppercase tracking-[0.2em] text-muted-foreground mb-1">
            Tags (comma-separated)
          </span>
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="editorial, hero"
            className="w-full border border-input bg-background px-3 py-2"
          />
        </label>
      </div>
      <DialogFooter>
        <button
          onClick={submit}
          disabled={busy || !url}
          className="border border-foreground bg-foreground text-background px-4 py-2 text-xs uppercase tracking-[0.25em] disabled:opacity-50"
        >
          {busy ? "Adding…" : "Add"}
        </button>
      </DialogFooter>
    </div>
  );
}
