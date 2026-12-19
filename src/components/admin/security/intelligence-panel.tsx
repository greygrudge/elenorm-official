/**
 * /admin/security-intelligence — Enterprise Security Intelligence.
 * Deep-linkable via ?ip= / ?user= / ?order=. Deterministic (no AI).
 */
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";

import {
  CopyChip,
  GhostButton,
  RiskBadge,
  RiskGauge,
  RiskHeatmap,
  Sparkline,
  scoreToLevel,
} from "@/components/admin/security-ui";
import {
  secIntelDashboard,
  secIntelCustomerScore,
  secIntelCustomerTimeline,
  secIntelCustomerInsights,
  secIntelIpIntelligence,
  secIntelGlobalSearch,
  secIntelOrderVerification,
  adminListBlockedIps,
  adminBlockIp,
  adminUnblockIp,
  adminAnalyzeThreatBatch,
} from "@/lib/security-intelligence.functions";

const searchSchema = z.object({
  ip: z.string().optional(),
  user: z.string().optional(),
  order: z.string().optional(),
  q: z.string().optional(),
});

function Card({
  title,
  right,
  children,
  className,
}: {
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`border border-border ${className ?? ""}`}>
      <header className="flex items-center justify-between border-b border-border px-4 py-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.25em] text-muted-foreground">
          {title}
        </h2>
        {right}
      </header>
      <div className="p-4 text-sm">{children}</div>
    </section>
  );
}

function Kpi({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="border border-border p-3">
      <div className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-medium tabular-nums">{value}</div>
      {hint ? <div className="mt-1 text-[10px] text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

export function IntelligencePanel() {
  const nav = useNavigate();
  const params = useSearch({ strict: false }) as {
    ip?: string;
    user?: string;
    order?: string;
    q?: string;
  };

  const dashFn = useServerFn(secIntelDashboard);
  const dash = useQuery({
    queryKey: ["sec-intel-dashboard"],
    queryFn: () => dashFn(),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const d = (dash.data ?? {}) as any;

  // ── deep-linked panels ───────────────────────────────────────────────
  const ipFn = useServerFn(secIntelIpIntelligence);
  const [ip, setIp] = useState(params.ip ?? "");
  const ipMut = useMutation({ mutationFn: (v: string) => ipFn({ data: { ip: v } }) });

  const scoreFn = useServerFn(secIntelCustomerScore);
  const tlFn = useServerFn(secIntelCustomerTimeline);
  const insightsFn = useServerFn(secIntelCustomerInsights);
  const [uid, setUid] = useState(params.user ?? "");
  const scoreMut = useMutation({ mutationFn: (v: string) => scoreFn({ data: { id: v } }) });
  const tlMut = useMutation({
    mutationFn: (v: string) => tlFn({ data: { userId: v, limit: 100 } }),
  });
  const insMut = useMutation({ mutationFn: (v: string) => insightsFn({ data: { id: v } }) });

  const orderFn = useServerFn(secIntelOrderVerification);
  const [oid, setOid] = useState(params.order ?? "");
  const orderMut = useMutation({ mutationFn: (v: string) => orderFn({ data: { id: v } }) });

  const searchFn = useServerFn(secIntelGlobalSearch);
  const [q, setQ] = useState(params.q ?? "");
  const searchMut = useMutation({ mutationFn: (v: string) => searchFn({ data: { q: v } }) });

  // ── Blocked IPs ───────────────────────────────────────────────────────
  const listBlockedFn = useServerFn(adminListBlockedIps);
  const blockFn = useServerFn(adminBlockIp);
  const unblockFn = useServerFn(adminUnblockIp);
  const blockedQ = useQuery({
    queryKey: ["admin-blocked-ips"],
    queryFn: () => listBlockedFn(),
  });
  const [blockIpInput, setBlockIpInput] = useState("");
  const [blockReasonInput, setBlockReasonInput] = useState("");
  const blockMut = useMutation({
    mutationFn: (data: { ip_address: string; reason: string; risk_score?: number }) =>
      blockFn({ data }),
    onSuccess: () => {
      blockedQ.refetch();
      setBlockIpInput("");
      setBlockReasonInput("");
    },
  });
  const unblockMut = useMutation({
    mutationFn: (id: string) => unblockFn({ data: { id } }),
    onSuccess: () => blockedQ.refetch(),
  });

  const analyzeThreatsFn = useServerFn(adminAnalyzeThreatBatch);
  const [threatReport, setThreatReport] = useState<any>(null);
  const threatMut = useMutation({
    mutationFn: () => analyzeThreatsFn(),
    onSuccess: (data: any) => {
      setThreatReport(data);
      toast.success(
        `High-Speed Threat Scan: ${data.total_events_analyzed} events analyzed across ${data.distinct_ips} IPs via ${data.engine ?? "WASM"}`,
      );
    },
    onError: (err: any) => {
      toast.error(err?.message || "Failed to analyze security threats");
    },
  });

  const loadIp = (v: string) => {
    setIp(v);
    ipMut.mutate(v);
    nav({ search: (p: Record<string, unknown>) => ({ ...p, ip: v }) as never, replace: true });
  };
  const loadCustomer = (v: string) => {
    setUid(v);
    scoreMut.mutate(v);
    tlMut.mutate(v);
    insMut.mutate(v);
    nav({ search: (p: Record<string, unknown>) => ({ ...p, user: v }) as never, replace: true });
  };
  const loadOrder = (v: string) => {
    setOid(v);
    orderMut.mutate(v);
    nav({ search: (p: Record<string, unknown>) => ({ ...p, order: v }) as never, replace: true });
  };
  const runSearch = (v: string) => {
    setQ(v);
    searchMut.mutate(v);
    nav({ search: (p: Record<string, unknown>) => ({ ...p, q: v }) as never, replace: true });
  };

  // Auto-load from URL on first mount / when params change externally.
  useEffect(() => {
    if (params.ip && !ipMut.data && !ipMut.isPending) ipMut.mutate(params.ip);
    if (params.user && !scoreMut.data && !scoreMut.isPending) {
      scoreMut.mutate(params.user);
      tlMut.mutate(params.user);
      insMut.mutate(params.user);
    }
    if (params.order && !orderMut.data && !orderMut.isPending) orderMut.mutate(params.order);
    if (params.q && !searchMut.data && !searchMut.isPending) searchMut.mutate(params.q);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.ip, params.user, params.order, params.q]);

  const failedTrend = (d.failed_login_trend ?? []) as Array<{ bucket: string; attempts: number }>;
  const heatmap = (d.risk_heatmap ?? []) as Array<{
    dow: number;
    hour: number;
    events: number;
    weight: number;
  }>;
  const distribution = (d.score_distribution ?? []) as Array<{ bucket: string; count: number }>;
  const distTotal = useMemo(
    () => distribution.reduce((s, r) => s + Number(r.count), 0),
    [distribution],
  );
  const distMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of distribution) m.set(r.bucket, Number(r.count));
    return m;
  }, [distribution]);

  const ipRes = ipMut.data as any;
  const scoreRes = scoreMut.data as any;
  const orderRes = orderMut.data as any;
  const searchRes = searchMut.data as any;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
          Fraud &amp; trust — deterministic risk scoring, device recognition, IP &amp; customer
          profiles
        </p>
        <GhostButton onClick={() => dash.refetch()} disabled={dash.isFetching}>
          {dash.isFetching ? "Refreshing…" : "Refresh"}
        </GhostButton>
      </div>

      {/* KPI row */}
      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="New devices (24h)" value={d.new_devices_today ?? 0} />
        <Kpi
          label="Failed logins (24h)"
          value={failedTrend.reduce((s, b) => s + Number(b.attempts), 0)}
          hint={`${failedTrend.length} active hour buckets`}
        />
        <Kpi
          label="Suspicious orders"
          value={(d.suspicious_orders ?? []).length}
          hint="risk ≥ 60"
        />
        <Kpi label="High-risk customers (30d)" value={(d.high_risk_customers ?? []).length} />
      </div>

      {/* Trends + distribution */}
      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Failed login trend (24h)" className="lg:col-span-2">
          <Sparkline
            ariaLabel="Failed logins per hour"
            points={failedTrend.map((b) => Number(b.attempts))}
          />
          <div className="mt-2 flex justify-between text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
            <span>
              {failedTrend[0] ? new Date(failedTrend[0].bucket).toLocaleTimeString() : "—"}
            </span>
            <span>
              peak{" "}
              {failedTrend.length ? Math.max(...failedTrend.map((b) => Number(b.attempts))) : 0}
            </span>
            <span>now</span>
          </div>
        </Card>
        <Card title="Order risk distribution (30d)">
          {distTotal === 0 ? (
            <div className="text-xs text-muted-foreground">No orders in window.</div>
          ) : (
            <div className="space-y-2">
              {(["low", "medium", "high", "critical"] as const).map((k) => {
                const c = distMap.get(k) ?? 0;
                return (
                  <div key={k} className="flex items-center gap-2 text-xs">
                    <div className="w-16">
                      <RiskBadge level={k} />
                    </div>
                    <div className="h-2 flex-1 bg-muted">
                      <div
                        className="h-full bg-foreground"
                        style={{ width: `${(c / Math.max(1, distTotal)) * 100}%` }}
                      />
                    </div>
                    <div className="w-8 text-right tabular-nums">{c}</div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* Heatmap + countries */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Risk heatmap (7d × hour)" className="lg:col-span-2">
          {heatmap.length === 0 ? (
            <div className="text-xs text-muted-foreground">No security events recorded.</div>
          ) : (
            <RiskHeatmap cells={heatmap} />
          )}
        </Card>
        <Card title="Top active countries (7d)">
          <ul className="space-y-1 text-xs">
            {(d.top_countries ?? []).map((c: any) => (
              <li key={c.country} className="flex items-center gap-2">
                <div className="w-14 font-mono">{c.country}</div>
                <div className="h-2 flex-1 bg-muted">
                  <div
                    className="h-full bg-foreground"
                    style={{
                      width: `${
                        (Number(c.hits) /
                          Math.max(1, Number((d.top_countries ?? [])[0]?.hits ?? 1))) *
                        100
                      }%`,
                    }}
                  />
                </div>
                <div className="w-10 text-right tabular-nums">{c.hits}</div>
              </li>
            ))}
            {(d.top_countries ?? []).length === 0 && (
              <li className="text-muted-foreground">No geo data.</li>
            )}
          </ul>
        </Card>
      </div>

      {/* Watchlists */}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Card title="Suspicious orders">
          <ul className="space-y-1 text-xs">
            {(d.suspicious_orders ?? []).map((o: any) => (
              <li key={o.id} className="flex items-center justify-between gap-2">
                <button
                  className="truncate font-mono underline-offset-4 hover:underline"
                  onClick={() => loadOrder(o.id)}
                >
                  {o.order_number}
                </button>
                <RiskBadge level={o.risk_level} score={o.risk_score} />
              </li>
            ))}
            {(d.suspicious_orders ?? []).length === 0 && (
              <li className="text-muted-foreground">No high-risk orders.</li>
            )}
          </ul>
        </Card>
        <Card title="High-risk customers (30d)">
          <ul className="space-y-1 text-xs">
            {(d.high_risk_customers ?? []).map((c: any) => (
              <li key={c.user_id} className="flex items-center justify-between gap-2">
                <button
                  className="truncate font-mono underline-offset-4 hover:underline"
                  onClick={() => loadCustomer(c.user_id)}
                >
                  {c.user_id.slice(0, 8)}…
                </button>
                <span className="font-mono">{c.high_risk_events}</span>
              </li>
            ))}
            {(d.high_risk_customers ?? []).length === 0 && (
              <li className="text-muted-foreground">None.</li>
            )}
          </ul>
        </Card>
        <Card title="Most active customers (7d)">
          <ul className="space-y-1 text-xs">
            {(d.most_active_customers ?? []).map((c: any) => (
              <li key={c.user_id} className="flex items-center justify-between gap-2">
                <button
                  className="truncate font-mono underline-offset-4 hover:underline"
                  onClick={() => loadCustomer(c.user_id)}
                >
                  {c.user_id.slice(0, 8)}…
                </button>
                <span className="font-mono">{c.activity}</span>
              </li>
            ))}
            {(d.most_active_customers ?? []).length === 0 && (
              <li className="text-muted-foreground">No activity.</li>
            )}
          </ul>
        </Card>
      </div>

      {/* Global search */}
      <div className="mt-6">
        <Card title="Global security search">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (q.trim()) runSearch(q.trim());
            }}
          >
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search IP, email, username, order #, device hash…"
              className="flex-1 border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            />
            <GhostButton disabled={searchMut.isPending}>
              {searchMut.isPending ? "Searching…" : "Search"}
            </GhostButton>
          </form>
          {searchRes && (
            <div className="mt-4 grid grid-cols-1 gap-4 text-xs md:grid-cols-2 xl:grid-cols-4">
              <div>
                <div className="mb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  IPs
                </div>
                {(searchRes.ips ?? []).length === 0 ? (
                  <div className="text-muted-foreground">—</div>
                ) : (
                  (searchRes.ips ?? []).map((r: any) => (
                    <button
                      key={r.ip}
                      className="block truncate font-mono underline-offset-4 hover:underline"
                      onClick={() => loadIp(r.ip)}
                    >
                      {r.ip}
                    </button>
                  ))
                )}
              </div>
              <div>
                <div className="mb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  Users
                </div>
                {(searchRes.users ?? []).length === 0 ? (
                  <div className="text-muted-foreground">—</div>
                ) : (
                  (searchRes.users ?? []).map((r: any) => (
                    <button
                      key={r.user_id}
                      className="block truncate underline-offset-4 hover:underline"
                      onClick={() => loadCustomer(r.user_id)}
                    >
                      {r.email ?? r.username ?? r.user_id.slice(0, 8)}
                    </button>
                  ))
                )}
              </div>
              <div>
                <div className="mb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  Orders
                </div>
                {(searchRes.orders ?? []).length === 0 ? (
                  <div className="text-muted-foreground">—</div>
                ) : (
                  (searchRes.orders ?? []).map((r: any) => (
                    <button
                      key={r.id}
                      className="block truncate underline-offset-4 hover:underline"
                      onClick={() => loadOrder(r.id)}
                    >
                      <span className="font-mono">{r.order_number}</span>{" "}
                      <span className="text-muted-foreground">
                        {r.customer_name ?? r.email ?? ""}
                      </span>
                    </button>
                  ))
                )}
              </div>
              <div>
                <div className="mb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  Devices
                </div>
                {(searchRes.devices ?? []).length === 0 ? (
                  <div className="text-muted-foreground">—</div>
                ) : (
                  (searchRes.devices ?? []).map((r: any) => (
                    <button
                      key={r.id}
                      className="block truncate underline-offset-4 hover:underline"
                      onClick={() => loadCustomer(r.user_id)}
                      title="Open owner profile"
                    >
                      {r.device_name ?? r.device_hash?.slice(0, 12) ?? r.id.slice(0, 10)}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* IP intelligence */}
      <div className="mt-6">
        <Card title="IP intelligence" right={ipRes ? <RiskBadge level={ipRes.risk_level} /> : null}>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (ip.trim()) loadIp(ip.trim());
            }}
          >
            <input
              value={ip}
              onChange={(e) => setIp(e.target.value)}
              placeholder="IPv4 or IPv6"
              className="flex-1 border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            />
            <GhostButton disabled={ipMut.isPending}>
              {ipMut.isPending ? "…" : "Inspect"}
            </GhostButton>
          </form>
          {ipRes && (
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Kpi
                label="First seen"
                value={ipRes.first_seen ? new Date(ipRes.first_seen).toLocaleString() : "—"}
              />
              <Kpi
                label="Last seen"
                value={ipRes.last_seen ? new Date(ipRes.last_seen).toLocaleString() : "—"}
              />
              <Kpi label="Users" value={ipRes.users_count ?? 0} />
              <Kpi label="Orders" value={ipRes.orders_count ?? 0} />
              <Kpi label="Logins" value={ipRes.login_count ?? 0} />
              <Kpi label="Failed logins" value={ipRes.failed_login_count ?? 0} />
              <Kpi label="Countries" value={(ipRes.countries ?? []).join(", ") || "—"} />
              <div className="border border-border p-3">
                <div className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  IP
                </div>
                <div className="mt-1">
                  <CopyChip value={ip} />
                </div>
              </div>
              <div className="col-span-2 md:col-span-4">
                <div className="mb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  Customers on this IP
                </div>
                <ul className="space-y-1 text-xs">
                  {(ipRes.customers ?? []).length === 0 ? (
                    <li className="text-muted-foreground">—</li>
                  ) : (
                    (ipRes.customers ?? []).map((c: any, i: number) => (
                      <li key={i} className="flex items-center justify-between gap-2">
                        <button
                          className="truncate underline-offset-4 hover:underline"
                          onClick={() => c.user_id && loadCustomer(c.user_id)}
                          disabled={!c.user_id}
                        >
                          {c.customer_name ?? c.email ?? c.user_id ?? "guest"}
                        </button>
                        <span className="font-mono tabular-nums">{c.orders}</span>
                      </li>
                    ))
                  )}
                </ul>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setBlockIpInput(ip);
                      setBlockReasonInput("Suspicious traffic / manual admin block");
                    }}
                    className="border border-destructive px-3 py-1 text-xs text-destructive hover:bg-destructive hover:text-destructive-foreground uppercase tracking-wider font-semibold"
                  >
                    Block This IP
                  </button>
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Rust WebAssembly Threat Analyzer Engine */}
      <div className="mt-6">
        <Card
          title="Security Log Threat Analyzer (Rust WASM / Fallback Engine)"
          right={
            <button
              type="button"
              onClick={() => threatMut.mutate()}
              disabled={threatMut.isPending}
              className="border border-border bg-background px-3 py-1 text-[10px] font-semibold uppercase tracking-wider hover:bg-muted disabled:opacity-50"
            >
              {threatMut.isPending ? "Analyzing Events…" : "Run Threat Scan"}
            </button>
          }
        >
          {threatReport ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 font-mono text-xs">
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase text-muted-foreground font-sans">
                    Events Analyzed
                  </div>
                  <div className="text-lg font-bold text-foreground mt-1">
                    {threatReport.total_events_analyzed}
                  </div>
                </div>
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase text-muted-foreground font-sans">
                    Distinct IPs
                  </div>
                  <div className="text-lg font-bold text-foreground mt-1">
                    {threatReport.distinct_ips}
                  </div>
                </div>
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase text-muted-foreground font-sans">
                    High Risk Threats
                  </div>
                  <div className="text-lg font-bold text-destructive mt-1">
                    {threatReport.high_risk_ips}
                  </div>
                </div>
                <div className="border border-border p-3">
                  <div className="text-[10px] uppercase text-muted-foreground font-sans">
                    Active Engine
                  </div>
                  <div className="text-xs font-bold uppercase mt-2 px-1.5 py-0.5 inline-block bg-muted text-foreground">
                    {threatReport.engine ?? "rust-wasm"}
                  </div>
                </div>
              </div>

              {threatReport.threats && threatReport.threats.length > 0 && (
                <div className="overflow-x-auto border border-border">
                  <table className="w-full text-left text-xs font-mono">
                    <thead className="border-b border-border bg-muted/30 text-[10px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Flagged IP</th>
                        <th className="px-3 py-2">Total Events</th>
                        <th className="px-3 py-2">Failures</th>
                        <th className="px-3 py-2">Risk Score</th>
                        <th className="px-3 py-2">Classification</th>
                        <th className="px-3 py-2 text-right">Quick Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border text-[11px]">
                      {threatReport.threats.slice(0, 5).map((t: any) => (
                        <tr key={t.ip_address} className="hover:bg-muted/20">
                          <td className="px-3 py-2 font-bold">{t.ip_address}</td>
                          <td className="px-3 py-2 text-muted-foreground">{t.total_events}</td>
                          <td className="px-3 py-2 text-muted-foreground">{t.failed_attempts}</td>
                          <td className="px-3 py-2 font-bold text-destructive">
                            {t.risk_score}/100
                          </td>
                          <td className="px-3 py-2">
                            <span className="bg-destructive/10 text-destructive border border-destructive/20 px-1 py-0.5 text-[9px] uppercase font-bold">
                              {t.threat_type}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setBlockIpInput(t.ip_address);
                                setBlockReasonInput(
                                  `Automated threat detection: ${t.threat_type} (risk ${t.risk_score})`,
                                );
                              }}
                              className="text-[10px] uppercase tracking-wider text-destructive hover:underline"
                            >
                              Block IP →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Scan hundreds of recent audit and security events at sub-millisecond Rust WebAssembly
              speed to detect brute-force patterns and anomaly scores.
            </p>
          )}
        </Card>
      </div>

      {/* Firewall & Blocked IPs */}
      <div className="mt-6">
        <Card
          title={`Active IP Blocklist (${(blockedQ.data ?? []).filter((b: any) => b.is_active).length})`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (blockIpInput.trim() && blockReasonInput.trim()) {
                blockMut.mutate({
                  ip_address: blockIpInput.trim(),
                  reason: blockReasonInput.trim(),
                });
              }
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              value={blockIpInput}
              onChange={(e) => setBlockIpInput(e.target.value)}
              placeholder="IP address (e.g. 192.168.1.1)"
              required
              className="flex-1 border border-border bg-background px-3 py-2 text-xs outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground font-mono"
            />
            <input
              value={blockReasonInput}
              onChange={(e) => setBlockReasonInput(e.target.value)}
              placeholder="Reason (e.g. Brute-force login attempts)"
              required
              className="flex-1 border border-border bg-background px-3 py-2 text-xs outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            />
            <button
              type="submit"
              disabled={blockMut.isPending}
              className="border border-destructive bg-destructive px-4 py-2 text-xs font-semibold uppercase tracking-wider text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50"
            >
              {blockMut.isPending ? "Blocking…" : "Add to Blocklist"}
            </button>
          </form>

          <div className="mt-4 overflow-x-auto border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/30 text-[10px] uppercase tracking-wider text-muted-foreground font-mono">
                <tr>
                  <th className="px-3 py-2">IP Address</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-3 py-2">Risk Score</th>
                  <th className="px-3 py-2">Blocked At</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono text-[11px]">
                {(blockedQ.data ?? []).length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-3 py-6 text-center text-muted-foreground font-sans text-xs"
                    >
                      No blocked IP addresses currently recorded.
                    </td>
                  </tr>
                ) : (
                  (blockedQ.data ?? []).map((b: any) => (
                    <tr key={b.id} className="hover:bg-muted/20">
                      <td className="px-3 py-2 font-bold text-foreground">{b.ip_address}</td>
                      <td className="px-3 py-2 text-muted-foreground font-sans">{b.reason}</td>
                      <td className="px-3 py-2 text-destructive font-bold">{b.risk_score}</td>
                      <td className="px-3 py-2 text-muted-foreground font-sans">
                        {new Date(b.created_at).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 font-sans">
                        {b.is_active ? (
                          <span className="bg-destructive/10 text-destructive border border-destructive/20 px-1.5 py-0.5 text-[10px] font-bold uppercase">
                            Blocked
                          </span>
                        ) : (
                          <span className="bg-muted text-muted-foreground px-1.5 py-0.5 text-[10px] uppercase">
                            Unblocked
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-sans">
                        {b.is_active && (
                          <button
                            type="button"
                            disabled={unblockMut.isPending}
                            onClick={() => unblockMut.mutate(b.id)}
                            className="text-xs text-foreground underline hover:text-destructive"
                          >
                            Unblock
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      {/* Customer profile */}
      <div className="mt-6">
        <Card title="Customer security profile">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (uid.trim()) loadCustomer(uid.trim());
            }}
          >
            <input
              value={uid}
              onChange={(e) => setUid(e.target.value)}
              placeholder="user_id (uuid)"
              className="flex-1 border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            />
            <GhostButton disabled={scoreMut.isPending}>
              {scoreMut.isPending ? "…" : "Load"}
            </GhostButton>
          </form>
          {scoreRes && (
            <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
              <div>
                <RiskGauge
                  score={Number(scoreRes.score ?? 0)}
                  level={
                    scoreRes.grade
                      ? String(scoreRes.grade).toLowerCase().replace(/ /g, "_")
                      : scoreToLevel(Number(scoreRes.score ?? 0))
                  }
                />
                <div className="mt-4">
                  <div className="mb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                    Grade
                  </div>
                  <div className="text-sm font-medium capitalize">
                    {(scoreRes.grade ?? "").toString().replace(/_/g, " ") || "—"}
                  </div>
                </div>
                <div className="mt-4">
                  <div className="mb-2 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                    Contributing factors
                  </div>
                  <ul className="space-y-1 text-xs">
                    {(scoreRes.factors ?? []).map((f: any, i: number) => (
                      <li key={i} className="flex items-center justify-between gap-2">
                        <span>{f.code}</span>
                        <span
                          className={`tabular-nums ${
                            Number(f.weight) < 0 ? "text-muted-foreground" : "font-medium"
                          }`}
                        >
                          {Number(f.weight) > 0 ? "+" : ""}
                          {f.weight}
                        </span>
                      </li>
                    ))}
                    {(!scoreRes.factors || scoreRes.factors.length === 0) && (
                      <li className="text-muted-foreground">No signals.</li>
                    )}
                  </ul>
                </div>
              </div>
              <div>
                <div className="mb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  Deterministic insights
                </div>
                <ul className="list-disc space-y-1 pl-4 text-xs">
                  {(insMut.data ?? []).map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                  {(!insMut.data || insMut.data.length === 0) && (
                    <li className="text-muted-foreground">No noteworthy signals.</li>
                  )}
                </ul>
                <div className="mb-1 mt-4 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  Timeline ({(tlMut.data ?? []).length})
                </div>
                <ul className="max-h-72 space-y-1 overflow-auto border border-border p-2 text-xs">
                  {(tlMut.data ?? []).map((row, i) => (
                    <li key={i} className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate">
                        <span className="font-mono text-muted-foreground">{row.kind}</span>{" "}
                        {row.label}
                        {row.ip ? (
                          <button
                            className="ml-2 font-mono text-[10px] text-muted-foreground underline-offset-4 hover:underline"
                            onClick={() => loadIp(row.ip!)}
                          >
                            {row.ip}
                          </button>
                        ) : null}
                      </span>
                      <span className="whitespace-nowrap text-[10px] text-muted-foreground">
                        {new Date(row.occurred_at).toLocaleString()}
                      </span>
                    </li>
                  ))}
                  {(tlMut.data ?? []).length === 0 && (
                    <li className="text-muted-foreground">No events recorded.</li>
                  )}
                </ul>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Order verification */}
      <div className="mb-10 mt-6">
        <Card title="Order verification">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (oid.trim()) loadOrder(oid.trim());
            }}
          >
            <input
              value={oid}
              onChange={(e) => setOid(e.target.value)}
              placeholder="order id (uuid)"
              className="flex-1 border border-border bg-background px-3 py-2 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
            />
            <GhostButton disabled={orderMut.isPending}>
              {orderMut.isPending ? "…" : "Verify"}
            </GhostButton>
          </form>
          {orderRes && orderRes.order_id && (
            <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
              <div>
                <RiskGauge score={Number(orderRes.risk?.score ?? 0)} level={orderRes.risk?.level} />
                <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
                  <Kpi label="Order" value={orderRes.order_number ?? "—"} />
                  <Kpi
                    label="Account age"
                    value={
                      orderRes.account_age_days != null ? `${orderRes.account_age_days}d` : "guest"
                    }
                  />
                  <Kpi label="Same-IP orders" value={orderRes.same_ip_orders ?? 0} />
                  <div className="border border-border p-3">
                    <div className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                      IP
                    </div>
                    <div className="mt-1">
                      {orderRes.ip ? (
                        <button
                          className="font-mono text-xs underline-offset-4 hover:underline"
                          onClick={() => loadIp(orderRes.ip)}
                        >
                          {orderRes.ip}
                        </button>
                      ) : (
                        "—"
                      )}
                    </div>
                  </div>
                </div>
                <div className="mt-3 text-xs text-muted-foreground">
                  Location: {[orderRes.city, orderRes.country].filter(Boolean).join(", ") || "—"}
                </div>
              </div>
              <div>
                <div className="mb-1 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  Contributing factors
                </div>
                <ul className="space-y-1 text-xs">
                  {(orderRes.risk?.factors ?? []).map((f: any, i: number) => (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <span className="font-mono">{f.code}</span>
                      <span className="text-muted-foreground">{f.detail ?? ""}</span>
                    </li>
                  ))}
                  {(!orderRes.risk?.factors || orderRes.risk.factors.length === 0) && (
                    <li className="text-muted-foreground">No adverse factors.</li>
                  )}
                </ul>
                <div className="mb-1 mt-4 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                  Logins before order
                </div>
                <ul className="space-y-1 text-xs">
                  {(orderRes.logins_before ?? []).map((l: any, i: number) => (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        <span className="font-mono">{l.event_type}</span> — {l.ip ?? "?"}{" "}
                        {l.country ? `(${l.country})` : ""}
                      </span>
                      <span className="text-[10px] text-muted-foreground">
                        {new Date(l.created_at).toLocaleString()}
                      </span>
                    </li>
                  ))}
                  {(!orderRes.logins_before || orderRes.logins_before.length === 0) && (
                    <li className="text-muted-foreground">No prior logins.</li>
                  )}
                </ul>
              </div>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
