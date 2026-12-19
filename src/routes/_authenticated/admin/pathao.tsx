/**
 * Pathao courier integration: credentials, store IDs, dispatch dashboard.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Search, ExternalLink } from "lucide-react";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import {
  pathaoGetSettings,
  pathaoSaveSettings,
  pathaoTestConnection,
  pathaoRefreshStores,
  pathaoReliabilityCacheStats,
  pathaoClearReliabilityCache,
} from "@/lib/pathao.functions";
import { PathaoReliabilityLookup } from "@/components/pathao-reliability-lookup";
import { ReliabilityCachePanel } from "@/components/pathao-reliability-cache-panel";

export const Route = createFileRoute("/_authenticated/admin/pathao")({
  head: () => ({
    meta: [{ title: "Pathao Delivery — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: PathaoSettingsPage,
  errorComponent: adminErrorComponent("Pathao settings"),
  notFoundComponent: AdminNotFound,
});

const DEFAULTS: any = {
  client_id: "",
  client_secret: "",
  username: "",
  password: "",
  store_id: "",
  stores: [] as { id: number; name: string; is_default?: boolean }[],
  default_store_id: null as number | null,
  sender_name: "",
  sender_phone: "",
  sender_address: "",
  sandbox: true,
  webhook_secret: "",
};

function PathaoSettingsPage() {
  const get = useServerFn(pathaoGetSettings);
  const save = useServerFn(pathaoSaveSettings);
  const test = useServerFn(pathaoTestConnection);
  const refreshStores = useServerFn(pathaoRefreshStores);
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ["pathao-settings"],
    queryFn: () => get(),
  });

  const [form, setForm] = useState<any>(DEFAULTS);
  useEffect(() => {
    if (data?.settings) setForm({ ...DEFAULTS, ...data.settings });
  }, [data]);

  const saveMut = useMutation({
    mutationFn: (payload: any) => save({ data: payload }),
    onSuccess: () => {
      toast.success("Pathao settings saved");
      qc.invalidateQueries({ queryKey: ["pathao-settings"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Save failed"),
  });

  const testMut = useMutation({
    mutationFn: () => test(),
    onSuccess: (r: any) => {
      if (r.ok) toast.success(`Connected. ${r.stores.length} store(s) found.`);
      else toast.error(`Connection failed: ${r.error}`);
    },
    onError: (e: any) => toast.error(e.message ?? "Test failed"),
  });

  const refreshMut = useMutation({
    mutationFn: () => refreshStores(),
    onSuccess: (r: any) => {
      toast.success(`Imported ${r.count} store(s) from Pathao.`);
      qc.invalidateQueries({ queryKey: ["pathao-settings"] });
    },
    onError: (e: any) => toast.error(e.message ?? "Refresh failed"),
  });

  const update = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));

  return (
    <AdminShell>
      <AdminPageHeader
        className="mb-6"
        eyebrow="Fulfillment"
        title="Pathao Delivery"
        description={
          <>
            Connect your Pathao Merchant account to dispatch orders directly from an order's page.
            {data && (
              <>
                {" "}
                Token status:{" "}
                {data.token_status.has_token
                  ? `cached, expires ${new Date(data.token_status.expires_at!).toLocaleString()}`
                  : "not yet issued"}
              </>
            )}
          </>
        }
      />

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <form
          className="max-w-2xl space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            saveMut.mutate(form);
          }}
        >
          <fieldset className="space-y-3 border border-border p-5">
            <legend className="px-2 text-xs uppercase tracking-[0.2em]">Environment</legend>
            <label className="flex items-center gap-3 text-sm">
              <input
                type="checkbox"
                checked={!!form.sandbox}
                onChange={(e) => update("sandbox", e.target.checked)}
              />
              Use sandbox (courier-api-sandbox.pathao.com). Uncheck for production.
            </label>
          </fieldset>

          <fieldset className="space-y-3 border border-border p-5">
            <legend className="px-2 text-xs uppercase tracking-[0.2em]">API Credentials</legend>
            {[
              ["client_id", "Client ID"],
              ["client_secret", "Client Secret"],
              ["username", "Merchant username (email)"],
              ["password", "Merchant password"],
            ].map(([k, label]) => (
              <label key={k} className="block">
                <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                  {label}
                </span>
                <input
                  type={k.includes("secret") || k === "password" ? "password" : "text"}
                  className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                  value={form[k] ?? ""}
                  onChange={(e) => update(k, e.target.value)}
                  autoComplete="off"
                />
              </label>
            ))}
          </fieldset>

          <fieldset className="space-y-3 border border-border p-5">
            <legend className="px-2 text-xs uppercase tracking-[0.2em]">Stores</legend>
            <p className="text-xs text-muted-foreground">
              Add every Pathao merchant store. Mark one as default — new orders dispatch from it
              unless the admin picks another on the order page.
            </p>
            <div className="space-y-2">
              {(form.stores ?? []).map((s: any, idx: number) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[minmax(0,1fr)_120px_auto_auto]"
                >
                  <input
                    className="w-full min-w-0 border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                    value={s.name ?? ""}
                    placeholder="Store name"
                    onChange={(e) => {
                      const next = [...(form.stores ?? [])];
                      next[idx] = { ...next[idx], name: e.target.value };
                      update("stores", next);
                    }}
                  />
                  <input
                    className="w-full min-w-0 border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground sm:w-auto"
                    value={s.id ?? ""}
                    placeholder="Store ID"
                    onChange={(e) => {
                      const next = [...(form.stores ?? [])];
                      next[idx] = { ...next[idx], id: Number(e.target.value) || 0 };
                      update("stores", next);
                    }}
                  />
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="radio"
                      name="default_store"
                      checked={Number(form.default_store_id) === Number(s.id)}
                      onChange={() => update("default_store_id", Number(s.id))}
                    />
                    Default
                  </label>
                  <button
                    type="button"
                    className="justify-self-start text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground sm:justify-self-auto"
                    onClick={() => {
                      const next = (form.stores ?? []).filter((_: any, i: number) => i !== idx);
                      update("stores", next);
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-elenorm-outline max-w-full break-words text-center"
                  onClick={() =>
                    update("stores", [
                      ...(form.stores ?? []),
                      { id: 0, name: "", is_default: false },
                    ])
                  }
                >
                  + Add store
                </button>
                <button
                  type="button"
                  className="btn-elenorm-outline max-w-full break-words text-center"
                  onClick={() => refreshMut.mutate()}
                  disabled={refreshMut.isPending}
                >
                  {refreshMut.isPending ? "Fetching…" : "Import stores from Pathao"}
                </button>
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-3 border border-border p-5">
            <legend className="px-2 text-xs uppercase tracking-[0.2em]">Sender defaults</legend>
            <label className="block">
              <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Sender name
              </span>
              <input
                className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                value={form.sender_name ?? ""}
                onChange={(e) => update("sender_name", e.target.value)}
              />
            </label>
            <label className="block">
              <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Sender phone
              </span>
              <input
                className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                value={form.sender_phone ?? ""}
                onChange={(e) => update("sender_phone", e.target.value)}
              />
            </label>
            <label className="block">
              <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Sender address
              </span>
              <input
                className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                value={form.sender_address ?? ""}
                onChange={(e) => update("sender_address", e.target.value)}
              />
            </label>
          </fieldset>

          <fieldset className="space-y-3 border border-border p-5">
            <legend className="px-2 text-xs uppercase tracking-[0.2em]">Webhook</legend>
            <label className="block">
              <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Webhook signing secret (Pathao dashboard)
              </span>
              <input
                type="password"
                className="mt-1 w-full border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                value={form.webhook_secret ?? ""}
                onChange={(e) => update("webhook_secret", e.target.value)}
              />
              <span className="mt-1 block text-xs text-muted-foreground">
                Endpoint URL:{" "}
                <code className="text-foreground">
                  {typeof window !== "undefined"
                    ? `${window.location.origin}/api/public/webhooks/pathao`
                    : "https://<your-domain>/api/public/webhooks/pathao"}
                </code>
              </span>
            </label>
          </fieldset>

          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              className="btn-elenorm min-h-[44px] px-6 text-xs uppercase tracking-[0.15em] font-medium"
              disabled={saveMut.isPending}
            >
              {saveMut.isPending ? "Saving…" : "Save settings"}
            </button>
            <button
              type="button"
              className="btn-elenorm-outline min-h-[44px] px-6 text-xs uppercase tracking-[0.15em] font-medium"
              onClick={() => testMut.mutate()}
              disabled={testMut.isPending}
            >
              {testMut.isPending ? "Testing…" : "Test connection"}
            </button>
          </div>
        </form>
      )}

      <div className="mt-10 grid gap-6 lg:grid-cols-3">
        <PathaoReliabilityLookup />
        <ReliabilityCachePanel />
        <section className="border border-border p-6 bg-white">
          <div className="flex items-center gap-2">
            <Search size={14} />
            <h2 className="text-xs uppercase tracking-[0.15em]">Quick Pathao Tracking</h2>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Look up any order consignment directly on the Pathao Merchant tracking portal.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const input = (
                e.currentTarget.elements.namedItem("consignmentId") as HTMLInputElement
              )?.value?.trim();
              if (input) {
                window.open(
                  `https://merchant.pathao.com/tracking?consignment_id=${encodeURIComponent(input)}`,
                  "_blank",
                );
              }
            }}
            className="mt-4 flex flex-wrap gap-2"
          >
            <input
              name="consignmentId"
              placeholder="Enter Pathao consignment ID…"
              className="flex-1 min-h-[40px] min-w-[180px] border border-border bg-white px-3 py-2 text-xs focus:border-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-foreground"
            />
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center gap-1.5 border border-foreground bg-foreground text-background px-5 py-2 text-xs uppercase tracking-[0.15em] hover:opacity-90"
            >
              <ExternalLink size={12} /> Track
            </button>
          </form>
        </section>
      </div>
    </AdminShell>
  );
}
