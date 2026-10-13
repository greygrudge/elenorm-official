/**
 * Admin → PWA → Publish history. Lists every published snapshot with a
 * one-click rollback that itself snapshots the current live settings first.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { History } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import {
  AdminPageHeader,
  AdminSection,
  AdminTableSkeleton,
  AdminEmptyState,
} from "@/components/patterns/admin";
import { PwaAdminTabs } from "@/components/pwa-admin-tabs";
import {
  adminListPwaHistory,
  adminGetPwaHistoryEntry,
  adminRollbackPwa,
} from "@/lib/pwa.functions";

import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";

export const Route = createFileRoute("/_authenticated/admin/pwa/history")({
  head: () => ({
    meta: [
      { title: "PWA Publish History — ELENORM Admin" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Page,
  errorComponent: adminErrorComponent("PWA publish history"),
  notFoundComponent: AdminNotFound,
});

function Page() {
  const qc = useQueryClient();
  const listFn = useServerFn(adminListPwaHistory);
  const getFn = useServerFn(adminGetPwaHistoryEntry);
  const rollbackFn = useServerFn(adminRollbackPwa);

  const q = useQuery({ queryKey: ["admin-pwa-history"], queryFn: () => listFn() });
  const [openId, setOpenId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function view(id: string) {
    setOpenId(id);
    setSnapshot(null);
    try {
      const entry = await getFn({ data: { id } });
      setSnapshot((entry as any)?.snapshot ?? null);
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to load snapshot");
    }
  }

  async function rollback(id: string) {
    if (!confirm("Roll back to this snapshot? The current live settings will be archived first.")) {
      return;
    }
    setBusy(id);
    try {
      await rollbackFn({ data: { id } });
      toast.success("Rolled back — manifest and offline page refreshed");
      await qc.invalidateQueries({ queryKey: ["admin-pwa-history"] });
      await qc.invalidateQueries({ queryKey: ["admin-pwa-settings"] });
      await qc.invalidateQueries({ queryKey: ["pwa-settings"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Rollback failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <AdminShell>
      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6">
        <AdminPageHeader
          eyebrow="System"
          title="PWA Publish History"
          description="Every publish snapshots the live settings. Roll back at any time — the current state is archived first so no data is lost."
        />
        <PwaAdminTabs />

        <AdminSection title="Snapshots">
          {q.isLoading && <AdminTableSkeleton rows={4} columns={2} />}
          {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
          {q.data && q.data.length === 0 && (
            <AdminEmptyState
              icon={<History size={28} strokeWidth={1.5} />}
              title="No publishes yet"
              description="Save & publish on the Settings tab to record the first snapshot. Every publish is archived and can be rolled back."
            />
          )}
          {q.data && q.data.length > 0 && (
            <div className="divide-y divide-border border border-border">
              {q.data.map((row: any) => (
                <div
                  key={row.id}
                  className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {new Date(row.published_at).toLocaleString()}
                    </p>
                    {row.note && (
                      <p className="mt-1 text-xs text-muted-foreground">{row.note}</p>
                    )}
                    <p className="mt-1 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                      {row.id.slice(0, 8)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => view(row.id)}
                      className="btn-elenorm-outline text-xs"
                    >
                      View
                    </button>
                    <button
                      type="button"
                      onClick={() => rollback(row.id)}
                      disabled={busy === row.id}
                      className="btn-elenorm text-xs"
                    >
                      {busy === row.id ? "Rolling back…" : "Rollback"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </AdminSection>

        {openId && (
          <AdminSection
            title={`Snapshot ${openId.slice(0, 8)}`}
            actions={
              <button
                type="button"
                onClick={() => {
                  setOpenId(null);
                  setSnapshot(null);
                }}
                className="text-xs uppercase tracking-[0.2em] underline-offset-4 hover:underline"
              >
                Close
              </button>
            }
          >
            <pre className="max-h-[500px] overflow-auto border border-border bg-neutral-50 p-4 text-xs">
              {snapshot ? JSON.stringify(snapshot, null, 2) : "Loading…"}
            </pre>
          </AdminSection>
        )}
      </div>
    </AdminShell>
  );
}
