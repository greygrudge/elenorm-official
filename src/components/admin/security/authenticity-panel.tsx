/**
 * Authenticity panel — customer identity and fraud-signal review for the
 * unified Security workspace.
 *
 * Three sections:
 *  • Flagged orders — the review queue produced by the authenticity engine.
 *  • Devices — browser fingerprints seen on the storefront, with sharing and
 *    automation signals.
 *  • Watchlist — repeat-offender entries (phone / email / IP / device) that
 *    raise the risk score of future orders.
 *  • Identity strength — per-customer identity assessment lookup.
 *
 * Everything here is advisory: no signal on this screen blocks a customer.
 */
import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  authenticityOverview,
  listDeviceSignals,
  listIdentityFlags,
  upsertIdentityFlag,
  deleteIdentityFlag,
  saveDeviceNote,
  customerIdentityStrength,
  reassessOrderRisk,
} from "@/lib/security-authenticity.functions";
import { AdminSection } from "@/components/patterns/admin/AdminSection";
import { AdminStatCard } from "@/components/patterns/admin/AdminStatCard";
import { AdminEmptyState } from "@/components/patterns/admin/AdminEmptyState";
import { RiskBadge } from "@/components/admin/security-ui";
import { csvCell } from "@/lib/csv";
import {
  Fingerprint,
  ShieldAlert,
  Search,
  Loader2,
  RefreshCw,
  Trash2,
  Plus,
  Bot,
  UserCheck,
  Download,
  ArrowRight,
} from "lucide-react";

type Kind = "phone" | "email" | "ip" | "fingerprint";

const KINDS: { id: Kind; label: string }[] = [
  { id: "phone", label: "Phone" },
  { id: "email", label: "Email" },
  { id: "ip", label: "IP address" },
  { id: "fingerprint", label: "Device" },
];

const input =
  "w-full min-h-[40px] border border-border bg-background px-3 text-sm outline-none focus:border-foreground";
const btn =
  "inline-flex min-h-[40px] items-center gap-2 border border-border px-3 text-[11px] uppercase tracking-[0.16em] hover:bg-neutral-100 disabled:opacity-50";
const btnPrimary =
  "inline-flex min-h-[40px] items-center gap-2 bg-foreground px-4 text-[11px] uppercase tracking-[0.16em] text-background hover:opacity-90 disabled:opacity-50";

function shortFp(fp: string) {
  return `${fp.slice(0, 10)}…${fp.slice(-4)}`;
}

function fmtDate(v: string | null) {
  if (!v) return "—";
  return new Date(v).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
}

export function AuthenticityPanel() {
  const overviewFn = useServerFn(authenticityOverview);
  const q = useQuery({
    queryKey: ["security-authenticity"],
    queryFn: () => overviewFn({ data: {} }),
    staleTime: 60_000,
  });
  const data = q.data as any;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <AdminStatCard label="Devices seen" value={q.isLoading ? "…" : (data?.devices ?? 0)} />
        <AdminStatCard
          label="Suspicious devices"
          value={q.isLoading ? "…" : (data?.suspiciousDevices ?? 0)}
        />
        <AdminStatCard
          label="Watchlist entries"
          value={q.isLoading ? "…" : (data?.activeFlags ?? 0)}
        />
        <AdminStatCard label="Auto-detected" value={q.isLoading ? "…" : (data?.autoFlags ?? 0)} />
        <AdminStatCard
          label="Avg risk (30d)"
          value={q.isLoading ? "…" : (data?.avgRisk30d ?? 0)}
          hint={`${data?.assessedOrders30d ?? 0} orders assessed`}
        />
      </div>

      <FlaggedOrders
        rows={data?.flaggedOrders ?? []}
        loading={q.isLoading}
        onDone={() => q.refetch()}
      />
      <DevicesSection />
      <WatchlistSection onChanged={() => q.refetch()} />
      <IdentityLookup />
    </div>
  );
}

/* ------------------------------------------------------------------ */

type FlaggedOrder = {
  id: string;
  order_number: string;
  customer_name: string | null;
  total_bdt: number;
  status: string;
  risk_score: number | null;
  risk_level: string | null;
  risk_factors: { code: string; weight: number; detail: string }[] | null;
  created_at: string;
};

function FlaggedOrders({
  rows,
  loading,
  onDone,
}: {
  rows: FlaggedOrder[];
  loading: boolean;
  onDone: () => void;
}) {
  const reassess = useServerFn(reassessOrderRisk);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const run = async (id: string) => {
    setBusy(id);
    try {
      await reassess({ data: { orderId: id } });
      toast.success("Risk re-assessed.");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not re-assess this order.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <AdminSection
      title="Flagged orders"
      description="Orders scored 60+ in the last 30 days. Flag-only — none of these were blocked or held."
    >
      {loading ? (
        <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading review queue…
        </div>
      ) : rows.length === 0 ? (
        <AdminEmptyState
          icon={<ShieldAlert className="size-5" />}
          title="No flagged orders"
          description="Nothing in the last 30 days crossed the review threshold."
        />
      ) : (
        <div className="divide-y divide-border border border-border">
          {rows.map((o) => (
            <div key={o.id} className="p-3">
              <div className="flex flex-wrap items-center gap-3">
                <RiskBadge level={(o.risk_level as any) ?? "low"} score={o.risk_score ?? 0} />
                <Link
                  to="/admin/orders/$id"
                  params={{ id: o.id }}
                  className="text-sm font-medium underline-offset-4 hover:underline"
                >
                  {o.order_number}
                </Link>
                <span className="text-sm text-muted-foreground">{o.customer_name ?? "—"}</span>
                <span className="text-xs uppercase tracking-[0.16em] text-muted-foreground">
                  {o.status}
                </span>
                <span className="text-sm">৳{Number(o.total_bdt ?? 0).toLocaleString("en-BD")}</span>
                <span className="text-xs text-muted-foreground">{fmtDate(o.created_at)}</span>
                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    className={btn}
                    onClick={() => setOpen(open === o.id ? null : o.id)}
                  >
                    {open === o.id ? "Hide signals" : "Signals"}
                  </button>
                  <button
                    type="button"
                    className={btn}
                    disabled={busy === o.id}
                    onClick={() => void run(o.id)}
                  >
                    {busy === o.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="size-3.5" />
                    )}
                    Re-assess
                  </button>
                </div>
              </div>
              {open === o.id && (
                <ul className="mt-3 space-y-1 border-t border-border pt-3">
                  {(o.risk_factors ?? []).length === 0 ? (
                    <li className="text-sm text-muted-foreground">No factors recorded.</li>
                  ) : (
                    (o.risk_factors ?? []).map((f, i) => (
                      <li key={`${f.code}-${i}`} className="flex items-start gap-3 text-sm">
                        <span
                          className={`min-w-[46px] text-right text-xs tabular-nums ${
                            f.weight > 0 ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {f.weight > 0 ? `+${f.weight}` : f.weight}
                        </span>
                        <span className="text-muted-foreground">{f.detail}</span>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
    </AdminSection>
  );
}

/* ------------------------------------------------------------------ */

function DevicesSection() {
  const listFn = useServerFn(listDeviceSignals);
  const noteFn = useServerFn(saveDeviceNote);
  const [term, setTerm] = useState("");
  const [q, setQ] = useState("");
  const [onlySuspicious, setOnlySuspicious] = useState(false);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [saving, setSaving] = useState(false);

  const query = useQuery({
    queryKey: ["security-devices", q, onlySuspicious],
    queryFn: () => listFn({ data: { q: q || undefined, onlySuspicious, limit: 60 } }),
    staleTime: 30_000,
  });
  const rows = ((query.data as any)?.rows ?? []) as any[];

  const exportCsv = () => {
    const head = [
      "fingerprint",
      "last_seen",
      "hits",
      "orders",
      "abuse_score",
      "bot_suspected",
      "ip",
      "country",
      "city",
      "browser",
      "os",
      "device",
      "screen",
      "gpu",
    ];
    const csv = [
      head.join(","),
      ...rows.map((r) =>
        [
          r.fingerprint,
          r.last_seen,
          r.hits,
          r.orders_count,
          r.abuse_score,
          r.bot_suspected,
          r.last_ip ?? "",
          r.last_country ?? "",
          r.last_city ?? "",
          r.browser ?? "",
          r.os ?? "",
          r.device_type ?? "",
          r.screen ?? "",
          r.gpu_renderer ?? "",
        ]
          .map(csvCell)
          .join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `device-signals-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const save = async (id: string) => {
    setSaving(true);
    try {
      await noteFn({ data: { id, notes: noteText } });
      toast.success("Note saved.");
      setNoteFor(null);
      setNoteText("");
      void query.refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the note.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminSection
      title="Devices"
      description="Browser fingerprints captured on the storefront, with automation and abuse signals."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btn}
            aria-pressed={onlySuspicious}
            onClick={() => setOnlySuspicious((v) => !v)}
          >
            <Bot className="size-3.5" />
            {onlySuspicious ? "Suspicious only" : "All devices"}
          </button>
          <button type="button" className={btn} onClick={exportCsv} disabled={!rows.length}>
            <Download className="size-3.5" /> CSV
          </button>
        </div>
      }
    >
      <form
        className="mb-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(term.trim());
        }}
      >
        <input
          className={input}
          placeholder="Search fingerprint, IP, city or GPU…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          aria-label="Search devices"
        />
        <button type="submit" className={btn}>
          <Search className="size-3.5" /> Search
        </button>
      </form>

      {query.isLoading ? (
        <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading devices…
        </div>
      ) : rows.length === 0 ? (
        <AdminEmptyState
          icon={<Fingerprint className="size-5" />}
          title="No devices captured yet"
          description="Signals appear as soon as customers reach checkout."
        />
      ) : (
        <div className="overflow-x-auto border border-border">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                <th className="p-2">Device</th>
                <th className="p-2">Network</th>
                <th className="p-2">Environment</th>
                <th className="p-2 text-right">Visits</th>
                <th className="p-2 text-right">Orders</th>
                <th className="p-2 text-right">Risk</th>
                <th className="p-2">Last seen</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="p-2">
                    <span className="font-mono text-xs">{shortFp(r.fingerprint)}</span>
                    {r.bot_suspected && (
                      <span className="ml-2 inline-flex items-center gap-1 border border-border px-1.5 py-0.5 text-[10px] uppercase tracking-[0.16em]">
                        <Bot className="size-3" /> Automated
                      </span>
                    )}
                    {r.notes && (
                      <p className="mt-1 max-w-[220px] text-xs text-muted-foreground">{r.notes}</p>
                    )}
                  </td>
                  <td className="p-2 text-xs text-muted-foreground">
                    {r.last_ip ?? "—"}
                    <br />
                    {[r.last_city, r.last_country].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="p-2 text-xs text-muted-foreground">
                    {[r.browser, r.os, r.device_type].filter(Boolean).join(" · ") || "—"}
                    <br />
                    {[r.screen, r.platform].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className="p-2 text-right tabular-nums">{r.hits}</td>
                  <td className="p-2 text-right tabular-nums">{r.orders_count}</td>
                  <td className="p-2 text-right">
                    <RiskBadge
                      level={
                        r.abuse_score >= 80
                          ? "critical"
                          : r.abuse_score >= 60
                            ? "high"
                            : r.abuse_score >= 30
                              ? "medium"
                              : "low"
                      }
                      score={r.abuse_score}
                    />
                  </td>
                  <td className="p-2 text-xs text-muted-foreground">{fmtDate(r.last_seen)}</td>
                  <td className="p-2 text-right">
                    {noteFor === r.id ? (
                      <div className="flex flex-col items-end gap-2">
                        <input
                          className={input}
                          value={noteText}
                          onChange={(e) => setNoteText(e.target.value)}
                          placeholder="Staff note"
                          aria-label="Staff note"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            className={btnPrimary}
                            disabled={saving}
                            onClick={() => void save(r.id)}
                          >
                            {saving ? <Loader2 className="size-3.5 animate-spin" /> : null} Save
                          </button>
                          <button type="button" className={btn} onClick={() => setNoteFor(null)}>
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className={btn}
                        onClick={() => {
                          setNoteFor(r.id);
                          setNoteText(r.notes ?? "");
                        }}
                      >
                        Note
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminSection>
  );
}

/* ------------------------------------------------------------------ */

function WatchlistSection({ onChanged }: { onChanged: () => void }) {
  const listFn = useServerFn(listIdentityFlags);
  const upsertFn = useServerFn(upsertIdentityFlag);
  const deleteFn = useServerFn(deleteIdentityFlag);
  const qc = useQueryClient();

  const [kind, setKind] = useState<Kind>("phone");
  const [value, setValue] = useState("");
  const [reason, setReason] = useState("");
  const [severity, setSeverity] = useState<"info" | "warn" | "high">("warn");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [busy, setBusy] = useState(false);

  const query = useQuery({
    queryKey: ["security-watchlist", includeInactive],
    queryFn: () => listFn({ data: { includeInactive } }),
    staleTime: 30_000,
  });
  const rows = ((query.data as any)?.rows ?? []) as any[];

  const add = async () => {
    if (!value.trim() || !reason.trim()) {
      toast.error("Enter both a value and a reason.");
      return;
    }
    setBusy(true);
    try {
      await upsertFn({
        data: { kind, value: value.trim(), reason: reason.trim(), severity, active: true },
      });
      toast.success("Watchlist entry saved.");
      setValue("");
      setReason("");
      void query.refetch();
      void qc.invalidateQueries({ queryKey: ["security-authenticity"] });
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the entry.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await deleteFn({ data: { id } });
      toast.success("Entry removed.");
      void query.refetch();
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not remove the entry.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminSection
      title="Repeat-offender watchlist"
      description="Phone numbers, emails, IPs and devices that raise the risk score of future orders. Advisory only — orders are never blocked."
      actions={
        <button
          type="button"
          className={btn}
          aria-pressed={includeInactive}
          onClick={() => setIncludeInactive((v) => !v)}
        >
          {includeInactive ? "Showing archived" : "Active only"}
        </button>
      }
    >
      <div className="mb-4 grid gap-2 border border-border p-3 md:grid-cols-[140px_1fr_1fr_120px_auto]">
        <select
          className={input}
          value={kind}
          onChange={(e) => setKind(e.target.value as Kind)}
          aria-label="Entry type"
        >
          {KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        <input
          className={input}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={
            kind === "phone"
              ? "01XXXXXXXXX"
              : kind === "email"
                ? "customer@example.com"
                : kind === "ip"
                  ? "203.0.113.5"
                  : "device fingerprint"
          }
          aria-label="Value"
        />
        <input
          className={input}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Reason (e.g. refused 3 COD deliveries)"
          aria-label="Reason"
        />
        <select
          className={input}
          value={severity}
          onChange={(e) => setSeverity(e.target.value as any)}
          aria-label="Severity"
        >
          <option value="info">Info</option>
          <option value="warn">Warn</option>
          <option value="high">High</option>
        </select>
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => void add()}>
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          Add
        </button>
      </div>

      {query.isLoading ? (
        <div className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading watchlist…
        </div>
      ) : rows.length === 0 ? (
        <AdminEmptyState
          icon={<ShieldAlert className="size-5" />}
          title="Watchlist is empty"
          description="Entries are added by staff, or automatically when repeated cancellations are detected."
        />
      ) : (
        <div className="overflow-x-auto border border-border">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-border text-left text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                <th className="p-2">Type</th>
                <th className="p-2">Value</th>
                <th className="p-2">Reason</th>
                <th className="p-2">Severity</th>
                <th className="p-2">Source</th>
                <th className="p-2 text-right">Hits</th>
                <th className="p-2">Last hit</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="p-2 text-xs uppercase tracking-[0.16em]">{r.kind}</td>
                  <td className="p-2 font-mono text-xs">
                    {r.kind === "fingerprint" ? shortFp(r.value) : r.value}
                  </td>
                  <td className="p-2 text-muted-foreground">{r.reason}</td>
                  <td className="p-2 text-xs uppercase tracking-[0.16em]">{r.severity}</td>
                  <td className="p-2 text-xs text-muted-foreground">
                    {r.auto ? "Auto-detected" : "Staff"}
                  </td>
                  <td className="p-2 text-right tabular-nums">{r.hits}</td>
                  <td className="p-2 text-xs text-muted-foreground">{fmtDate(r.last_hit_at)}</td>
                  <td className="p-2 text-right">
                    <button
                      type="button"
                      className={btn}
                      disabled={busy}
                      onClick={() => void remove(r.id)}
                      aria-label="Remove entry"
                    >
                      <Trash2 className="size-3.5" /> Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminSection>
  );
}

/* ------------------------------------------------------------------ */

function IdentityLookup() {
  const fn = useServerFn(customerIdentityStrength);
  const [email, setEmail] = useState("");
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!email.trim()) return;
    setBusy(true);
    try {
      const r = await fn({ data: { email: email.trim() } });
      setResult(r);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Lookup failed.");
    } finally {
      setBusy(false);
    }
  };

  const grade = result?.grade as string | undefined;

  return (
    <AdminSection
      title="Identity strength"
      description="How much verifiable identity sits behind a customer: verified email, account age, recognised devices and delivery history."
    >
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run();
        }}
      >
        <input
          className={`${input} max-w-md`}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="customer@example.com"
          aria-label="Customer email"
          type="email"
        />
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <UserCheck className="size-3.5" />
          )}
          Assess
        </button>
      </form>

      {result && (
        <div className="mt-4 border border-border p-3">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-medium tabular-nums">{result.score}</span>
            <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              /100 · {grade}
            </span>
            <Link
              to="/admin/customers"
              className="ml-auto inline-flex items-center gap-1 text-xs underline-offset-4 hover:underline"
            >
              Customers <ArrowRight className="size-3.5" />
            </Link>
          </div>
          <ul className="mt-3 grid gap-1 md:grid-cols-2">
            {(result.signals ?? []).map((s: any) => (
              <li key={s.code} className="flex items-center gap-2 text-sm">
                <span
                  className={`inline-block size-2 ${s.ok ? "bg-foreground" : "bg-neutral-300"}`}
                  aria-hidden
                />
                <span className={s.ok ? "" : "text-muted-foreground"}>{s.label}</span>
                <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                  +{s.weight}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </AdminSection>
  );
}
