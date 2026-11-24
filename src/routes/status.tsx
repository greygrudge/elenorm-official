import { RouteNotFoundFallback } from "@/components/route-fallbacks";
/**
 * Public service status page. Reads only the aggregate `public_status` blob
 * published by the reliability runner — no internal metrics leak out.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { getPublicStatus } from "@/lib/reliability.functions";

export const Route = createFileRoute("/status")({
  head: () => ({
    meta: [
      { title: "Service Status — ELENORM" },
      { name: "description", content: "Live operational status of ELENORM." },
      { name: "robots", content: "noindex" },
    ],
  }),
  loader: async ({ context }) => {
    await context.queryClient.ensureQueryData({
      queryKey: ["public_status"],
      queryFn: () => getPublicStatus(),
    });
  },
  component: StatusPage,
  errorComponent: () => <div className="p-8">Failed to load status.</div>,
  notFoundComponent: () => <RouteNotFoundFallback />,
});

const OVERALL_LABEL: Record<string, string> = {
  operational: "All systems operational",
  degraded: "Degraded performance",
  partial_outage: "Partial outage",
  major_outage: "Major outage",
  maintenance: "Scheduled maintenance",
};

function tone(status: string) {
  switch (status) {
    case "operational":
    case "healthy":
      return "bg-emerald-500";
    case "degraded":
      return "bg-amber-500";
    case "maintenance":
      return "bg-blue-500";
    case "partial_outage":
    case "down":
      return "bg-red-500";
    case "major_outage":
      return "bg-red-700";
    default:
      return "bg-muted-foreground";
  }
}

function StatusPage() {
  const { data } = useSuspenseQuery({
    queryKey: ["public_status"],
    queryFn: () => getPublicStatus(),
  });
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-3xl px-6 py-16">
        <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
          Elenorm status
        </div>
        <div className="flex items-center gap-3 mt-2">
          <span className={`inline-block w-3 h-3 rounded-full ${tone(data.overall)}`} />
          <h1 className="text-3xl font-semibold">{OVERALL_LABEL[data.overall] ?? "Unknown"}</h1>
        </div>
        <p className="text-xs text-muted-foreground mt-2">
          Last updated {data.updated_at ? new Date(data.updated_at).toLocaleString() : "—"}
        </p>
        {data.message && <div className="mt-6 border border-black p-4 text-sm">{data.message}</div>}

        <section className="mt-10">
          <h2 className="text-xs uppercase tracking-widest text-muted-foreground mb-3">
            Components
          </h2>
          <ul className="divide-y divide-neutral-200 border border-black">
            {(data.components ?? []).map((c) => (
              <li key={c.name} className="flex items-center justify-between px-4 py-3">
                <span className="font-mono text-sm">{c.name}</span>
                <span className="flex items-center gap-2 text-xs">
                  <span className={`inline-block w-2 h-2 rounded-full ${tone(c.status)}`} />
                  {c.status}
                </span>
              </li>
            ))}
            {!(data.components ?? []).length && (
              <li className="px-4 py-6 text-center text-xs text-muted-foreground">
                Status is being initialized.
              </li>
            )}
          </ul>
        </section>

        <p className="mt-10 text-[11px] text-muted-foreground">
          This page reflects automated checks performed by the ELENORM Reliability Platform.
        </p>
      </div>
    </main>
  );
}
