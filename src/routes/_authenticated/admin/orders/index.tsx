/**
 * All orders list with filters (status, date, courier). Click into one to manage.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { supabase } from "@/integrations/supabase/client";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader } from "@/components/patterns/admin";
import { MobileAdminSwitch } from "@/components/admin/mobile/mobile-admin-switch";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { adminListOrders, adminUpdateOrderStatus, adminDeleteOrder } from "@/lib/admin.functions";
import { pathaoBulkDispatch } from "@/lib/pathao.functions";
import { formatBDT } from "@/lib/format";
import { useMobileAdminActive } from "@/hooks/use-mobile-admin";
import { MobileOrders } from "@/components/admin/mobile/mobile-orders";

const STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled"] as const;

type StatusMeta = { dot: string; pill: string; label: string };

function statusMeta(s: string): StatusMeta {
  switch (s) {
    case "delivered":
      return { dot: "bg-background", pill: "bg-foreground text-background border-foreground", label: "Delivered" };
    case "shipped":
      return { dot: "bg-foreground", pill: "bg-white text-foreground border-foreground", label: "Shipped" };
    case "confirmed":
      return { dot: "bg-foreground", pill: "bg-white text-foreground border-foreground", label: "Confirmed" };
    case "cancelled":
      return { dot: "bg-muted-foreground", pill: "bg-white text-muted-foreground border-border line-through", label: "Cancelled" };
    default:
      return { dot: "bg-muted-foreground", pill: "bg-white text-foreground border-border", label: "Pending" };
  }
}

type PayMeta = { dot: string; pill: string; label: string };

function paymentMeta(s: string | null | undefined): PayMeta {
  switch (s) {
    case "paid":
      return { dot: "bg-background", pill: "bg-foreground text-background border-foreground", label: "Paid" };
    case "verified":
      return { dot: "bg-background", pill: "bg-foreground text-background border-foreground", label: "Verified" };
    case "failed":
      return { dot: "bg-muted-foreground", pill: "bg-white text-muted-foreground border-border line-through", label: "Failed" };
    case "refunded":
      return { dot: "bg-muted-foreground", pill: "bg-white text-muted-foreground border-border line-through", label: "Refunded" };
    default:
      return { dot: "bg-muted-foreground", pill: "bg-white text-foreground border-border", label: "Pending" };
  }
}


export const Route = createFileRoute("/_authenticated/admin/orders/")({
  head: () => ({
    meta: [{ title: "Orders — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: OrdersRoute,
  errorComponent: adminErrorComponent("orders"),
  notFoundComponent: AdminNotFound,
});

/**
 * Layout switch: the Mobile Admin Experience v2 (feature-flagged, off by
 * default) replaces the desktop table on phones. Desktop behaviour is
 * untouched when the flag is off.
 */
function OrdersRoute() {
  const { active, resolving, config } = useMobileAdminActive();
  if (resolving) return null;
  return active ? <MobileOrders config={config} /> : <OrdersPage />;
}

function OrdersPage() {
  // `admin_bulk_actions` hides every multi-select control; the server
  // rejects bulk dispatch too, so the flag is authoritative.
  const bulkEnabled = useFeatureFlag("admin_bulk_actions").enabled;
  // `admin_realtime_orders` opens a Postgres changes subscription so new or
  // updated orders appear without a manual refresh. OFF = plain manual list.
  const realtimeEnabled = useFeatureFlag("admin_realtime_orders").enabled;
  const list = useServerFn(adminListOrders);
  const update = useServerFn(adminUpdateOrderStatus);
  const del = useServerFn(adminDeleteOrder);
  const bulk = useServerFn(pathaoBulkDispatch);
  const [orders, setOrders] = useState<any[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [dispatching, setDispatching] = useState(false);
  const [live, setLive] = useState(false);

  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  function refresh() {
    list()
      .then(setOrders)
      .catch((e) => toast.error(e.message));
  }
  useEffect(refresh, []);

  // Live order feed. Coalesces bursts (a checkout writes the order plus its
  // items) into one refetch so the list never thrashes during a sale.
  useEffect(() => {
    if (!realtimeEnabled) {
      setLive(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel("admin-orders-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          list()
            .then(setOrders)
            .catch(() => {
              /* transient: the next event or a manual refresh recovers */
            });
        }, 800);
      })
      .subscribe((status: string) => setLive(status === "SUBSCRIBED"));
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [realtimeEnabled, list]);


  function toggle(id: string) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function handleBulkDispatch(idsToDispatch?: string[]) {
    const targetIds = idsToDispatch ?? Array.from(selected);
    if (!targetIds.length) return;
    if (!confirm(`Dispatch ${targetIds.length} order(s) to Pathao?`)) return;
    setDispatching(true);
    try {
      const r: any = await bulk({ data: { order_ids: targetIds } });
      toast.success(`Dispatched ${r.dispatched ?? 0}, skipped ${r.skipped ?? 0}`);
      if (r.error) toast.warning(r.error);
      setSelected(new Set());
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Bulk dispatch failed");
    } finally {
      setDispatching(false);
    }
  }

  async function setStatus(id: string, status: (typeof STATUSES)[number]) {
    try {
      await update({ data: { id, status } });
      toast.success("Order updated");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    }
  }

  async function handleDelete(o: any) {
    if (
      !confirm(
        `Permanently delete order ${o.order_number} for ${o.customer_name}? This will remove the order and all its items. This cannot be undone.`,
      )
    )
      return;
    try {
      await del({ data: { id: o.id } });
      toast.success("Order deleted");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  }

  const filtered = (orders ?? []).filter((o) => {
    if (statusFilter !== "all" && o.status !== statusFilter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      o.order_number?.toLowerCase().includes(q) ||
      o.customer_name?.toLowerCase().includes(q) ||
      o.phone?.toLowerCase().includes(q) ||
      o.email?.toLowerCase().includes(q)
    );
  });

  // Group by local day (Asia/Dhaka). Sections: Today, Yesterday, then YYYY-MM-DD older.
  const grouped = useMemo(() => groupByDay(filtered), [filtered]);

  function selectDay(ids: string[]) {
    setSelected((prev) => {
      const n = new Set(prev);
      ids.forEach((i) => n.add(i));
      return n;
    });
  }

  async function dispatchDay(ids: string[]) {
    await handleBulkDispatch(ids);
  }

  return (
    <AdminShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AdminPageHeader
          eyebrow="Sales"
          title="Orders"
          actions={
            <div className="flex items-center gap-2">
              <MobileAdminSwitch />
              <Link to="/admin/orders/new" className="btn-elenorm">
                <Plus size={14} className="mr-2" /> Manual Order
              </Link>
            </div>
          }
        />
        {realtimeEnabled && (
          <span
            className="inline-flex items-center gap-2 border border-border bg-white px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] text-muted-foreground"
            title={live ? "Streaming order changes in real time" : "Reconnecting to the live feed"}
          >
            <span
              className={`h-1.5 w-1.5 ${live ? "bg-emerald-500" : "bg-neutral-400"}`}
              aria-hidden
            />
            {live ? "Live" : "Connecting"}
          </span>
        )}
      </div>

      <div className="sticky top-0 z-20 -mx-4 mt-6 flex flex-wrap gap-3 bg-background/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by order #, name, phone, email…"
          className="flex-1 min-w-60 border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="border border-border bg-white px-3 py-2 text-sm"
        >
          <option value="all">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {orders && (
          <span className="ml-auto self-center text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
            {filtered.length} of {orders.length}
          </span>
        )}
      </div>


      {bulkEnabled && selected.size > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3 border border-foreground bg-white p-3">
          <span className="text-xs uppercase tracking-[0.15em]">{selected.size} selected</span>
          <button
            onClick={() => handleBulkDispatch()}
            disabled={dispatching}
            className="ml-auto bg-foreground px-4 py-2 text-xs uppercase tracking-[0.15em] text-background disabled:opacity-50"
          >
            {dispatching ? "Dispatching…" : "Dispatch to Pathao"}
          </button>
          <button
            onClick={() => setSelected(new Set())}
            className="text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
          >
            Clear
          </button>
        </div>
      )}

      <div className="mt-6 space-y-6">
        {orders === null ? (
          <p className="border border-border p-6 text-sm text-muted-foreground">Loading…</p>
        ) : filtered.length === 0 ? (
          <p className="border border-border p-6 text-sm text-muted-foreground">No orders found.</p>
        ) : (
          grouped.map((section: any) => {
            const sectionIds = section.rows.map((r: any) => r.id);
            const allSelected =
              sectionIds.length > 0 && sectionIds.every((id: string) => selected.has(id));
            const sectionTotal = section.rows.reduce(
              (s: number, o: any) => s + (o.total_bdt || 0),
              0,
            );
            const readyIds = section.rows
              .filter((o: any) => !o.pathao_consignment_id)
              .map((o: any) => o.id);
            return (
              <div key={section.key} className="border border-border">
                <div className="flex flex-wrap items-center gap-3 border-b border-border bg-neutral-50 px-3 py-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.15em]">
                    {section.label}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {section.rows.length} order{section.rows.length === 1 ? "" : "s"} ·{" "}
                    {formatBDT(sectionTotal)}
                  </p>
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    {bulkEnabled && (
                      <button
                        onClick={() => selectDay(sectionIds)}
                        className="border border-border px-2 py-1 text-[10px] uppercase tracking-[0.15em] hover:bg-white"
                      >
                        {allSelected ? "All selected" : `Select all ${section.label.toLowerCase()}`}
                      </button>
                    )}
                    {bulkEnabled && readyIds.length > 0 && (
                      <button
                        onClick={() => dispatchDay(readyIds)}
                        disabled={dispatching}
                        className="bg-foreground px-2 py-1 text-[10px] uppercase tracking-[0.15em] text-background disabled:opacity-50"
                      >
                        Send {readyIds.length} to Pathao
                      </button>
                    )}
                  </div>
                </div>
                <div className="scroll-smooth-list scrollbar-sleek overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-border text-left text-xs uppercase tracking-[0.1em] text-muted-foreground">
                      <tr>
                        <th className={`p-3 w-8 ${bulkEnabled ? "" : "hidden"}`}>
                          <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={(e) => {
                              if (e.target.checked) selectDay(sectionIds);
                              else
                                setSelected((prev) => {
                                  const n = new Set(prev);
                                  sectionIds.forEach((id: string) => n.delete(id));
                                  return n;
                                });
                            }}
                          />
                        </th>
                        <th className="p-3">Order</th>
                        <th className="p-3">Customer</th>
                        <th className="p-3">Area</th>
                        <th className="p-3">Items</th>
                        <th className="p-3">Total</th>
                        <th className="p-3">Payment</th>
                        <th className="p-3">Time</th>
                        <th className="p-3">Status</th>
                        <th className="p-3"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {section.rows.map((o: any) => (
                        <tr
                          key={o.id}
                          className={`border-b border-border last:border-0 transition-colors ${
                            selected.has(o.id) ? "bg-neutral-100" : "hover:bg-neutral-50"
                          }`}
                        >
                          <td className={`p-3 ${bulkEnabled ? "" : "hidden"}`}>
                            <input
                              type="checkbox"
                              checked={selected.has(o.id)}
                              onChange={() => toggle(o.id)}
                            />
                          </td>
                          <td className="p-3">
                            <Link
                              to="/admin/orders/$id"
                              params={{ id: o.id }}
                              className="font-medium hover:underline"
                            >
                              {o.order_number}
                            </Link>
                            {o.pathao_consignment_id && (
                              <span className="ml-2 border border-border px-1 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                                sent
                              </span>
                            )}
                          </td>
                          <td className="p-3">
                            <p>{o.customer_name}</p>
                            <p className="text-xs text-muted-foreground">{o.email || o.phone}</p>
                          </td>
                          <td className="p-3 text-xs uppercase tracking-[0.1em]">
                            {o.area === "dhaka" ? "Dhaka" : "Outside"}
                          </td>
                          <td className="p-3">{o.item_count}</td>
                          <td className="p-3 tabular-nums">{formatBDT(o.total_bdt)}</td>
                          <td className="p-3">
                            <div className="flex flex-col gap-1">
                              <span className="inline-flex w-fit items-center gap-1 border border-border bg-white px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] text-foreground">
                                {(o.payment_method || "cod").toUpperCase()}
                              </span>
                              {(() => {
                                const p = paymentMeta(o.payment_status);
                                return (
                                  <span
                                    className={`inline-flex w-fit items-center gap-1.5 border px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.1em] ${p.pill}`}
                                  >
                                    <span className={`h-1.5 w-1.5 ${p.dot}`} />
                                    {p.label}
                                  </span>
                                );
                              })()}
                            </div>
                          </td>
                          <td className="p-3 text-xs text-muted-foreground tabular-nums">
                            {new Date(o.created_at).toLocaleTimeString("en-BD", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="p-3">
                            {(() => {
                              const m = statusMeta(o.status);
                              return (
                                <div
                                  className={`inline-flex items-center gap-2 border px-2 py-1 ${m.pill}`}
                                >
                                  <span className={`h-1.5 w-1.5 shrink-0 ${m.dot}`} />
                                  <select
                                    value={o.status}
                                    onChange={(e) => setStatus(o.id, e.target.value as any)}
                                    className="cursor-pointer appearance-none bg-transparent pr-4 text-xs font-medium uppercase tracking-[0.1em] focus:outline-none"
                                    style={{
                                      backgroundImage:
                                        "url(\"data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='10' viewBox='0 0 20 20' fill='currentColor'%3E%3Cpath d='M5 8l5 5 5-5H5z'/%3E%3C/svg%3E\")",
                                      backgroundRepeat: "no-repeat",
                                      backgroundPosition: "right 0 center",
                                      backgroundSize: "10px 10px",
                                    }}
                                  >
                                    {STATUSES.map((s) => (
                                      <option key={s} value={s} className="bg-background text-foreground">
                                        {s.charAt(0).toUpperCase() + s.slice(1)}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              );
                            })()}
                          </td>

                          <td className="p-3 whitespace-nowrap">
                            <Link
                              to="/admin/orders/$id"
                              params={{ id: o.id }}
                              className="text-xs uppercase tracking-[0.15em] underline"
                            >
                              Open
                            </Link>
                            {/* One-click print: opens the document engine with
                                the print dialog already firing. */}
                            <a
                              href={`/admin/orders/${o.id}/invoice?autoprint=1`}
                              target="_blank"
                              rel="noopener"
                              title={`Print invoice ${o.order_number}`}
                              className="ml-3 text-xs uppercase tracking-[0.15em] text-muted-foreground underline hover:text-foreground"
                            >
                              Print
                            </a>
                            <a
                              href={`/admin/orders/${o.id}/invoice?kind=packing_slip&autoprint=1`}
                              target="_blank"
                              rel="noopener"
                              title={`Print packing slip ${o.order_number}`}
                              className="ml-3 text-xs uppercase tracking-[0.15em] text-muted-foreground underline hover:text-foreground"
                            >
                              Slip
                            </a>
                            <button
                              onClick={() => handleDelete(o)}
                              className="ml-3 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}

                    </tbody>
                  </table>
                </div>
              </div>
            );
          })
        )}
      </div>
    </AdminShell>
  );
}

// Group orders by local day in Asia/Dhaka timezone. Returns sections in newest-first order.
function groupByDay(rows: any[]): { key: string; label: string; rows: any[] }[] {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const today = fmt.format(new Date());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  const yesterday = fmt.format(y);

  const map = new Map<string, any[]>();
  for (const r of rows) {
    const key = fmt.format(new Date(r.created_at));
    const list = map.get(key) ?? [];
    list.push(r);
    map.set(key, list);
  }
  const keys = Array.from(map.keys()).sort().reverse();
  return keys.map((key) => {
    let label = key;
    if (key === today) label = "Today";
    else if (key === yesterday) label = "Yesterday";
    else {
      const d = new Date(key + "T00:00:00");
      label = d.toLocaleDateString("en-BD", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      });
    }
    return { key, label, rows: map.get(key)! };
  });
}
