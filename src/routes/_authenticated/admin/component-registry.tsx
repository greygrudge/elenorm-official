import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import { AdminTableSkeleton } from "@/components/patterns/admin/AdminTableSkeleton";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { CMS_BLOCKS } from "@/lib/cms/blocks";
import { blockKindUsageCounts } from "@/lib/cms/templates.functions";

export const Route = createFileRoute("/_authenticated/admin/component-registry")({
  head: () => ({
    meta: [
      { title: "Component Registry — Admin · ELENORM" },
      { name: "description", content: "Installed CMS block types." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  errorComponent: adminErrorComponent("Component Registry"),
  notFoundComponent: AdminNotFound,
  component: ComponentRegistryPage,
});

function ComponentRegistryPage() {
  const fetchCounts = useServerFn(blockKindUsageCounts);
  const { data: usage, isLoading } = useQuery({
    queryKey: ["cms-block-kind-usage"],
    queryFn: () => fetchCounts(),
  });

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="System"
        title="Component Registry"
        description="Every block type that pages can use. Shows fields exposed to editors and live usage counts across the site."
      />
      {isLoading ? (
        <AdminTableSkeleton rows={8} />
      ) : (
        <div className="border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-[10px] uppercase tracking-[0.2em]">
              <tr>
                <th className="text-left px-3 py-2">Block</th>
                <th className="text-left px-3 py-2">Kind</th>
                <th className="text-left px-3 py-2">Fields</th>
                <th className="text-right px-3 py-2">In use</th>
                <th className="text-left px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {CMS_BLOCKS.map((b) => {
                const count = usage?.[b.kind] ?? 0;
                return (
                  <tr key={b.kind} className="border-t border-border align-top">
                    <td className="px-3 py-3 max-w-[260px]">
                      <div className="font-medium">{b.label}</div>
                      <div className="text-xs text-muted-foreground">{b.description}</div>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs">{b.kind}</td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">
                      {b.fields.length === 0
                        ? "—"
                        : b.fields.map((f) => f.key).join(", ")}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{count}</td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-1 border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.2em]">
                        <span className="h-1.5 w-1.5 bg-emerald-500" /> Active
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-4 text-xs text-muted-foreground">
        {CMS_BLOCKS.length} block types installed. Every block runs inside a
        per-block error boundary — a broken block never breaks the page.
      </p>
    </AdminShell>
  );
}
