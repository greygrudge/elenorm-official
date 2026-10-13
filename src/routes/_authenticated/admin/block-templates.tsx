import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AdminTableSkeleton } from "@/components/patterns/admin/AdminTableSkeleton";
import { AdminEmptyState } from "@/components/patterns/admin/AdminEmptyState";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  listBlockTemplates,
  deleteBlockTemplate,
  createBlockTemplate,
  type BlockTemplateRow,
} from "@/lib/cms/templates.functions";
import { CMS_BLOCKS } from "@/lib/cms/blocks";

export const Route = createFileRoute("/_authenticated/admin/block-templates")({
  head: () => ({
    meta: [
      { title: "Block Templates — Admin · ELENORM" },
      { name: "description", content: "Reusable CMS block templates." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  errorComponent: adminErrorComponent("Block Templates"),
  notFoundComponent: AdminNotFound,
  component: BlockTemplatesPage,
});

function BlockTemplatesPage() {
  const list = useServerFn(listBlockTemplates);
  const del = useServerFn(deleteBlockTemplate);
  const create = useServerFn(createBlockTemplate);
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["cms-block-templates"],
    queryFn: () => list(),
  });

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [kind, setKind] = useState<string>(CMS_BLOCKS[0]?.kind ?? "hero");
  const [tags, setTags] = useState("");

  const createMut = useMutation({
    mutationFn: () =>
      create({
        data: {
          name: name.trim(),
          description: description.trim() || null,
          kind,
          tags: tags
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
        },
      }),
    onSuccess: () => {
      toast.success("Template created");
      setCreating(false);
      setName("");
      setDescription("");
      setTags("");
      qc.invalidateQueries({ queryKey: ["cms-block-templates"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => del({ data: { id } }),
    onSuccess: () => {
      toast.success("Template deleted");
      qc.invalidateQueries({ queryKey: ["cms-block-templates"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Content"
        title="Block Templates"
        description="Reusable content blocks. Save any configuration once and drop it into any page."
      />
      <div className="flex justify-end mb-4">
        <Button onClick={() => setCreating((v) => !v)}>
          {creating ? "Cancel" : "New template"}
        </Button>
      </div>

      {creating ? (
        <div className="border border-border p-4 mb-6 space-y-3">
          <Input
            placeholder="Template name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Textarea
            placeholder="Short description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              className="border border-input bg-background px-3 py-2 text-sm h-11"
            >
              {CMS_BLOCKS.map((b) => (
                <option key={b.kind} value={b.kind}>
                  {b.label} ({b.kind})
                </option>
              ))}
            </select>
            <Input
              placeholder="tags, comma, separated"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
            />
          </div>
          <Button
            disabled={!name.trim() || createMut.isPending}
            onClick={() => createMut.mutate()}
          >
            {createMut.isPending ? "Saving…" : "Save template"}
          </Button>
        </div>
      ) : null}

      {isLoading ? (
        <AdminTableSkeleton rows={6} />
      ) : !data || data.length === 0 ? (
        <AdminEmptyState
          title="No templates yet"
          description="Save any block from a page editor as a template, or create one here."
        />
      ) : (
        <div className="border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-[10px] uppercase tracking-[0.2em]">
              <tr>
                <th className="text-left px-3 py-2">Name</th>
                <th className="text-left px-3 py-2">Kind</th>
                <th className="text-left px-3 py-2">Tags</th>
                <th className="text-right px-3 py-2">Usage</th>
                <th className="text-right px-3 py-2">Updated</th>
                <th className="text-right px-3 py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(data as BlockTemplateRow[]).map((t) => (
                <tr key={t.id} className="border-t border-border">
                  <td className="px-3 py-2">
                    <div className="font-medium">{t.name}</div>
                    {t.description ? (
                      <div className="text-xs text-muted-foreground">{t.description}</div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{t.kind}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">
                    {t.tags.join(", ") || "—"}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{t.usage_count}</td>
                  <td className="px-3 py-2 text-right text-xs text-muted-foreground">
                    {new Date(t.updated_at).toLocaleDateString()}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        if (confirm(`Delete "${t.name}"?`)) deleteMut.mutate(t.id);
                      }}
                    >
                      Delete
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}
