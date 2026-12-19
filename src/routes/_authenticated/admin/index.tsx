/**
 * Admin dashboard home — operational command centre.
 *
 * Layout: today snapshot → action queue → window KPIs → analytics (flagged)
 * → recent orders + best sellers → system status → storage → low stock.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { checkIsAdmin, adminStats } from "@/lib/admin.functions";
import { adminDashboardOps } from "@/lib/admin-dashboard.functions";
import { getStorageUsage } from "@/lib/storage-usage.functions";
import { getStorageHealthSummary } from "@/lib/storage-cleanup.functions";
import { AdminModuleDisabled } from "@/components/admin/feature-gate";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { settingsQueryOptions } from "@/lib/settings";
import { useQuery } from "@tanstack/react-query";
import { formatBDT } from "@/lib/format";
import { useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({ meta: [{ title: "Admin — ELENORM" }, { name: "robots", content: "noindex" }] }),
  component: DashboardPage,
  errorComponent: adminErrorComponent("dashboard"),
  notFoundComponent: AdminNotFound,
});

function pct(now: number, prev: number): { text: string; positive: boolean } | null {
  if (!prev) return now > 0 ? { text: "New", positive: true } : null;
  const delta = ((now - prev) / prev) * 100;
  return { text: `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}%`, positive: delta >= 0 };
}

function DashboardPage() {
  const fetchAdmin = useServerFn(checkIsAdmin);
  const fetchStats = useServerFn(adminStats);
  const fetchOps = useServerFn(adminDashboardOps);
  const fetchStorage = useServerFn(getStorageUsage);
  const fetchHealth = useServerFn(getStorageHealthSummary);
  const settingsQ = useQuery(settingsQueryOptions);
  const analyticsEnabled = useFeatureFlag("admin_analytics_dashboard").enabled;
  const [days, setDays] = useState<number>(30);

  const authQ = useQuery({
    queryKey: ["admin-is-staff"],
    queryFn: () => fetchAdmin(),
    staleTime: 60_000,
  });
  const authorized = authQ.data?.isAdmin ?? (authQ.isError ? false : null);
  const enabled = authorized === true;

  const statsQ = useQuery({
    queryKey: ["admin-stats", days],
    queryFn: () => fetchStats({ data: { days } }),
    enabled,
    staleTime: 60_000,
  });
  const opsQ = useQuery({
    queryKey: ["admin-ops", days],
    queryFn: () => fetchOps({ data: { days } }),
    enabled,
    staleTime: 30_000,
    refetchInterval: 120_000,
  });
  const storageQ = useQuery({
    queryKey: ["admin-storage-usage"],
    queryFn: () => fetchStorage(),
    enabled,
    staleTime: 300_000,
  });
  const healthQ = useQuery({
    queryKey: ["admin-storage-health"],
    queryFn: () => fetchHealth(),
    enabled,
    staleTime: 300_000,
  });

  const stats = statsQ.data ?? null;
  const ops = opsQ.data ?? null;
  const storage = storageQ.data ?? null;
  const storageError = storageQ.error
    ? storageQ.error instanceof Error
      ? storageQ.error.message
      : "Failed to load storage usage"
    : null;
  const health = healthQ.data ?? null;

  if (authorized === null) {
    return (
      <AdminShell>
        <p className="text-sm text-muted-foreground">Loading…</p>
      </AdminShell>
    );
  }
  if (!authorized) {
    return (
      <AdminShell>
        <div className="border border-border p-8">
          <h1 className="text-2xl font-medium">Access required</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Your account is signed in but doesn't have admin access yet. Ask the site owner to grant
            your account the <code>admin</code> role.
          </p>
        </div>
      </AdminShell>
    );
  }

  const revDelta = stats ? pct(stats.windowRevenue, stats.prevRevenue) : null;
  const ordDelta = stats ? pct(stats.windowOrders, stats.prevOrders) : null;
  const aov =
    stats && stats.windowOrders ? Math.round(stats.windowRevenue / stats.windowOrders) : 0;
  const prevAov = stats && stats.prevOrders ? Math.round(stats.prevRevenue / stats.prevOrders) : 0;
  const loyaltyData = stats
    ? [
        { name: "New", value: stats.loyalty.new },
        { name: "Returning", value: stats.loyalty.returning },
        { name: "Frequent", value: stats.loyalty.frequent },
        { name: "VIP", value: stats.loyalty.vip },
      ]
    : [];
  const loyaltyTotal = loyaltyData.reduce((s, x) => s + x.value, 0);
  const loyaltyColors = ["#e5e5e5", "#a3a3a3", "#525252", "#171717"];

  const queueItems = ops
    ? [
        {
          label: "Orders to confirm (Unfulfilled)",
          count: ops.queue.pendingOrders,
          to: "/admin/orders",
          search: { status: "pending" },
          urgent: true,
        },
        {
          label: "Payments to verify",
          count: ops.queue.paymentsPending,
          to: "/admin/orders",
          search: { status: "pending" },
          urgent: true,
        },
        {
          label: "Returns waiting",
          count: ops.queue.returnsPending,
          to: "/admin/returns",
          search: { status: "pending" },
          urgent: true,
        },
        { label: "Reviews to moderate", count: ops.queue.reviewsPending, to: "/admin/reviews" },
        {
          label: "Customers waiting for a human",
          count: ops.queue.supportWaiting,
          to: "/admin/support",
          urgent: true,
        },
        { label: "Open abandoned carts", count: ops.queue.openCarts, to: "/admin/abandoned-carts" },
        {
          label: "Variants out of stock",
          count: ops.queue.outOfStock,
          to: "/admin/products",
          search: { status: "out" },
        },
      ]
    : [];
  const queueTotal = queueItems.reduce((s, q) => s + q.count, 0);

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="Overview"
        title="Dashboard"
        actions={
          <>
            <div className="flex border border-border bg-white">
              {[1, 7, 14, 30, 90].map((d) => (
                <button
                  key={d}
                  onClick={() => setDays(d)}
                  aria-pressed={days === d}
                  className={`inline-flex min-h-[38px] items-center justify-center px-3 sm:px-3.5 py-2 text-xs uppercase tracking-[0.12em] font-medium transition-colors ${
                    days === d
                      ? "bg-foreground text-background"
                      : "hover:bg-neutral-100 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                void statsQ.refetch();
                void opsQ.refetch();
              }}
              className="inline-flex min-h-[38px] items-center border border-border bg-white px-3.5 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              {statsQ.isFetching || opsQ.isFetching ? "Refreshing…" : "Refresh"}
            </button>
            <Link
              to="/admin/backups"
              className="inline-flex min-h-[38px] items-center border border-border bg-white px-3.5 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
            >
              Data exports →
            </Link>
          </>
        }
      />

      {/* Quick actions — high-frequency operational jumps */}
      <div className="mt-5 flex flex-wrap gap-2">
        {[
          { to: "/admin/products/new", label: "+ New product", primary: true },
          { to: "/admin/orders", label: "Orders" },
          { to: "/admin/steadfast", label: "Steadfast" },
          { to: "/admin/pathao", label: "Pathao" },
          { to: "/admin/returns", label: "Returns" },
          { to: "/admin/support", label: "Support" },
        ].map((a) => (
          <Link
            key={a.to}
            to={a.to}
            className={`inline-flex min-h-[36px] items-center border px-3.5 py-1.5 text-xs uppercase tracking-[0.14em] transition-colors ${
              a.primary
                ? "border-foreground bg-foreground text-background hover:opacity-90"
                : "border-border bg-white text-foreground hover:border-foreground hover:bg-neutral-50"
            }`}
          >
            {a.label}
          </Link>
        ))}
      </div>

      {/* 1 — Overall performance KPIs */}
      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <Card
          label={`Revenue · ${days}d`}
          value={stats ? formatBDT(stats.windowRevenue) : "—"}
          delta={revDelta}
          sub={stats ? `Prev ${days}d: ${formatBDT(stats.prevRevenue)}` : undefined}
        />
        <Card
          label={`Orders · ${days}d`}
          value={stats?.windowOrders ?? "—"}
          delta={ordDelta}
          sub={stats ? `Prev ${days}d: ${stats.prevOrders}` : undefined}
          to="/admin/orders"
        />
        <Card
          label={`Avg order · ${days}d`}
          value={stats ? formatBDT(aov) : "—"}
          delta={stats ? pct(aov, prevAov) : null}
          sub={ops ? `${ops.unitsSold} units sold` : undefined}
        />
        <Card label="Products" value={stats?.products ?? "—"} sub="Active catalog" to="/admin/products" />
      </div>

      {/* Operational Velocity & Direct-Action Metric Cards */}
      <div className="mt-3 sm:mt-4 grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <Card
          label="Unfulfilled"
          value={ops ? ops.queue.pendingOrders : "—"}
          sub="Awaiting dispatch"
          to="/admin/orders"
          search={{ status: "pending" }}
        />
        <Card
          label="Low stock"
          value={stats ? (stats.lowStock?.length ?? 0) : "—"}
          sub="≤ 5 units remaining"
          to="/admin/products"
          search={{ status: "low" }}
        />
        <Card
          label="Couriers"
          value={stats?.orders ? `${stats.orders} total` : "Live Feed"}
          sub="Steadfast & Pathao"
          to="/admin/steadfast"
        />
        <Card
          label="Returns"
          value={ops ? ops.queue.returnsPending : "—"}
          sub="Awaiting review"
          to="/admin/returns"
          search={{ status: "pending" }}
        />
      </div>

      {/* 2 — Latest orders + best sellers */}
      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <div className="border border-border bg-white p-6">
          <div className="flex items-baseline justify-between">
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
              Latest orders
            </p>
            <Link
              to="/admin/orders"
              className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
            >
              All orders →
            </Link>
          </div>
          {!ops ? (
            <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
          ) : ops.recentOrders.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No orders yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-border text-sm">
              {ops.recentOrders.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link
                      to="/admin/orders/$id"
                      params={{ id: o.id }}
                      className="font-medium hover:underline"
                    >
                      {o.order_number}
                    </Link>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {o.customer_name || "Guest"} ·{" "}
                      {new Date(o.created_at).toLocaleDateString("en-GB", {
                        day: "2-digit",
                        month: "short",
                      })}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="tabular-nums">{formatBDT(o.total_bdt)}</p>
                    <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                      Order: {o.status} · Pay: {o.payment_status}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border border-border bg-white p-6">
          <div className="flex items-baseline justify-between">
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
              Best sellers · {days}d
            </p>
            <Link
              to="/admin/products"
              className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
            >
              Catalog →
            </Link>
          </div>
          {!ops ? (
            <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
          ) : ops.topProducts.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              No units sold in the last {days} days.
            </p>
          ) : (
            <ul className="mt-4 space-y-3 text-sm">
              {ops.topProducts.map((p) => {
                const max = ops.topProducts[0].units || 1;
                return (
                  <li key={p.product_id}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate">{p.name}</span>
                      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                        {p.units} units · {formatBDT(p.revenue)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full bg-neutral-100">
                      <div
                        className="h-full bg-foreground"
                        style={{ width: `${Math.max(4, (p.units / max) * 100).toFixed(1)}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* 3 — Action queue: everything that needs a human right now */}
      <div className="mt-8 border border-border bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Needs action</p>
          <p className="text-[11px] tabular-nums text-muted-foreground">
            {ops ? `${queueTotal} open item${queueTotal === 1 ? "" : "s"}` : "Loading…"}
          </p>
        </div>
        {opsQ.isError ? (
          <p className="mt-4 text-sm text-red-700">Couldn't load the action queue.</p>
        ) : !ops ? (
          <div className="mt-4 grid gap-2 md:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-16 animate-pulse bg-neutral-100" />
            ))}
          </div>
        ) : queueTotal === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Nothing is waiting — orders, payments, returns, reviews and support are all clear.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {queueItems
              .filter((q) => q.count > 0)
              .map((q) => (
                <Link
                  key={q.label}
                  to={q.to as any}
                  search={(q as any).search}
                  className="border border-border p-4 transition-colors hover:border-foreground hover:bg-neutral-50"
                >
                  <p className="text-2xl font-medium tabular-nums">{q.count}</p>
                  <p className="mt-1 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    {q.label}
                  </p>
                  {q.urgent && (
                    <p className="mt-2 text-[10px] uppercase tracking-[0.15em] text-red-700">
                      Priority
                    </p>
                  )}
                </Link>
              ))}
          </div>
        )}
      </div>

      {/* `admin_analytics_dashboard` gates every analytics surface below
          (revenue trend, loyalty tiers, status funnel). KPI tiles + system
          status stay visible so the dashboard is never empty. */}
      {analyticsEnabled ? (
        <>
          {/* Revenue trend — current vs previous period */}
          <div className="mt-8 border border-border bg-white p-6">
            <div className="flex items-end justify-between">
              <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                Revenue — current vs previous {days}d
              </p>
            </div>
            <div className="mt-4 h-64">
              {stats ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={stats.series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="2 4" stroke="#e5e5e5" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 10, fill: "#737373" }}
                      tickFormatter={(v) => v.slice(5)}
                      minTickGap={20}
                    />
                    <YAxis
                      tick={{ fontSize: 10, fill: "#737373" }}
                      tickFormatter={(v) => {
                        const n = Number(v);
                        if (n === 0) return "৳0";
                        if (n < 1000) return `৳${Math.round(n)}`;
                        const k = n / 1000;
                        return `৳${Number.isInteger(k) ? k : k.toFixed(1)}k`;
                      }}
                      width={56}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "#fff",
                        border: "1px solid #e5e5e5",
                        fontSize: 12,
                      }}
                      formatter={(v: any, name: any) => [
                        formatBDT(Number(v)),
                        name === "revenue" ? "Current" : "Previous",
                      ]}
                    />
                    <Legend
                      wrapperStyle={{
                        fontSize: 11,
                        textTransform: "uppercase",
                        letterSpacing: "0.15em",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="prevRevenue"
                      name="Previous"
                      stroke="#a3a3a3"
                      fill="#f5f5f5"
                      strokeDasharray="4 3"
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name="Current"
                      stroke="#171717"
                      fill="#e5e5e5"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <p className="text-sm text-muted-foreground">Loading…</p>
              )}
            </div>
          </div>

          {/* Two-column: loyalty tiers + status funnel */}
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <div className="border border-border bg-white p-6">
              <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                Loyalty tiers (lifetime)
              </p>
              <p className="mt-1 text-[11px] text-muted-foreground">
                New (1) · Returning (2-3) · Frequent (4-9) · VIP (10+)
              </p>
              <div className="mt-4 h-56">
                {stats ? (
                  loyaltyTotal === 0 ? (
                    <p className="text-sm text-muted-foreground">No customer orders yet.</p>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={loyaltyData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={45}
                          outerRadius={80}
                          paddingAngle={1}
                        >
                          {loyaltyData.map((_, i) => (
                            <Cell key={i} fill={loyaltyColors[i]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            background: "#fff",
                            border: "1px solid #e5e5e5",
                            fontSize: 12,
                          }}
                        />
                        <Legend
                          wrapperStyle={{
                            fontSize: 11,
                            textTransform: "uppercase",
                            letterSpacing: "0.15em",
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  )
                ) : (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                )}
              </div>
            </div>

            <div className="border border-border bg-white p-6">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                  Order funnel · {days}d
                </p>
                <Link
                  to="/admin/pixel-events"
                  className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
                >
                  Pixel &amp; CAPI funnel →
                </Link>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">{stats?.funnelNote ?? ""}</p>
              <div className="mt-4 h-56">
                {stats ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={stats.statusFunnel}
                      layout="vertical"
                      margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="2 4" stroke="#e5e5e5" horizontal={false} />
                      <XAxis
                        type="number"
                        tick={{ fontSize: 10, fill: "#737373" }}
                        allowDecimals={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="stage"
                        tick={{ fontSize: 11, fill: "#171717" }}
                        width={80}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "#fff",
                          border: "1px solid #e5e5e5",
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="count" fill="#171717" />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                )}
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="mt-8">
          <AdminModuleDisabled flag="admin_analytics_dashboard" title="Analytics dashboard" />
        </div>
      )}

      {/* System status cards */}
      <div className="mt-8 grid gap-4 md:grid-cols-4">
        <Link
          to="/admin/storage"
          className="border border-border bg-white p-6 hover:bg-neutral-50 block"
        >
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Quarantined files
          </p>
          <p className="mt-4 text-2xl font-medium tabular-nums">{health?.quarantined ?? "—"}</p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {health
              ? `${formatBytes(health.quarantineBytes)} reclaimable · ${health.expired} expired`
              : "\u00A0"}
          </p>
        </Link>
        <Link
          to="/admin/storage"
          className="border border-border bg-white p-6 hover:bg-neutral-50 block"
        >
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Last cleanup
          </p>
          <p className="mt-4 text-sm font-medium">
            {health?.lastRunAt ? new Date(health.lastRunAt).toLocaleDateString() : "Never"}
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {health
              ? `${health.recentFilesRemoved} removed · ${formatBytes(health.recentBytesFreed)} freed`
              : "\u00A0"}
          </p>
        </Link>
        <Link
          to="/admin/settings"
          className="border border-border bg-white p-6 hover:bg-neutral-50 block"
        >
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Active theme
          </p>
          <p className="mt-4 text-sm font-medium capitalize">
            {settingsQ.data?.layout.theme ?? "classic"}
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {settingsQ.data
              ? `Storefront: ${settingsQ.data.layout.theme ?? "classic"} · Admin: ${settingsQ.data.layout.admin_theme ?? "classic"}`
              : "\u00A0"}
          </p>
        </Link>
        <Link
          to="/admin/storage"
          className="border border-border bg-white p-6 hover:bg-neutral-50 block"
        >
          <p className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
            Scheduled cleanup
          </p>
          <p className="mt-4 text-sm font-medium">
            {settingsQ.data?.storage?.scheduler_enabled
              ? (settingsQ.data.storage.scheduler_frequency ?? "daily")
              : "Disabled"}
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {settingsQ.data?.storage?.scheduler_enabled
              ? `${settingsQ.data.storage.scheduler_mode} · ${settingsQ.data.storage.retention_days}d retention`
              : "Configure in Storage → Scheduler"}
          </p>
        </Link>
      </div>

      {/* Storage usage — Cloudflare R2 (sole object storage backend) */}
      <div className="mt-8 border border-border bg-white p-6">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
              Storage · Cloudflare R2
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Product photos, custom design uploads, review images.
            </p>
          </div>
          {storage && (
            <p className="text-xs tabular-nums text-muted-foreground">
              <span className="font-medium text-foreground">{formatBytes(storage.totalBytes)}</span>{" "}
              used ·{" "}
              <span className="font-medium text-foreground">
                {formatBytes(storage.remainingBytes)}
              </span>{" "}
              remaining of {formatBytes(storage.quotaBytes)}
            </p>
          )}
        </div>
        {storageError ? (
          <p className="mt-4 text-sm text-red-700">Couldn't load storage usage: {storageError}</p>
        ) : !storage ? (
          <div className="mt-4 space-y-2 animate-pulse">
            <div className="h-3 w-full bg-neutral-100" />
            <div className="h-3 w-2/3 bg-neutral-100" />
          </div>
        ) : (
          <>
            <div className="mt-4 h-3 w-full overflow-hidden bg-neutral-100">
              <div
                className={`h-full transition-[width,background-color] ${storage.usedPercent >= 90 ? "bg-red-600" : storage.usedPercent >= 75 ? "bg-amber-500" : "bg-foreground"}`}
                style={{
                  width: `${Math.min(100, Math.max(0.5, storage.usedPercent)).toFixed(2)}%`,
                }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>
                {storage.usedPercent.toFixed(1)}% used · {storage.totalFiles} file
                {storage.totalFiles === 1 ? "" : "s"}
                {"truncated" in storage && storage.truncated ? " (sampled)" : ""}
              </span>
              {storage.usedPercent >= 90 && (
                <span className="uppercase tracking-[0.15em] text-red-700">Near limit</span>
              )}
            </div>
            {storage.buckets.length > 0 && (
              <ul className="mt-4 divide-y divide-border text-sm">
                {storage.buckets.map((b) => (
                  <li key={b.name} className="flex items-center justify-between py-2">
                    <span className="font-mono text-xs">{b.name}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">
                      {b.files} file{b.files === 1 ? "" : "s"} · {formatBytes(b.bytes)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <div className="mt-8 border border-border bg-white p-6">
        <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Low stock (≤ 5)</p>
        {!stats ? (
          <p className="mt-4 text-sm text-muted-foreground">Loading…</p>
        ) : stats.lowStock.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">All variants healthy.</p>
        ) : (
          <ul className="mt-4 divide-y divide-border text-sm">
            {stats.lowStock.map((v: any, i: number) => (
              <li key={i} className="flex items-center justify-between py-2">
                <Link
                  to="/admin/products/$id"
                  params={{ id: v.product_id }}
                  className="hover:underline"
                >
                  {v.name} <span className="text-muted-foreground">· {v.size}</span>
                </Link>
                <span
                  className={`text-xs uppercase tracking-[0.15em] ${v.stock === 0 ? "text-muted-foreground" : ""}`}
                >
                  {v.stock === 0 ? "Out" : `${v.stock} left`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminShell>
  );
}

function Card({
  label,
  value,
  delta,
  sub,
  to,
  search,
}: {
  label: string;
  value: number | string;
  delta?: { text: string; positive: boolean } | null;
  sub?: string;
  to?: string;
  search?: Record<string, string>;
}) {
  const isFlat = delta && /^[+-]?0(\.0+)?%$/.test(delta.text.trim());
  const deltaColor = isFlat
    ? "text-muted-foreground"
    : delta?.positive
      ? "text-emerald-700"
      : "text-red-700";

  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] sm:text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
          {label}
        </p>
        {to && (
          <span
            aria-hidden
            className="text-xs text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground"
          >
            →
          </span>
        )}
      </div>
      <p className="mt-2 sm:mt-3.5 text-xl sm:text-3xl font-medium tabular-nums">{value}</p>
      {delta && (
        <p
          className={`mt-1 sm:mt-2 text-[10px] sm:text-[11px] uppercase tracking-[0.12em] ${deltaColor}`}
        >
          {isFlat ? "0.0%" : delta.text} vs prev
        </p>
      )}
      {sub && (
        <p className="mt-1 text-[10px] sm:text-[11px] leading-snug text-muted-foreground">{sub}</p>
      )}
    </>
  );
  const cls =
    "group block border border-border bg-white p-3.5 sm:p-5 transition-colors hover:border-foreground/40 hover:bg-neutral-50";
  if (to) {
    return (
      <Link to={to as any} search={search as any} className={cls}>
        {body}
      </Link>
    );
  }
  return <div className={cls}>{body}</div>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(value >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}
