/**
 * /admin/security — Enterprise Security & Activity dashboard.
 * Tabs: Overview • Live • Logins • Orders • Customers • Devices • Alerts • Retention.
 */
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { AdminPageHeader } from "@/components/patterns/admin/AdminPageHeader";
import {
  GhostButton,
  IntelLink,
  RiskBadge,
  downloadCsv,
} from "@/components/admin/security-ui";

import {
  securityOverview,
  securityLiveActivity,
  securityLoginHistory,
  securityOrderRisk,
  securityCustomerSummary,
  securityFraudAlerts,
  securityListTrustedDevices,
  securityRevokeDevice,
  securityGetSettings,
  securityUpdateSettings,
  securityRunRetentionNow,
} from "@/lib/security-audit.functions";


type Tab =
  | "overview"
  | "live"
  | "logins"
  | "orders"
  | "customers"
  | "devices"
  | "alerts"
  | "retention";

const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "live", label: "Live Activity" },
  { id: "logins", label: "Login History" },
  { id: "orders", label: "Order Security" },
  { id: "customers", label: "Customer Security" },
  { id: "devices", label: "Trusted Devices" },
  { id: "alerts", label: "Fraud Alerts" },
  { id: "retention", label: "Retention" },
];

export function SecurityPage({ windowHours: windowProp }: { windowHours?: number } = {}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [localWindow, setLocalWindow] = useState(24);
  const windowHours = windowProp ?? localWindow;

  return (
    <>
      {windowProp === undefined ? (
        <AdminPageHeader
          eyebrow="Compliance"
          title="Security & Activity"
          description="Login, order, and administrator activity with device and location context. Read-only for staff; retention & thresholds require admin."
          actions={
            <select
              value={localWindow}
              onChange={(e) => setLocalWindow(Number(e.target.value))}
              className="border border-border px-3 py-2 text-xs uppercase tracking-[0.2em]"
              aria-label="Time window"
            >
              <option value={1}>Last 1h</option>
              <option value={24}>Last 24h</option>
              <option value={24 * 7}>Last 7d</option>
              <option value={24 * 30}>Last 30d</option>
            </select>
          }
        />
      ) : null}

      <div
        className="-mx-4 flex gap-2 overflow-x-auto border-b border-border px-4 sm:mx-0 sm:flex-wrap sm:px-0"
        role="tablist"
        aria-label="Security activity sections"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-xs uppercase tracking-[0.2em] ${
              tab === t.id
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "overview" && <OverviewTab windowHours={windowHours} />}
        {tab === "live" && <LiveTab />}
        {tab === "logins" && <LoginsTab />}
        {tab === "orders" && <OrdersTab />}
        {tab === "customers" && <CustomersTab />}
        {tab === "devices" && <DevicesTab />}
        {tab === "alerts" && <AlertsTab windowHours={windowHours} />}
        {tab === "retention" && <RetentionTab />}
      </div>
    </>
  );
}

function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="border border-border p-4">
      <div className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">{label}</div>
      <div className="mt-2 text-2xl font-medium">{value}</div>
      {hint ? <div className="mt-1 text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

function OverviewTab({ windowHours }: { windowHours: number }) {
  const fn = useServerFn(securityOverview);
  const q = useQuery({
    queryKey: ["security-overview", windowHours],
    queryFn: () => fn({ data: { windowHours } }),
    refetchInterval: 30_000,
  });
  const d = q.data;
  if (q.isLoading) return <div className="text-sm text-muted-foreground">Loading…</div>;
  if (!d) return <div className="text-sm text-muted-foreground">No data</div>;
  const t = d.totals;
  const maxBucket = Math.max(1, ...d.timeseries.map((b) => b.count));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Page views" value={t.page_views.toLocaleString()} />
        <Stat label="Unique visitors" value={t.unique_sessions.toLocaleString()} />
        <Stat label="Unique IPs" value={t.unique_ips.toLocaleString()} />
        <Stat label="Signed-in users" value={t.unique_users.toLocaleString()} />
        <Stat label="Orders" value={t.orders.toLocaleString()} />
        <Stat label="Admin actions" value={t.admin_actions.toLocaleString()} />
        <Stat
          label="Login success rate"
          value={
            t.login_success_rate == null ? "—" : `${(t.login_success_rate * 100).toFixed(1)}%`
          }
          hint={`${t.login_success} ok · ${t.login_fail} failed`}
        />
        <Stat
          label="High-risk events"
          value={t.high_risk.toLocaleString()}
          hint={`${t.security_events} security events total`}
        />
      </div>

      <div className="border border-border p-4">
        <div className="mb-3 text-xs uppercase tracking-[0.25em] text-muted-foreground">
          Traffic (hourly)
        </div>
        {d.timeseries.length === 0 ? (
          <div className="text-sm text-muted-foreground">No traffic recorded.</div>
        ) : (
          <div className="flex h-24 items-end gap-1">
            {d.timeseries.map((b) => (
              <div
                key={b.t}
                title={`${new Date(b.t).toLocaleString()} · ${b.count}`}
                className="flex-1 bg-foreground"
                style={{ height: `${Math.max(4, (b.count / maxBucket) * 100)}%` }}
              />
            ))}
          </div>
        )}
      </div>

      <div className="border border-border p-4">
        <div className="mb-3 text-xs uppercase tracking-[0.25em] text-muted-foreground">
          Top countries
        </div>
        {d.topCountries.length === 0 ? (
          <div className="text-sm text-muted-foreground">No geo data.</div>
        ) : (
          <div className="space-y-2">
            {d.topCountries.map((c) => (
              <div key={c.country} className="flex items-center gap-3 text-xs">
                <div className="w-16 font-mono">{c.country}</div>
                <div className="h-2 flex-1 bg-muted">
                  <div
                    className="h-full bg-foreground"
                    style={{
                      width: `${(c.count / d.topCountries[0].count) * 100}%`,
                    }}
                  />
                </div>
                <div className="w-12 text-right tabular-nums">{c.count}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function LiveTab() {
  const fn = useServerFn(securityLiveActivity);
  const q = useQuery({
    queryKey: ["security-live"],
    queryFn: () => fn({ data: { limit: 80 } }),
    refetchInterval: 15_000,
  });
  const [kind, setKind] = useState<string>("all");
  const [needle, setNeedle] = useState("");
  const all = q.data?.items ?? [];
  const items = useMemo(() => {
    const n = needle.trim().toLowerCase();
    return all.filter(
      (r) =>
        (kind === "all" || r.kind === kind) &&
        (!n ||
          [r.title, r.subtitle, r.ip, r.country, r.city, r.user_id]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(n))),
    );
  }, [all, kind, needle]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          className="border border-border bg-background px-2 py-1 text-xs uppercase tracking-[0.2em]"
        >
          <option value="all">All kinds</option>
          <option value="page_view">Page views</option>
          <option value="security">Security</option>
          <option value="order">Orders</option>
          <option value="admin">Admin</option>
        </select>
        <input
          value={needle}
          onChange={(e) => setNeedle(e.target.value)}
          placeholder="Filter IP, path, country…"
          className="flex-1 min-w-[180px] border border-border bg-background px-3 py-1.5 text-xs outline-none focus:border-foreground"
        />
        <GhostButton
          onClick={() =>
            downloadCsv(
              `security-live-${new Date().toISOString().slice(0, 10)}.csv`,
              items as any[],
            )
          }
          disabled={items.length === 0}
        >
          Export CSV
        </GhostButton>
      </div>
      <div className="border border-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-[0.15em] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">When</th>
              <th className="px-3 py-2 text-left">Kind</th>
              <th className="px-3 py-2 text-left">Event</th>
              <th className="px-3 py-2 text-left">IP / Location</th>
              <th className="px-3 py-2 text-left">Meta</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                  {q.isLoading ? "Loading…" : "No matching activity."}
                </td>
              </tr>
            ) : (
              items.map((r, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="whitespace-nowrap px-3 py-2 text-xs">
                    {new Date(r.created_at).toLocaleTimeString()}
                  </td>
                  <td className="px-3 py-2 text-xs uppercase tracking-[0.15em]">{r.kind}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.title}
                    {r.subtitle ? (
                      <div className="text-muted-foreground">{r.subtitle}</div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.ip ? (
                      <IntelLink kind="ip" value={r.ip}>
                        <span className="font-mono">{r.ip}</span>
                      </IntelLink>
                    ) : (
                      "—"
                    )}
                    {r.country || r.city ? (
                      <div className="text-muted-foreground">
                        {[r.city, r.country].filter(Boolean).join(", ")}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.risk ? <RiskBadge level={r.risk} /> : null}
                    {r.severity ? (
                      <span className="ml-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                        sev:{r.severity}
                      </span>
                    ) : null}
                    {r.user_id ? (
                      <span className="ml-2">
                        <IntelLink kind="user" value={r.user_id}>
                          <span className="font-mono">{r.user_id.slice(0, 8)}…</span>
                        </IntelLink>
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}


function LoginsTab() {
  const fn = useServerFn(securityLoginHistory);
  const [result, setResult] = useState<"all" | "success" | "failure">("all");
  const q = useQuery({
    queryKey: ["security-logins", result],
    queryFn: () => fn({ data: { result, limit: 200 } }),
    refetchInterval: 30_000,
  });
  const rows = q.data?.rows ?? [];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {(["all", "success", "failure"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setResult(k)}
            className={`border px-3 py-1 text-xs uppercase tracking-[0.2em] ${
              result === k ? "border-foreground" : "border-border text-muted-foreground"
            }`}
          >
            {k}
          </button>
        ))}
        <div className="ml-auto">
          <GhostButton
            onClick={() =>
              downloadCsv(`security-logins-${new Date().toISOString().slice(0, 10)}.csv`, rows)
            }
            disabled={rows.length === 0}
          >
            Export CSV
          </GhostButton>
        </div>
      </div>
      <div className="border border-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-[0.15em] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">When</th>
              <th className="px-3 py-2 text-left">Result</th>
              <th className="px-3 py-2 text-left">Risk</th>
              <th className="px-3 py-2 text-left">User</th>
              <th className="px-3 py-2 text-left">IP / Location</th>
              <th className="px-3 py-2 text-left">Device</th>
              <th className="px-3 py-2 text-left">Message</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                  No logins in range.
                </td>
              </tr>
            ) : (
              rows.map((r: any) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="whitespace-nowrap px-3 py-2 text-xs">
                    {new Date(r.created_at).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-xs uppercase tracking-[0.15em]">
                    {r.event_type === "auth.login_success" ? "success" : "failure"}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.risk_level || r.risk_score != null ? (
                      <RiskBadge level={r.risk_level} score={r.risk_score} />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.user_id ? (
                      <IntelLink kind="user" value={r.user_id}>
                        {r.user_id.slice(0, 8)}…
                      </IntelLink>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.ip ? (
                      <IntelLink kind="ip" value={r.ip}>
                        <span className="font-mono">{r.ip}</span>
                      </IntelLink>
                    ) : (
                      "—"
                    )}
                    <div className="text-muted-foreground">
                      {[r.city, r.region, r.country].filter(Boolean).join(", ") || ""}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {[r.browser, r.os, r.device_type].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className="px-3 py-2 text-xs">{r.message ?? "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OrdersTab() {
  const fn = useServerFn(securityOrderRisk);
  const q = useQuery({
    queryKey: ["security-orders"],
    queryFn: () => fn({ data: { limit: 100 } }),
    refetchInterval: 60_000,
  });
  const rows = q.data?.rows ?? [];
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <GhostButton
          onClick={() =>
            downloadCsv(`security-orders-${new Date().toISOString().slice(0, 10)}.csv`, rows)
          }
          disabled={rows.length === 0}
        >
          Export CSV
        </GhostButton>
      </div>
      <div className="border border-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-[0.15em] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Order</th>
              <th className="px-3 py-2 text-left">Risk</th>
              <th className="px-3 py-2 text-left">When</th>
              <th className="px-3 py-2 text-left">Customer</th>
              <th className="px-3 py-2 text-left">IP</th>
              <th className="px-3 py-2 text-left">Location</th>
              <th className="px-3 py-2 text-left">Device</th>
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-3 py-2 text-right">IP orders</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-3 py-8 text-center text-muted-foreground">
                  No recent orders.
                </td>
              </tr>
            ) : (
              rows.map((r: any) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-3 py-2 font-mono text-xs">
                    <IntelLink kind="order" value={r.id}>
                      {r.order_number}
                    </IntelLink>
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.risk_level || r.risk_score != null ? (
                      <RiskBadge level={r.risk_level} score={r.risk_score} />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">
                    {new Date(r.created_at).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {r.user_id ? (
                      <IntelLink kind="user" value={r.user_id}>
                        {r.customer_name}
                      </IntelLink>
                    ) : (
                      r.customer_name
                    )}
                    <div className="text-muted-foreground">{r.email ?? ""}</div>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.ip_address ? (
                      <IntelLink kind="ip" value={r.ip_address}>
                        {r.ip_address}
                      </IntelLink>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {[r.city, r.region, r.country].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {[r.browser, r.os, r.device_type].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums">
                    ৳{(r.total_bdt ?? 0).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums">
                    {r.orders_from_ip > 1 ? (
                      <span className="font-medium">{r.orders_from_ip}</span>
                    ) : (
                      1
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}


function CustomersTab() {
  const fn = useServerFn(securityCustomerSummary);
  const q = useQuery({
    queryKey: ["security-customers"],
    queryFn: () => fn({ data: { limit: 60 } }),
    refetchInterval: 60_000,
  });
  const rows = q.data?.rows ?? [];
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <GhostButton
          onClick={() =>
            downloadCsv(`security-customers-${new Date().toISOString().slice(0, 10)}.csv`, rows)
          }
          disabled={rows.length === 0}
        >
          Export CSV
        </GhostButton>
      </div>
      <div className="border border-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-[0.15em] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">User</th>
              <th className="px-3 py-2 text-left">Last active</th>
              <th className="px-3 py-2 text-left">Last IP</th>
              <th className="px-3 py-2 text-left">Location</th>
              <th className="px-3 py-2 text-right">Events</th>
              <th className="px-3 py-2 text-right">Failed logins</th>
              <th className="px-3 py-2 text-right">High-risk</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                  No customer activity.
                </td>
              </tr>
            ) : (
              rows.map((r: any) => (
                <tr key={r.user_id} className="border-t border-border">
                  <td className="px-3 py-2 text-xs">
                    <IntelLink kind="user" value={r.user_id}>
                      {(r as any).email ?? (
                        <span className="font-mono">{r.user_id.slice(0, 8)}…</span>
                      )}
                    </IntelLink>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">
                    {new Date(r.last_active).toLocaleString()}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.last_ip ? (
                      <IntelLink kind="ip" value={r.last_ip}>
                        {r.last_ip}
                      </IntelLink>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {[r.last_city, r.last_country].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums">{r.events}</td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums">
                    {r.failed_logins > 0 ? (
                      <span className="font-medium">{r.failed_logins}</span>
                    ) : (
                      0
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums">
                    {r.high_risk > 0 ? (
                      <span className="font-medium">{r.high_risk}</span>
                    ) : (
                      0
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}


function DevicesTab() {
  const listFn = useServerFn(securityListTrustedDevices);
  const revokeFn = useServerFn(securityRevokeDevice);
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["security-devices"],
    queryFn: () => listFn({ data: { limit: 200 } }),
  });
  const m = useMutation({
    mutationFn: (id: string) => revokeFn({ data: { id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["security-devices"] }),
  });
  const rows = q.data?.rows ?? [];
  return (
    <div className="border border-border overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/40 text-xs uppercase tracking-[0.15em] text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left">User</th>
            <th className="px-3 py-2 text-left">Label</th>
            <th className="px-3 py-2 text-left">First seen</th>
            <th className="px-3 py-2 text-left">Last seen</th>
            <th className="px-3 py-2 text-left">IP / Location</th>
            <th className="px-3 py-2 text-left">Status</th>
            <th className="px-3 py-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">
                No trusted devices recorded.
              </td>
            </tr>
          ) : (
            rows.map((r: any) => (
              <tr key={r.id} className="border-t border-border">
                <td className="px-3 py-2 font-mono text-xs">{r.user_id.slice(0, 8)}…</td>
                <td className="px-3 py-2 text-xs">
                  {r.label ?? r.user_agent?.slice(0, 40) ?? "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs">
                  {r.first_seen ? new Date(r.first_seen).toLocaleDateString() : "—"}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-xs">
                  {r.last_seen ? new Date(r.last_seen).toLocaleString() : "—"}
                </td>
                <td className="px-3 py-2 text-xs">
                  {r.last_ip ?? "—"}
                  <div className="text-muted-foreground">
                    {[r.last_city, r.last_country].filter(Boolean).join(", ")}
                  </div>
                </td>
                <td className="px-3 py-2 text-xs">
                  {r.revoked_at ? (
                    <span className="text-red-700">revoked</span>
                  ) : r.trusted ? (
                    <span className="text-green-700">trusted</span>
                  ) : (
                    <span className="text-muted-foreground">pending</span>
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  <button
                    disabled={!!r.revoked_at || m.isPending}
                    onClick={() => m.mutate(r.id)}
                    className="border border-border px-3 py-1 text-[10px] uppercase tracking-[0.2em] disabled:opacity-40"
                  >
                    Revoke
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function AlertsTab({ windowHours }: { windowHours: number }) {
  const fn = useServerFn(securityFraudAlerts);
  const q = useQuery({
    queryKey: ["security-alerts", windowHours],
    queryFn: () => fn({ data: { windowHours } }),
    refetchInterval: 60_000,
  });
  const alerts = q.data?.alerts ?? [];
  const th = q.data?.thresholds;
  return (
    <div className="space-y-4">
      {th ? (
        <div className="border border-border p-3 text-xs text-muted-foreground">
          Thresholds — failed logins/IP: <b>{th.failed_logins_per_ip}</b>, orders/IP:{" "}
          <b>{th.orders_per_ip}</b>, signups/IP: <b>{th.signups_per_ip}</b>. Edit in{" "}
          <b>Retention</b> tab.
        </div>
      ) : null}
      <div className="border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-xs uppercase tracking-[0.15em] text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Severity</th>
              <th className="px-3 py-2 text-left">Alert</th>
              <th className="px-3 py-2 text-left">IP</th>
              <th className="px-3 py-2 text-right">Count</th>
              <th className="px-3 py-2 text-left">Recommendation</th>
            </tr>
          </thead>
          <tbody>
            {alerts.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">
                  No fraud signals in range. ✓
                </td>
              </tr>
            ) : (
              alerts.map((a, i) => (
                <tr key={i} className="border-t border-border">
                  <td className="px-3 py-2 text-xs uppercase tracking-[0.15em]">
                    <span
                      className={
                        a.severity === "critical"
                          ? "text-red-700"
                          : a.severity === "warning"
                          ? "text-orange-700"
                          : "text-muted-foreground"
                      }
                    >
                      {a.severity}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs">{a.kind}</td>
                  <td className="px-3 py-2 font-mono text-xs">{a.ip ?? "—"}</td>
                  <td className="px-3 py-2 text-right text-xs tabular-nums">{a.count}</td>
                  <td className="px-3 py-2 text-xs">{a.hint}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RetentionTab() {
  const getFn = useServerFn(securityGetSettings);
  const updFn = useServerFn(securityUpdateSettings);
  const runFn = useServerFn(securityRunRetentionNow);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["security-settings"], queryFn: () => getFn() });
  const [msg, setMsg] = useState<string | null>(null);

  const m = useMutation({
    mutationFn: (payload: any) => updFn({ data: payload }),
    onSuccess: () => {
      setMsg("Saved.");
      qc.invalidateQueries({ queryKey: ["security-settings"] });
    },
  });
  const runM = useMutation({
    mutationFn: () => runFn(),
    onSuccess: (r) => setMsg(`Retention ran: ${JSON.stringify(r)}`),
  });

  if (q.isLoading || !q.data) {
    return <div className="text-sm text-muted-foreground">Loading…</div>;
  }
  const rd = q.data.retention_days as Record<string, number>;
  const ft = q.data.fraud_thresholds as Record<string, number>;

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    m.mutate({
      retention_days: {
        page_view: Number(fd.get("page_view")),
        security_event: Number(fd.get("security_event")),
        geo_ip_cache: Number(fd.get("geo_ip_cache")),
      },
      fraud_thresholds: {
        failed_logins_per_ip: Number(fd.get("failed_logins_per_ip")),
        orders_per_ip: Number(fd.get("orders_per_ip")),
        signups_per_ip: Number(fd.get("signups_per_ip")),
      },
    });
  }

  return (
    <form onSubmit={onSubmit} className="max-w-2xl space-y-6">
      <section className="border border-border p-4">
        <h3 className="mb-3 text-xs uppercase tracking-[0.25em] text-muted-foreground">
          Data retention (days)
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="text-xs">
            Page views
            <input
              name="page_view"
              type="number"
              min={1}
              max={730}
              defaultValue={rd.page_view ?? 30}
              className="mt-1 w-full border border-border px-2 py-1 text-sm"
            />
          </label>
          <label className="text-xs">
            Security events
            <input
              name="security_event"
              type="number"
              min={1}
              max={730}
              defaultValue={rd.security_event ?? 180}
              className="mt-1 w-full border border-border px-2 py-1 text-sm"
            />
          </label>
          <label className="text-xs">
            Geo IP cache
            <input
              name="geo_ip_cache"
              type="number"
              min={1}
              max={730}
              defaultValue={rd.geo_ip_cache ?? 90}
              className="mt-1 w-full border border-border px-2 py-1 text-sm"
            />
          </label>
        </div>
      </section>

      <section className="border border-border p-4">
        <h3 className="mb-3 text-xs uppercase tracking-[0.25em] text-muted-foreground">
          Fraud thresholds
        </h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="text-xs">
            Failed logins / IP
            <input
              name="failed_logins_per_ip"
              type="number"
              min={1}
              defaultValue={ft.failed_logins_per_ip ?? 8}
              className="mt-1 w-full border border-border px-2 py-1 text-sm"
            />
          </label>
          <label className="text-xs">
            Orders / IP
            <input
              name="orders_per_ip"
              type="number"
              min={1}
              defaultValue={ft.orders_per_ip ?? 6}
              className="mt-1 w-full border border-border px-2 py-1 text-sm"
            />
          </label>
          <label className="text-xs">
            Signups / IP
            <input
              name="signups_per_ip"
              type="number"
              min={1}
              defaultValue={ft.signups_per_ip ?? 5}
              className="mt-1 w-full border border-border px-2 py-1 text-sm"
            />
          </label>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={m.isPending}
          className="border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.25em] text-background disabled:opacity-40"
        >
          {m.isPending ? "Saving…" : "Save settings"}
        </button>
        <button
          type="button"
          disabled={runM.isPending}
          onClick={() => runM.mutate()}
          className="border border-border px-4 py-2 text-xs uppercase tracking-[0.25em] disabled:opacity-40"
        >
          {runM.isPending ? "Running…" : "Run retention now"}
        </button>
        {msg ? <span className="text-xs text-muted-foreground">{msg}</span> : null}
      </div>
    </form>
  );
}
