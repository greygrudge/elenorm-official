/**
 * Steadfast Courier integration (alternative to Pathao).
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Truck, RefreshCcw, Wallet, Search, ExternalLink } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { steadfastGetBalance } from "@/lib/steadfast.functions";
import { getAdminSettings, adminUpdateSetting } from "@/lib/settings.functions";

export const Route = createFileRoute("/_authenticated/admin/steadfast")({
  head: () => ({
    meta: [
      { title: "Steadfast Courier — Admin | ELENORM" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SteadfastAdminPage,
  errorComponent: adminErrorComponent("Steadfast settings"),
  notFoundComponent: AdminNotFound,
});

function SteadfastAdminPage() {
  const getBalance = useServerFn(steadfastGetBalance);
  const getSettings = useServerFn(getAdminSettings);
  const saveSettings = useServerFn(adminUpdateSetting);
  const qc = useQueryClient();

  const balanceQ = useQuery({
    queryKey: ["steadfast-balance"],
    queryFn: () => getBalance(),
    retry: false,
  });

  const settingsQ = useQuery({
    queryKey: ["admin-settings"],
    queryFn: () => getSettings(),
  });

  const currentDefault = (settingsQ.data as any)?.shipping?.default_courier ?? "pathao";

  async function setDefault(courier: "pathao" | "steadfast") {
    try {
      const cur = (settingsQ.data as any)?.shipping ?? {};
      await saveSettings({
        data: { key: "shipping", value: { ...cur, default_courier: courier } },
      });
      toast.success(`Default courier set to ${courier}`);
      qc.invalidateQueries({ queryKey: ["admin-settings"] });
      qc.invalidateQueries({ queryKey: ["site-settings"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to save");
    }
  }

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Fulfillment"
        title="Steadfast Courier"
        description="Dispatch orders through Steadfast Courier Limited. Credentials are managed via server secrets — the storefront never sees them."
      />

      <div className="grid gap-4 md:grid-cols-2">
        <section className="border border-border p-6">
          <div className="flex items-center gap-2">
            <Truck size={14} />
            <h2 className="text-xs uppercase tracking-[0.15em]">Default courier</h2>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            The default appears first on the order detail page. Both couriers remain available
            regardless of the default.
          </p>
          <div className="mt-4 flex gap-2">
            {(["pathao", "steadfast"] as const).map((c) => {
              const active = currentDefault === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setDefault(c)}
                  className={`inline-flex min-h-[40px] items-center justify-center px-5 py-2 text-xs uppercase tracking-[0.15em] border transition-colors ${
                    active
                      ? "border-foreground bg-foreground text-background font-medium"
                      : "border-border bg-white text-muted-foreground hover:border-foreground hover:text-foreground"
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </section>

        <section className="border border-border p-6 bg-white">
          <div className="flex items-center gap-2">
            <Wallet size={14} />
            <h2 className="text-xs uppercase tracking-[0.15em]">Account balance</h2>
          </div>
          {balanceQ.isLoading ? (
            <p className="mt-3 text-sm text-muted-foreground">Loading…</p>
          ) : balanceQ.error ? (
            <p className="mt-3 text-sm text-red-700">
              {balanceQ.error instanceof Error ? balanceQ.error.message : "Failed to load balance"}
            </p>
          ) : (
            <p className="mt-3 text-2xl font-medium">
              ৳ {Number((balanceQ.data as any)?.current_balance ?? 0).toLocaleString("en-BD")}
            </p>
          )}
          <button
            onClick={() => balanceQ.refetch()}
            className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 border border-border bg-white px-4 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 transition-colors"
          >
            <RefreshCcw size={12} /> Refresh
          </button>
        </section>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <section className="border border-border p-6 bg-white">
          <div className="flex items-center gap-2">
            <Search size={14} />
            <h2 className="text-xs uppercase tracking-[0.15em]">Quick Consignment Tracking</h2>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Look up any parcel status directly on the official Steadfast tracking portal.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const input = (
                e.currentTarget.elements.namedItem("trackingId") as HTMLInputElement
              )?.value?.trim();
              if (input) {
                window.open(`https://steadfast.com.bd/t/${encodeURIComponent(input)}`, "_blank");
              }
            }}
            className="mt-4 flex flex-wrap gap-2"
          >
            <input
              name="trackingId"
              placeholder="Enter tracking code or consignment ID…"
              className="flex-1 min-h-[40px] min-w-[180px] border border-border bg-white px-3 py-2 text-xs focus:border-foreground focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 border border-foreground bg-foreground text-background px-5 py-2 text-xs uppercase tracking-[0.15em] hover:opacity-90"
            >
              <ExternalLink size={12} /> Track
            </button>
          </form>
        </section>

        <section className="border border-border p-6 bg-white">
          <h2 className="text-xs uppercase tracking-[0.15em]">How it works</h2>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            <li>• Open any order → the Steadfast dispatch panel is on the order detail page.</li>
            <li>• Cash-on-delivery orders send the order total as the COD amount automatically.</li>
            <li>
              • Tracking code and status are stored on the order and refreshable from the panel.
            </li>
          </ul>
        </section>
      </div>
    </AdminShell>
  );
}
