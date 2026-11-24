/**
 * Enterprise CRM: customer list aggregated from order history with lifetime
 * value, loyalty tier, account link, saved account address, IP / device
 * history and a deep detail drawer.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute } from "@tanstack/react-router";
import { csvCell } from "@/lib/csv";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import {
  AdminPageHeader,
  AdminEmptyState,
  AdminTableSkeleton,
  AdminStatCard,
} from "@/components/patterns/admin";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminListCustomers,
  adminGetCustomerOrders,
  adminGetCustomerDetail,
  adminUpdateCustomerProfile,
  adminDeleteCustomer,
  type CustomerRow,
} from "@/lib/customers.functions";
import { upsertIdentityFlag } from "@/lib/security-authenticity.functions";
import { formatBDT } from "@/lib/format";
import {
  Download,
  X,
  Trash2,
  Users,
  Copy,
  ShieldAlert,
  MapPin,
  Globe,
  Smartphone,
  BadgeCheck,
  Mail,
  ShieldPlus,
  History,
  ExternalLink,
  PhoneCall,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/admin/customers")({
  head: () => ({
    meta: [{ title: "Customers — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: CustomersPage,
  errorComponent: adminErrorComponent("customers"),
  notFoundComponent: AdminNotFound,
});

const LOYALTY_TIERS = ["new", "returning", "frequent", "vip"] as const;

type Segment = "all" | "accounts" | "guests" | "repeat" | "risk" | "newsletter" | "lapsed";
type SortKey = "spent" | "orders" | "recent" | "aov" | "risk";

const SEGMENTS: { key: Segment; label: string }[] = [
  { key: "all", label: "All" },
  { key: "accounts", label: "With account" },
  { key: "guests", label: "Guests" },
  { key: "repeat", label: "Repeat" },
  { key: "risk", label: "Elevated risk" },
  { key: "newsletter", label: "Subscribed" },
  { key: "lapsed", label: "Lapsed 90d" },
];

function daysSince(iso: string) {
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
}

function CustomersPage() {
  const list = useServerFn(adminListCustomers);
  const orders = useServerFn(adminGetCustomerOrders);
  const detail = useServerFn(adminGetCustomerDetail);
  const update = useServerFn(adminUpdateCustomerProfile);
  const del = useServerFn(adminDeleteCustomer);
  const flagIp = useServerFn(upsertIdentityFlag);

  const [rows, setRows] = useState<CustomerRow[] | null>(null);
  const [query, setQuery] = useState("");
  // `loyalty_tiers` OFF hides tier filtering, the tier column, the CSV column
  // and the manual override — the underlying data is untouched.
  const loyaltyEnabled = useFeatureFlag("loyalty_tiers").enabled;
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [segment, setSegment] = useState<Segment>("all");
  const [sort, setSort] = useState<SortKey>("spent");
  const [active, setActive] = useState<CustomerRow | null>(null);
  const [activeOrders, setActiveOrders] = useState<any[]>([]);
  const [activeDetail, setActiveDetail] = useState<any | null>(null);
  const [detailTab, setDetailTab] = useState<
    "overview" | "address" | "security" | "orders" | "audit"
  >("overview");
  const [editNotes, setEditNotes] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editTier, setEditTier] = useState<string>("");

  function refresh() {
    list()
      .then(setRows)
      .catch((e) => toast.error(e.message));
  }
  useEffect(refresh, []);

  async function openCustomer(c: CustomerRow) {
    setActive(c);
    setEditNotes(c.notes ?? "");
    setEditTags((c.tags ?? []).join(", "));
    setEditTier("");
    setActiveOrders([]);
    setActiveDetail(null);
    setDetailTab("overview");
    const args = { email: c.email || undefined, phone: !c.email ? c.phone : undefined };
    try {
      const [o, d] = await Promise.all([orders({ data: args }), detail({ data: args })]);
      setActiveOrders(o);
      setActiveDetail(d);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to load customer");
    }
  }

  async function saveProfile() {
    if (!active?.email) {
      toast.error("Customer has no email on file; profile cannot be saved.");
      return;
    }
    try {
      await update({
        data: {
          email: active.email,
          notes: editNotes,
          manual_tags: editTags
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          loyalty_override: (editTier || null) as any,
        },
      });
      toast.success("Profile saved");
      setActive(null);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Save failed");
    }
  }

  async function deleteCustomer(c: CustomerRow) {
    const msg =
      `This will permanently delete ${c.orderCount} order${c.orderCount === 1 ? "" : "s"} ` +
      `totaling ${formatBDT(c.totalSpent)} for ${c.name || c.email || c.phone}, ` +
      `plus their CRM profile. This cannot be undone.\n\nContinue?`;
    if (!confirm(msg)) return;
    try {
      const res = await del({
        data: {
          email: c.email || undefined,
          phone: !c.email ? c.phone : undefined,
        },
      });
      toast.success(`Deleted ${res.ordersDeleted} order${res.ordersDeleted === 1 ? "" : "s"}`);
      setActive(null);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  async function watchlistIp(ip: string) {
    try {
      await flagIp({
        data: {
          kind: "ip",
          value: ip,
          reason: `Added from customer ${active?.email || active?.phone || "record"}`,
          severity: "warn",
          active: true,
        },
      });
      toast.success("IP added to watchlist");
      if (active) openCustomer(active);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add to watchlist");
    }
  }

  function exportCsv() {
    const data = filtered;
    const head = [
      "name",
      "username",
      "email",
      "phone",
      "address",
      "saved_account_address",
      "has_account",
      "orders",
      "delivered",
      "cancelled",
      "total_spent",
      "items",
      "first_order",
      "last_order",
      "avg_order_value",
      "last_ip",
      "distinct_ips",
      "devices",
      "shared_ip_users",
      "risk_score",
      "newsletter",
      ...(loyaltyEnabled ? ["loyalty"] : []),
    ];
    const lines = [head.join(",")].concat(
      data.map((r) =>
        [
          r.name,
          r.username ?? "",
          r.email,
          r.phone,
          r.address?.replace(/\n/g, " "),
          savedAddressLine(r) ?? "",
          r.hasAccount ? "yes" : "no",
          r.orderCount,
          r.deliveredCount,
          r.cancelledCount,
          r.totalSpent,
          r.itemsBought,
          r.firstOrderAt,
          r.lastOrderAt,
          r.avgOrderValue,
          r.lastIp ?? "",
          r.ipCount,
          r.deviceCount,
          r.sharedIpUsers,
          r.riskScore,
          r.newsletter ? "yes" : "no",
          ...(loyaltyEnabled ? [r.loyalty] : []),
        ]
          .map(csvCell)
          .join(","),
      ),
    );
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `elenorm-customers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filtered = useMemo(() => {
    const q = query.toLowerCase().replace(/^@/, "").trim();
    const out = (rows ?? []).filter((r) => {
      if (loyaltyEnabled && tierFilter !== "all" && r.loyalty !== tierFilter) return false;
      if (segment === "accounts" && !r.hasAccount) return false;
      if (segment === "guests" && r.hasAccount) return false;
      if (segment === "repeat" && r.orderCount < 2) return false;
      if (segment === "risk" && r.riskScore < 60) return false;
      if (segment === "newsletter" && !r.newsletter) return false;
      if (segment === "lapsed" && daysSince(r.lastOrderAt) < 90) return false;
      if (!q) return true;
      return (
        r.name?.toLowerCase().includes(q) ||
        r.email?.toLowerCase().includes(q) ||
        r.phone?.toLowerCase().includes(q) ||
        r.address?.toLowerCase().includes(q) ||
        (r.lastIp?.toLowerCase().includes(q) ?? false) ||
        (r.username?.toLowerCase().includes(q) ?? false)
      );
    });
    const cmp: Record<SortKey, (a: CustomerRow, b: CustomerRow) => number> = {
      spent: (a, b) => b.totalSpent - a.totalSpent,
      orders: (a, b) => b.orderCount - a.orderCount,
      aov: (a, b) => b.avgOrderValue - a.avgOrderValue,
      risk: (a, b) => b.riskScore - a.riskScore,
      recent: (a, b) => (a.lastOrderAt < b.lastOrderAt ? 1 : -1),
    };
    return [...out].sort(cmp[sort]);
  }, [rows, query, tierFilter, segment, sort, loyaltyEnabled]);

  const kpis = useMemo(() => {
    const all = rows ?? [];
    const revenue = all.reduce((s, r) => s + r.totalSpent, 0);
    const withAccount = all.filter((r) => r.hasAccount).length;
    const repeat = all.filter((r) => r.orderCount >= 2).length;
    const risky = all.filter((r) => r.riskScore >= 60).length;
    return {
      total: all.length,
      revenue,
      ltv: all.length ? Math.round(revenue / all.length) : 0,
      withAccount,
      repeatRate: all.length ? Math.round((repeat / all.length) * 100) : 0,
      risky,
    };
  }, [rows]);

  return (
    <AdminShell>
      <AdminPageHeader
        eyebrow="CRM"
        title="Customers"
        description={`${rows?.length ?? 0} customers · aggregated from order history, accounts, IP & device signals`}
      />

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <AdminStatCard
          label="Customers"
          value={kpis.total}
          hint={`${kpis.withAccount} with account`}
        />
        <AdminStatCard label="Lifetime revenue" value={formatBDT(kpis.revenue)} />
        <AdminStatCard label="Avg lifetime value" value={formatBDT(kpis.ltv)} />
        <AdminStatCard label="Repeat rate" value={`${kpis.repeatRate}%`} hint="2+ orders" />
        <AdminStatCard
          label="Elevated risk"
          value={kpis.risky}
          hint="risk score ≥ 60"
          icon={<ShieldAlert size={16} />}
        />
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, @username, email, phone, address or IP…"
          className="flex-1 min-w-60 border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
        />
        {loyaltyEnabled && (
          <select
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            className="border border-border bg-white px-3 py-2 text-sm uppercase tracking-[0.1em]"
          >
            <option value="all">All tiers</option>
            {LOYALTY_TIERS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        )}
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          className="border border-border bg-white px-3 py-2 text-sm uppercase tracking-[0.1em]"
          aria-label="Sort customers"
        >
          <option value="spent">Sort: spend</option>
          <option value="orders">Sort: orders</option>
          <option value="aov">Sort: AOV</option>
          <option value="recent">Sort: most recent</option>
          <option value="risk">Sort: risk</option>
        </select>
        <button
          onClick={exportCsv}
          className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100"
        >
          <Download size={12} /> Export CSV
        </button>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {SEGMENTS.map((s) => (
          <button
            key={s.key}
            onClick={() => setSegment(s.key)}
            className={`border px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] transition-colors ${
              segment === s.key
                ? "border-foreground bg-foreground text-background"
                : "border-border text-muted-foreground hover:text-foreground"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {rows === null ? (
          <AdminTableSkeleton rows={8} columns={7} />
        ) : filtered.length === 0 ? (
          <AdminEmptyState
            icon={<Users size={28} strokeWidth={1.25} />}
            title="No customers found"
            description={
              rows.length === 0
                ? "Customers will appear here after their first order."
                : "Try adjusting your search, segment or tier filter."
            }
          />
        ) : (
          <div className="border border-border">
            {/* Mobile Customer Cards (< md) */}
            <div className="divide-y divide-border block md:hidden">
              {filtered.map((r) => (
                <div
                  key={`m-${(r.email || r.phone) + r.name}`}
                  className="p-4 bg-white space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-sm truncate">{r.name}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        {r.username && <span>@{r.username}</span>}
                        <span className="border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-wider">
                          {r.hasAccount ? "Account" : "Guest"}
                        </span>
                        {r.newsletter && (
                          <span title="Subscribed to newsletter">
                            <Mail size={10} />
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-medium text-sm tabular-nums">{formatBDT(r.totalSpent)}</p>
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        {r.orderCount} {r.orderCount === 1 ? "order" : "orders"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-100 text-xs">
                    <div className="flex items-center gap-2">
                      {r.phone && (
                        <a
                          href={`tel:${r.phone}`}
                          className="inline-flex items-center gap-1.5 border border-border px-2.5 py-1 text-xs font-mono text-foreground hover:bg-neutral-50"
                        >
                          <PhoneCall size={12} className="text-muted-foreground" />
                          {r.phone}
                        </a>
                      )}
                      {r.email && (
                        <a
                          href={`mailto:${r.email}`}
                          className="inline-flex items-center gap-1 border border-border px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
                          title={r.email}
                        >
                          <Mail size={12} />
                        </a>
                      )}
                    </div>

                    <button
                      onClick={() => openCustomer(r)}
                      className="border border-foreground bg-foreground text-background px-3 py-1 text-xs uppercase tracking-[0.14em] hover:opacity-90"
                    >
                      Profile
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-max text-sm">
                <thead className="border-b border-border bg-neutral-50 text-left text-xs uppercase tracking-[0.1em] text-muted-foreground">
                  <tr>
                    <th className="p-3">Customer</th>
                    <th className="p-3">Contact</th>
                    <th className="p-3">Saved address</th>
                    <th className="p-3">Network</th>
                    <th className="p-3">Orders</th>
                    <th className="p-3">Spent</th>
                    <th className="p-3">AOV</th>
                    <th className="p-3">Last order</th>
                    {loyaltyEnabled && <th className="p-3">Loyalty</th>}
                    <th className="p-3">Risk</th>
                    <th className="p-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((r) => (
                    <tr
                      key={(r.email || r.phone) + r.name}
                      className="border-b border-border last:border-0 align-top"
                    >
                      <td className="p-3">
                        <p className="font-medium">{r.name}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {r.username && (
                            <span className="text-xs text-muted-foreground">@{r.username}</span>
                          )}
                          {r.hasAccount ? (
                            <span className="inline-flex items-center gap-1 border border-border px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em]">
                              <BadgeCheck size={10} /> Account
                            </span>
                          ) : (
                            <span className="border border-border px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                              Guest
                            </span>
                          )}
                          {r.newsletter && (
                            <span
                              className="text-muted-foreground"
                              title="Subscribed to newsletter"
                            >
                              <Mail size={11} />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3 text-xs text-muted-foreground">
                        {r.email ? (
                          <a
                            href={`mailto:${r.email}`}
                            className="hover:text-foreground hover:underline block truncate max-w-[180px]"
                            title={`Email ${r.email}`}
                          >
                            {r.email}
                          </a>
                        ) : (
                          <p>—</p>
                        )}
                        {r.phone ? (
                          <a
                            href={`tel:${r.phone}`}
                            className="inline-flex items-center gap-1 font-mono text-foreground hover:underline mt-0.5"
                            title={`Call ${r.phone}`}
                          >
                            <PhoneCall size={10} className="text-muted-foreground" />
                            {r.phone}
                          </a>
                        ) : (
                          <p className="text-muted-foreground/60">—</p>
                        )}
                      </td>
                      <td className="p-3 text-xs text-muted-foreground max-w-56">
                        {savedAddressLine(r) ? (
                          <span className="line-clamp-2">{savedAddressLine(r)}</span>
                        ) : (
                          <span className="text-muted-foreground/70">
                            {r.hasAccount ? "Not saved" : "—"}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-xs text-muted-foreground">
                        <p className="font-mono">{r.lastIp || "—"}</p>
                        <p>
                          {r.ipCount} IP{r.ipCount === 1 ? "" : "s"} · {r.deviceCount} device
                          {r.deviceCount === 1 ? "" : "s"}
                        </p>
                        {r.sharedIpUsers > 0 && (
                          <span className="mt-1 inline-flex items-center gap-1 border border-foreground px-1.5 py-0.5 text-[10px] uppercase tracking-[0.12em] text-foreground">
                            <ShieldAlert size={10} /> Shared IP ({r.sharedIpUsers + 1})
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <p>{r.orderCount}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {r.deliveredCount}✓ {r.cancelledCount}✕
                          {r.archivedOrders > 0 ? ` · ${r.archivedOrders} deleted` : ""}
                        </p>
                      </td>
                      <td className="p-3">{formatBDT(r.totalSpent)}</td>
                      <td className="p-3">{formatBDT(r.avgOrderValue)}</td>
                      <td className="p-3 text-xs text-muted-foreground">
                        {new Date(r.lastOrderAt).toLocaleDateString("en-BD")}
                        <span className="block">{daysSince(r.lastOrderAt)}d ago</span>
                      </td>
                      {loyaltyEnabled && (
                        <td className="p-3">
                          <span className="border border-border px-2 py-1 text-[10px] font-medium uppercase tracking-[0.15em]">
                            {r.loyalty}
                          </span>
                        </td>
                      )}
                      <td className="p-3">
                        <RiskBadge score={r.riskScore} level={r.riskLevel} />
                      </td>
                      <td className="p-3">
                        <button
                          onClick={() => openCustomer(r)}
                          className="text-xs uppercase tracking-[0.15em] underline"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {active && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setActive(null)}
        >
          <div
            className="max-h-[92vh] w-full max-w-3xl overflow-y-auto bg-white p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
                  Customer
                </p>
                <h2 className="mt-1 text-xl font-medium">{active.name}</h2>
                <p className="text-sm text-muted-foreground">{active.email || active.phone}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                  <span className="border border-border px-2 py-0.5">
                    {active.hasAccount ? "Registered account" : "Guest checkout"}
                  </span>
                  {active.username && (
                    <span className="border border-border px-2 py-0.5">@{active.username}</span>
                  )}
                  {active.newsletter && (
                    <span className="border border-border px-2 py-0.5">Newsletter</span>
                  )}
                  <RiskBadge score={active.riskScore} level={active.riskLevel} />
                </div>
              </div>
              <button
                onClick={() => setActive(null)}
                className="flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center -mr-2 -mt-2 text-muted-foreground hover:text-foreground touch-manipulation"
                aria-label="Close customer details"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-4 text-sm">
              <Stat label="Orders" value={String(active.orderCount)} />
              <Stat label="Spent" value={formatBDT(active.totalSpent)} />
              <Stat label="Items" value={String(active.itemsBought)} />
              <Stat label="AOV" value={formatBDT(active.avgOrderValue)} />
            </div>

            <div className="mt-5 flex flex-wrap gap-2 border-b border-border pb-2">
              {(["overview", "address", "security", "orders", "audit"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setDetailTab(t)}
                  className={`px-3 py-1.5 text-[11px] uppercase tracking-[0.15em] ${
                    detailTab === t
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {detailTab === "overview" && (
              <div className="mt-5">
                <p className="text-xs uppercase tracking-[0.15em]">Internal notes</p>
                <textarea
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  rows={3}
                  className="mt-2 w-full border border-border bg-white p-3 text-sm focus:border-foreground focus:outline-none"
                />
                <p className="mt-4 text-xs uppercase tracking-[0.15em]">Tags (comma-separated)</p>
                <input
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                  className="mt-2 w-full border border-border bg-white p-2.5 text-sm focus:border-foreground focus:outline-none"
                />
                {loyaltyEnabled && (
                  <>
                    <p className="mt-4 text-xs uppercase tracking-[0.15em]">Loyalty override</p>
                    <select
                      value={editTier}
                      onChange={(e) => setEditTier(e.target.value)}
                      className="mt-2 w-full border border-border bg-white p-2.5 text-sm"
                    >
                      <option value="">— Auto —</option>
                      {LOYALTY_TIERS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <Stat label="Delivered" value={String(active.deliveredCount)} />
                  <Stat label="Cancelled" value={String(active.cancelledCount)} />
                  <Stat label="Open" value={String(active.pendingCount)} />
                </div>
                {activeDetail?.paymentMix?.length ? (
                  <div className="mt-4">
                    <p className="text-xs uppercase tracking-[0.15em]">Payment methods used</p>
                    <ul className="mt-2 flex flex-wrap gap-2 text-xs">
                      {activeDetail.paymentMix.map((p: any) => (
                        <li key={p.method} className="border border-border px-2 py-1">
                          {p.method} · {p.count}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <button onClick={saveProfile} className="btn-elenorm">
                    Save profile
                  </button>
                  <button
                    onClick={() => deleteCustomer(active)}
                    className="inline-flex items-center gap-2 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
                  >
                    <Trash2 size={12} /> Delete customer
                  </button>
                </div>
              </div>
            )}

            {detailTab === "address" && (
              <div className="mt-5 space-y-5">
                <div className="border border-border p-4">
                  <p className="flex items-center gap-2 text-xs uppercase tracking-[0.15em]">
                    <MapPin size={12} /> Saved account address
                  </p>
                  {activeDetail?.account ? (
                    <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                      <Field label="Name" value={activeDetail.account.display_name} />
                      <Field label="Phone" value={activeDetail.account.phone} />
                      <Field label="Address" value={activeDetail.account.address} />
                      <Field label="District" value={activeDetail.account.district} />
                      <Field label="Area" value={activeDetail.account.area} />
                      <Field label="Postal code" value={activeDetail.account.postal_code} />
                      <Field label="Pathao city" value={activeDetail.account.pathao_city_name} />
                      <Field label="Pathao zone" value={activeDetail.account.pathao_zone_name} />
                      <Field label="Pathao area" value={activeDetail.account.pathao_area_name} />
                      <Field
                        label="Updated"
                        value={
                          activeDetail.account.updated_at
                            ? new Date(activeDetail.account.updated_at).toLocaleString("en-BD")
                            : null
                        }
                      />
                    </dl>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">
                      {active.hasAccount
                        ? "This account has not saved an address yet."
                        : "Guest customer — no account address on file."}
                    </p>
                  )}
                </div>

                <div className="border border-border p-4">
                  <p className="text-xs uppercase tracking-[0.15em]">Shipping addresses used</p>
                  <ul className="mt-3 divide-y divide-border text-sm">
                    {(activeDetail?.addresses ?? []).length === 0 ? (
                      <li className="py-2 text-muted-foreground">No orders</li>
                    ) : (
                      activeDetail.addresses.map((a: any, i: number) => (
                        <li key={i} className="flex items-start justify-between gap-3 py-2">
                          <span>
                            {a.address}
                            {a.district ? `, ${a.district}` : ""}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {a.uses} order{a.uses === 1 ? "" : "s"}
                          </span>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              </div>
            )}

            {detailTab === "security" && (
              <div className="mt-5 space-y-5">
                <div className="border border-border p-4">
                  <p className="flex items-center gap-2 text-xs uppercase tracking-[0.15em]">
                    <Globe size={12} /> IP addresses
                  </p>
                  <ul className="mt-3 divide-y divide-border text-sm">
                    {(activeDetail?.ips ?? []).length === 0 ? (
                      <li className="py-2 text-muted-foreground">No IP data recorded</li>
                    ) : (
                      activeDetail.ips.map((ip: any) => (
                        <li key={ip.ip} className="py-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-xs">{ip.ip}</span>
                            <div className="flex items-center gap-3 text-xs text-muted-foreground">
                              <span>
                                {[ip.city, ip.country].filter(Boolean).join(", ") || "Unknown"}
                              </span>
                              <span>
                                {ip.orders} order{ip.orders === 1 ? "" : "s"}
                              </span>
                              <span>{new Date(ip.lastSeen).toLocaleDateString("en-BD")}</span>
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(ip.ip);
                                  toast.success("IP copied");
                                }}
                                className="hover:text-foreground"
                                aria-label={`Copy ${ip.ip}`}
                              >
                                <Copy size={12} />
                              </button>
                              <a
                                href={`https://ipinfo.io/${ip.ip}`}
                                target="_blank"
                                rel="noreferrer"
                                className="hover:text-foreground"
                                aria-label={`Lookup ${ip.ip}`}
                                title="Lookup geo-location"
                              >
                                <ExternalLink size={12} />
                              </a>
                              <button
                                onClick={() => watchlistIp(ip.ip)}
                                className="hover:text-foreground"
                                aria-label={`Watchlist ${ip.ip}`}
                                title="Add IP to watchlist"
                              >
                                <ShieldPlus size={12} />
                              </button>
                            </div>
                          </div>
                          {ip.sharedWith.length > 0 && (
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              Shared with {ip.sharedWith.length} other customer
                              {ip.sharedWith.length === 1 ? "" : "s"}: {ip.sharedWith.join(", ")}
                            </p>
                          )}
                        </li>
                      ))
                    )}
                  </ul>
                </div>

                <div className="border border-border p-4">
                  <p className="flex items-center gap-2 text-xs uppercase tracking-[0.15em]">
                    <Smartphone size={12} /> Devices
                  </p>
                  <ul className="mt-3 divide-y divide-border text-sm">
                    {(activeDetail?.devices ?? []).length === 0 ? (
                      <li className="py-2 text-muted-foreground">No device fingerprints</li>
                    ) : (
                      activeDetail.devices.map((d: any) => (
                        <li key={d.fingerprint} className="flex items-center justify-between py-2">
                          <span>
                            {d.label}
                            <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                              {d.fingerprint.slice(0, 12)}…
                            </span>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {d.orders} order{d.orders === 1 ? "" : "s"} ·{" "}
                            {new Date(d.lastSeen).toLocaleDateString("en-BD")}
                          </span>
                        </li>
                      ))
                    )}
                  </ul>
                </div>

                <div className="border border-border p-4">
                  <p className="flex items-center gap-2 text-xs uppercase tracking-[0.15em]">
                    <Smartphone size={12} /> Captured device signals
                  </p>
                  {(activeDetail?.deviceSignals ?? []).length === 0 ? (
                    <p className="mt-2 text-sm text-muted-foreground">
                      No browser signals captured for this customer yet.
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-border">
                      {activeDetail.deviceSignals.map((d: any) => (
                        <li key={d.fingerprint} className="py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[11px] text-muted-foreground">
                              {d.fingerprint.slice(0, 16)}…
                            </span>
                            <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                              {d.bot_suspected && (
                                <span className="border border-foreground px-1.5 py-0.5 text-foreground">
                                  Automation suspected
                                </span>
                              )}
                              <span className="border border-border px-1.5 py-0.5">
                                Abuse {d.abuse_score ?? 0}
                              </span>
                            </div>
                          </div>
                          <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
                            <Field
                              label="Browser"
                              value={[d.browser, d.os].filter(Boolean).join(" · ")}
                            />
                            <Field label="Device" value={d.device_type} />
                            <Field label="Screen" value={d.screen} />
                            <Field label="Platform" value={d.platform} />
                            <Field label="Languages" value={d.languages} />
                            <Field label="GPU" value={d.gpu_renderer} />
                            <Field label="Last IP" value={d.last_ip} />
                            <Field
                              label="Last geo"
                              value={[d.last_city, d.last_country].filter(Boolean).join(", ")}
                            />
                            <Field
                              label="Seen"
                              value={`${d.hits ?? 0} hits · ${new Date(d.last_seen).toLocaleDateString("en-BD")}`}
                            />
                          </dl>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="border border-border p-4">
                  <p className="flex items-center gap-2 text-xs uppercase tracking-[0.15em]">
                    <ShieldAlert size={12} /> Watchlist matches
                  </p>
                  {(activeDetail?.flags ?? []).length === 0 ? (
                    <p className="mt-2 text-sm text-muted-foreground">
                      No watchlist entries match this customer.
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-border text-sm">
                      {activeDetail.flags.map((f: any) => (
                        <li
                          key={f.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2"
                        >
                          <span>
                            <span className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                              {f.kind}
                            </span>{" "}
                            <span className="font-mono text-xs">{f.value}</span>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {f.severity} · {f.active ? "active" : "inactive"} · {f.hits ?? 0} hits
                          </span>
                          <span className="w-full text-xs text-muted-foreground">{f.reason}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {detailTab === "audit" && (
              <div className="mt-5 space-y-5">
                <div className="border border-border p-4">
                  <p className="text-xs uppercase tracking-[0.15em]">Internal notes</p>
                  <textarea
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    rows={4}
                    className="mt-2 w-full border border-border bg-white p-3 text-sm focus:border-foreground focus:outline-none"
                  />
                  <button
                    onClick={saveProfile}
                    className="mt-3 border border-foreground bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background"
                  >
                    Save notes
                  </button>
                </div>

                <div className="border border-border p-4">
                  <p className="flex items-center gap-2 text-xs uppercase tracking-[0.15em]">
                    <History size={12} /> Audit trail
                  </p>
                  {(activeDetail?.audit ?? []).length === 0 ? (
                    <p className="mt-2 text-sm text-muted-foreground">
                      No staff activity recorded against this customer.
                    </p>
                  ) : (
                    <ul className="mt-3 divide-y divide-border text-sm">
                      {activeDetail.audit.map((a: any) => (
                        <li key={a.id} className="py-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium">{a.action}</span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(a.created_at).toLocaleString("en-BD")}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {a.entity}
                            {a.entity_id ? ` · ${a.entity_id}` : ""}
                            {a.ip_address ? ` · ${a.ip_address}` : ""}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {detailTab === "orders" && (
              <div className="mt-5">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Stat label="Delivered" value={String(active.deliveredCount)} />
                  <Stat label="Cancelled" value={String(active.cancelledCount)} />
                  <Stat label="Returned" value={String(activeDetail?.returnedCount ?? 0)} />
                </div>
                <ul className="mt-4 divide-y divide-border text-sm">
                  {activeOrders.length === 0 ? (
                    <li className="py-2 text-muted-foreground">No orders</li>
                  ) : (
                    activeOrders.map((o) => (
                      <li key={o.id} className="flex items-center justify-between gap-3 py-2">
                        <a
                          href={`/admin/orders/${o.id}`}
                          className="font-medium underline decoration-border"
                        >
                          {o.order_number}
                        </a>
                        <span className="text-xs text-muted-foreground">
                          {new Date(o.created_at).toLocaleDateString("en-BD")}
                        </span>
                        <span className="text-xs uppercase tracking-[0.1em]">{o.status}</span>
                        <span>{formatBDT(o.total_bdt)}</span>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </AdminShell>
  );
}

function savedAddressLine(r: CustomerRow): string | null {
  const a = r.savedAddress;
  if (!a) return null;
  return (
    [a.address, a.pathao_area_name || a.area, a.pathao_city_name || a.district, a.postal_code]
      .filter(Boolean)
      .join(", ") || null
  );
}

function RiskBadge({ score, level }: { score: number; level?: string | null }) {
  const tone =
    score >= 80
      ? "border-foreground bg-foreground text-background"
      : score >= 60
        ? "border-foreground text-foreground"
        : "border-border text-muted-foreground";
  return (
    <span
      className={`inline-block border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] ${tone}`}
      title={level ? `Risk level: ${level}` : undefined}
    >
      {score || 0}
    </span>
  );
}

function Field({ label, value }: { label: string; value?: string | null }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{value || "—"}</dd>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-border p-3">
      <p className="text-[10px] uppercase tracking-[0.15em] text-muted-foreground">{label}</p>
      <p className="mt-1 text-base font-medium">{value}</p>
    </div>
  );
}
