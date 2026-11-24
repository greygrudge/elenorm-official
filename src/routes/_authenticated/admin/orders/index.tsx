/**
 * All orders list with filters (status, date, courier). Click into one to manage.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Plus, Printer, Truck, RefreshCw, ExternalLink, Keyboard } from "lucide-react";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { supabase } from "@/integrations/supabase/client";
import { AdminShell } from "@/components/admin-shell";
import { AdminPageHeader, AdminConfirmDialog } from "@/components/patterns/admin";
import { OrdersKeyboardHelpModal } from "@/components/admin/orders/OrdersKeyboardHelpModal";
import { MobileAdminSwitch } from "@/components/admin/mobile/mobile-admin-switch";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import {
  adminListOrders,
  adminUpdateOrderStatus,
  adminBulkUpdateOrderStatus,
  adminDeleteOrder,
} from "@/lib/admin.functions";
import { pathaoBulkDispatch } from "@/lib/pathao.functions";
import { steadfastBulkDispatch } from "@/lib/steadfast.functions";
import { formatBDT } from "@/lib/format";
import { useMobileAdminActive } from "@/hooks/use-mobile-admin";
import { MobileOrders } from "@/components/admin/mobile/mobile-orders";

const STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled"] as const;

type StatusMeta = { dot: string; pill: string; label: string };

function statusMeta(s: string): StatusMeta {
  switch (s) {
    case "delivered":
      return {
        dot: "bg-background",
        pill: "bg-foreground text-background border-foreground",
        label: "Delivered",
      };
    case "shipped":
      return {
        dot: "bg-foreground",
        pill: "bg-white text-foreground border-foreground",
        label: "Shipped",
      };
    case "confirmed":
      return {
        dot: "bg-foreground",
        pill: "bg-white text-foreground border-foreground",
        label: "Confirmed",
      };
    case "cancelled":
      return {
        dot: "bg-muted-foreground",
        pill: "bg-white text-muted-foreground border-border line-through",
        label: "Cancelled",
      };
    default:
      return {
        dot: "bg-muted-foreground",
        pill: "bg-white text-foreground border-border",
        label: "Pending",
      };
  }
}

type PayMeta = { dot: string; pill: string; label: string };

function paymentMeta(s: string | null | undefined): PayMeta {
  switch (s) {
    case "paid":
      return {
        dot: "bg-background",
        pill: "bg-foreground text-background border-foreground",
        label: "Paid",
      };
    case "verified":
      return {
        dot: "bg-background",
        pill: "bg-foreground text-background border-foreground",
        label: "Verified",
      };
    case "failed":
      return {
        dot: "bg-muted-foreground",
        pill: "bg-white text-muted-foreground border-border line-through",
        label: "Failed",
      };
    case "refunded":
      return {
        dot: "bg-muted-foreground",
        pill: "bg-white text-muted-foreground border-border line-through",
        label: "Refunded",
      };
    default:
      return {
        dot: "bg-muted-foreground",
        pill: "bg-white text-foreground border-border",
        label: "Pending",
      };
  }
}

const PRESET_CHIPS = [
  { id: "all", label: "All Orders" },
  { id: "pending", label: "Pending" },
  { id: "confirmed", label: "Confirmed" },
  { id: "shipped", label: "Out for Delivery" },
  { id: "delivered", label: "Delivered" },
  { id: "cancelled", label: "Cancelled" },
  { id: "today", label: "Today" },
  { id: "last7", label: "Last 7 Days" },
  { id: "unassigned", label: "Unassigned Courier" },
] as const;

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
  const navigate = useNavigate();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchObj = useRouterState({
    select: (s) => (s.location.search as Record<string, string | undefined>) ?? {},
  });
  const bulkEnabled = useFeatureFlag("admin_bulk_actions").enabled;
  const realtimeEnabled = useFeatureFlag("admin_realtime_orders").enabled;
  const list = useServerFn(adminListOrders);
  const update = useServerFn(adminUpdateOrderStatus);
  const bulkStatusUpdate = useServerFn(adminBulkUpdateOrderStatus);
  const del = useServerFn(adminDeleteOrder);
  const pathaoBulk = useServerFn(pathaoBulkDispatch);
  const steadfastBulk = useServerFn(steadfastBulkDispatch);

  const [orders, setOrders] = useState<any[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchStatus, setDispatchStatus] = useState<string | null>(null);
  const [bulkPaper, setBulkPaper] = useState<"a4" | "thermal_80">("a4");
  const [live, setLive] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  type ConfirmActionState = {
    title: string;
    description: string;
    confirmLabel: string;
    destructive?: boolean;
    onConfirm: () => void | Promise<void>;
  };
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState | null>(null);

  const initialStatus = searchObj.status || searchObj.preset || "all";
  const [query, setQuery] = useState(searchObj.q ?? "");
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);

  useEffect(() => {
    const s = searchObj.status || searchObj.preset;
    if (s) setStatusFilter(s);
  }, [searchObj.status, searchObj.preset]);

  function refresh() {
    setRefreshing(true);
    list()
      .then((res) => {
        setOrders(res);
      })
      .catch((e) => toast.error(e.message))
      .finally(() => setRefreshing(false));
  }
  useEffect(refresh, []);

  // Live order feed. Coalesces bursts into one refetch so the list never thrashes.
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
            .catch(() => {});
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

  function requestBulkStatus(status: (typeof STATUSES)[number]) {
    const ids = Array.from(selected);
    if (!ids.length) return;
    setConfirmAction({
      title: `Update ${ids.length} Order(s)`,
      description: `Are you sure you want to change the status of ${ids.length} selected order(s) to "${status.toUpperCase()}"?`,
      confirmLabel: "Update Status",
      destructive: status === "cancelled",
      onConfirm: async () => {
        setDispatching(true);
        // Optimistic local update
        setOrders((prev) => (prev ?? []).map((o) => (ids.includes(o.id) ? { ...o, status } : o)));
        try {
          const r = await bulkStatusUpdate({ data: { ids, status } });
          toast.success(`Updated ${r.updated} order(s) to ${status}`);
          setSelected(new Set());
          refresh();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Bulk status update failed");
          refresh();
        } finally {
          setDispatching(false);
        }
      },
    });
  }

  function requestPathaoDispatch(idsToDispatch?: string[]) {
    const targetIds = idsToDispatch ?? Array.from(selected);
    if (!targetIds.length) return;
    setConfirmAction({
      title: "Dispatch to Pathao Courier",
      description: `Dispatch ${targetIds.length} order(s) to Pathao Courier? Tracking numbers and consignments will be created in your Pathao merchant account.`,
      confirmLabel: "Dispatch to Pathao",
      onConfirm: async () => {
        setDispatching(true);
        setDispatchStatus(`Dispatching ${targetIds.length} order(s) to Pathao Courier…`);
        try {
          const r: any = await pathaoBulk({ data: { order_ids: targetIds } });
          const msg = `Pathao: ${r.dispatched ?? 0} dispatched, ${r.skipped ?? 0} skipped`;
          if (r.skipped > 0 || r.error) {
            toast.warning(msg + (r.error ? ` (${r.error})` : ""));
          } else {
            toast.success(msg);
          }
          setSelected(new Set());
          refresh();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Pathao dispatch failed");
        } finally {
          setDispatching(false);
          setDispatchStatus(null);
        }
      },
    });
  }

  function requestSteadfastDispatch(idsToDispatch?: string[]) {
    const targetIds = idsToDispatch ?? Array.from(selected);
    if (!targetIds.length) return;
    setConfirmAction({
      title: "Dispatch to Steadfast Courier",
      description: `Dispatch ${targetIds.length} order(s) to Steadfast Courier? Consignment IDs will be generated.`,
      confirmLabel: "Dispatch to Steadfast",
      onConfirm: async () => {
        setDispatching(true);
        setDispatchStatus(`Dispatching ${targetIds.length} order(s) to Steadfast Courier…`);
        try {
          const r: any = await steadfastBulk({ data: { order_ids: targetIds } });
          const msg = `Steadfast: ${r.dispatched ?? 0} dispatched, ${r.skipped ?? 0} skipped`;
          if (r.skipped > 0 || r.error) {
            toast.warning(msg + (r.error ? ` (${r.error})` : ""));
          } else {
            toast.success(msg);
          }
          setSelected(new Set());
          refresh();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Steadfast dispatch failed");
        } finally {
          setDispatching(false);
          setDispatchStatus(null);
        }
      },
    });
  }

  function handleBulkPrintInvoices(paperSize?: "a4" | "thermal_80") {
    const ids = Array.from(selected);
    if (!ids.length) return;
    const p = paperSize ?? bulkPaper;
    const paperParam = p === "thermal_80" ? "&paper=thermal_80" : "&paper=a4";
    ids.slice(0, 10).forEach((id) => {
      window.open(`/admin/orders/${id}/invoice?autoprint=1${paperParam}`, "_blank");
    });
    const label = p === "thermal_80" ? "Thermal 80mm" : "A4";
    if (ids.length > 10) {
      toast.info(`Sent first 10 of ${ids.length} invoices to print (${label})`);
    } else {
      toast.success(`Opening ${ids.length} invoice(s) for ${label}`);
    }
  }

  function handleBulkPrintSlips(paperSize?: "a4" | "thermal_80") {
    const ids = Array.from(selected);
    if (!ids.length) return;
    const p = paperSize ?? bulkPaper;
    const paperParam = p === "thermal_80" ? "&paper=thermal_80" : "&paper=a4";
    ids.slice(0, 10).forEach((id) => {
      window.open(
        `/admin/orders/${id}/invoice?kind=packing_slip&autoprint=1${paperParam}`,
        "_blank",
      );
    });
    const label = p === "thermal_80" ? "Thermal 80mm" : "A4";
    if (ids.length > 10) {
      toast.info(`Sent first 10 of ${ids.length} packing slips to print (${label})`);
    } else {
      toast.success(`Opening ${ids.length} packing slip(s) for ${label}`);
    }
  }

  async function setStatus(id: string, status: (typeof STATUSES)[number]) {
    // Optimistic UI update
    setOrders((prev) => (prev ?? []).map((o) => (o.id === id ? { ...o, status } : o)));
    try {
      await update({ data: { id, status } });
      toast.success("Order updated");
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
      refresh();
    }
  }

  function requestDelete(o: any) {
    setConfirmAction({
      title: `Delete Order ${o.order_number}`,
      description: `Permanently delete order ${o.order_number} for ${o.customer_name}? This will remove the order and all its items. This cannot be undone.`,
      confirmLabel: "Delete Order",
      destructive: true,
      onConfirm: async () => {
        try {
          await del({ data: { id: o.id } });
          toast.success("Order deleted");
          refresh();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "Delete failed");
        }
      },
    });
  }

  const filtered = useMemo(() => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    return (orders ?? []).filter((o) => {
      if (statusFilter !== "all") {
        if (statusFilter === "today") {
          const created = new Date(o.created_at).toDateString();
          if (created !== new Date().toDateString()) return false;
        } else if (statusFilter === "last7") {
          const age = now - new Date(o.created_at).getTime();
          if (age > 7 * dayMs) return false;
        } else if (statusFilter === "unassigned") {
          if (o.pathao_consignment_id || o.courier_data?.consignment_id) return false;
        } else if (o.status !== statusFilter) {
          return false;
        }
      }
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        o.order_number?.toLowerCase().includes(q) ||
        o.customer_name?.toLowerCase().includes(q) ||
        o.phone?.toLowerCase().includes(q) ||
        o.email?.toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, query]);

  // Group by local day (Asia/Dhaka). Sections: Today, Yesterday, then YYYY-MM-DD older.
  const grouped = useMemo(() => groupByDay(filtered), [filtered]);

  function selectDay(ids: string[]) {
    setSelected((prev) => {
      const n = new Set(prev);
      ids.forEach((i) => n.add(i));
      return n;
    });
  }

  const selectedOrders = useMemo(() => {
    const set = new Set(selected);
    return (orders ?? []).filter((o) => set.has(o.id));
  }, [orders, selected]);

  const readyPathaoCount = selectedOrders.filter((o) => !o.pathao_consignment_id).length;
  const readySteadfastCount = selectedOrders.filter((o) => !o.courier_data?.consignment_id).length;

  const flattenedOrderIds = useMemo(() => {
    return filtered.map((o) => o.id);
  }, [filtered]);

  // Keyboard navigation & quick dispatch ergonomics
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const activeEl = document.activeElement;
      const isInput =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement;

      if (e.key === "Escape") {
        if (helpOpen) {
          setHelpOpen(false);
          return;
        }
        if (confirmAction) {
          setConfirmAction(null);
          return;
        }
        if (isInput) {
          (activeEl as HTMLElement).blur();
          return;
        }
        if (selected.size > 0) {
          setSelected(new Set());
          return;
        }
      }

      if (isInput) return;

      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        if (!flattenedOrderIds.length) return;
        const curIdx = focusedId ? flattenedOrderIds.indexOf(focusedId) : -1;
        const nextIdx = curIdx < flattenedOrderIds.length - 1 ? curIdx + 1 : 0;
        setFocusedId(flattenedOrderIds[nextIdx]);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!flattenedOrderIds.length) return;
        const curIdx = focusedId ? flattenedOrderIds.indexOf(focusedId) : -1;
        const prevIdx = curIdx > 0 ? curIdx - 1 : flattenedOrderIds.length - 1;
        setFocusedId(flattenedOrderIds[prevIdx]);
      } else if (e.key === " " || e.key === "x") {
        if (focusedId) {
          e.preventDefault();
          toggle(focusedId);
        }
      } else if (e.key === "Enter" || e.key === "m") {
        if (focusedId) {
          e.preventDefault();
          navigate({ to: "/admin/orders/$id", params: { id: focusedId } });
        }
      } else if (e.key === "i") {
        if (focusedId) {
          e.preventDefault();
          window.open(`/admin/orders/${focusedId}/invoice?autoprint=1`, "_blank");
        }
      } else if (e.key === "s" || e.key === "p") {
        if (focusedId) {
          e.preventDefault();
          window.open(`/admin/orders/${focusedId}/invoice?kind=packing_slip&autoprint=1`, "_blank");
        }
      } else if (e.key === "r") {
        e.preventDefault();
        refresh();
      } else if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "?") {
        e.preventDefault();
        setHelpOpen((prev) => !prev);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [flattenedOrderIds, focusedId, selected.size, helpOpen, confirmAction, navigate]);

  return (
    <AdminShell>
      <div className="w-full max-w-full overflow-x-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <AdminPageHeader
            eyebrow="Sales"
            title="Orders"
            actions={
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setHelpOpen(true)}
                  title="Keyboard shortcuts [?]"
                  className="hidden sm:inline-flex items-center gap-1.5 border border-border px-2.5 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 shrink-0"
                >
                  <Keyboard size={12} />
                  <span className="hidden md:inline">Shortcuts</span>
                  <kbd className="border border-border bg-neutral-100 px-1 py-0.5 font-mono text-[10px]">
                    ?
                  </kbd>
                </button>
                <button
                  onClick={refresh}
                  disabled={refreshing}
                  title="Refresh order feed [R]"
                  className="inline-flex items-center gap-1.5 border border-border px-3 py-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 disabled:opacity-50 shrink-0"
                >
                  <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
                  Refresh
                </button>
                <MobileAdminSwitch />
                <Link
                  to="/admin/orders/new"
                  className="inline-flex items-center justify-center bg-black text-white hover:bg-neutral-800 px-3 py-2 sm:px-4 sm:py-2 text-[11px] sm:text-xs uppercase tracking-[0.12em] font-medium transition-colors shrink-0"
                >
                  <Plus size={14} className="mr-1.5" /> Manual Order
                </Link>
              </div>
            }
          />
          {realtimeEnabled && (
            <span
              className="inline-flex items-center gap-2 border border-border bg-white px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] text-muted-foreground"
              title={
                live ? "Streaming order changes in real time" : "Reconnecting to the live feed"
              }
            >
              <span
                className={`h-1.5 w-1.5 ${live ? "bg-emerald-500" : "bg-neutral-400"}`}
                aria-hidden
              />
              {live ? "Live" : "Connecting"}
            </span>
          )}
        </div>

        {/* 1-Tap Preset Filter Chips */}
        <div className="mt-6 flex items-center gap-1.5 overflow-x-auto no-scrollbar scroll-smooth pb-1 -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap text-xs uppercase tracking-[0.12em]">
          {PRESET_CHIPS.map((chip) => {
            const active = statusFilter === chip.id;
            return (
              <button
                key={chip.id}
                onClick={() => setStatusFilter(chip.id)}
                className={`border px-3 py-1.5 transition-colors shrink-0 whitespace-nowrap ${
                  active
                    ? "border-foreground bg-foreground text-background font-medium"
                    : "border-border bg-white text-muted-foreground hover:border-foreground hover:text-foreground"
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Sticky search & summary bar */}
        <div className="sticky top-0 z-20 -mx-4 mt-4 flex flex-wrap gap-3 bg-background/95 px-4 py-3 backdrop-blur md:-mx-8 md:px-8 border-b border-border">
          <input
            ref={searchInputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by order #, name, phone, email… (Press / to focus)"
            className="flex-1 min-w-60 border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="border border-border bg-white px-3 py-2 text-sm"
          >
            {PRESET_CHIPS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          {orders && (
            <span className="ml-auto self-center text-[11px] uppercase tracking-[0.15em] text-muted-foreground">
              {filtered.length} of {orders.length}
            </span>
          )}
        </div>

        {/* Active dispatch progress indicator */}
        {dispatchStatus && (
          <div className="mt-4 flex items-center gap-3 border border-foreground bg-neutral-900 text-white p-3 text-xs uppercase tracking-[0.14em] animate-pulse">
            <RefreshCw size={14} className="animate-spin text-white shrink-0" />
            <span>{dispatchStatus}</span>
            <span className="ml-auto text-[10px] text-neutral-400">
              Please do not navigate away
            </span>
          </div>
        )}

        {/* Multi-Select Bulk Actions Bar */}
        {bulkEnabled && selected.size > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border border-foreground bg-white p-3 shadow-sm animate-fade-in">
            <span className="text-xs font-semibold uppercase tracking-[0.15em] mr-2">
              {selected.size} selected
            </span>
            <div className="flex flex-wrap items-center gap-2 ml-auto">
              <select
                onChange={(e) => {
                  if (e.target.value) {
                    requestBulkStatus(e.target.value as any);
                    e.target.value = "";
                  }
                }}
                disabled={dispatching}
                className="border border-border bg-white min-h-[38px] px-3 py-1.5 text-xs uppercase tracking-[0.1em] focus:border-foreground focus:outline-none touch-manipulation"
              >
                <option value="">Bulk Status…</option>
                <option value="confirmed">Mark Confirmed</option>
                <option value="shipped">Mark Shipped</option>
                <option value="delivered">Mark Delivered</option>
                <option value="cancelled">Mark Cancelled</option>
              </select>

              <button
                onClick={() => requestSteadfastDispatch()}
                disabled={dispatching || readySteadfastCount === 0}
                className="inline-flex items-center gap-1.5 border border-border bg-white min-h-[38px] px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-50 touch-manipulation"
              >
                <Truck size={12} /> Steadfast ({readySteadfastCount})
              </button>

              <button
                onClick={() => requestPathaoDispatch()}
                disabled={dispatching || readyPathaoCount === 0}
                className="inline-flex items-center gap-1.5 border border-border bg-white min-h-[38px] px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100 disabled:opacity-50 touch-manipulation"
              >
                <Truck size={12} /> Pathao ({readyPathaoCount})
              </button>

              {/* Paper format selector for bulk printing */}
              <div className="inline-flex items-center border border-border bg-white">
                <button
                  type="button"
                  onClick={() => setBulkPaper("a4")}
                  className={`min-h-[38px] px-3 py-1.5 text-[11px] uppercase tracking-wider transition-colors touch-manipulation ${
                    bulkPaper === "a4"
                      ? "bg-foreground text-background font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  title="Print standard A4 format"
                >
                  A4
                </button>
                <button
                  type="button"
                  onClick={() => setBulkPaper("thermal_80")}
                  className={`min-h-[38px] px-3 py-1.5 text-[11px] uppercase tracking-wider transition-colors touch-manipulation ${
                    bulkPaper === "thermal_80"
                      ? "bg-foreground text-background font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  title="Print 80mm continuous thermal roll format"
                >
                  80mm
                </button>
              </div>

              <button
                onClick={() => handleBulkPrintInvoices()}
                disabled={dispatching}
                className="inline-flex items-center gap-1.5 border border-border bg-white min-h-[38px] px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100 touch-manipulation"
                title={`Print invoices using ${bulkPaper === "thermal_80" ? "Thermal 80mm" : "A4"} format`}
              >
                <Printer size={12} /> Invoices
              </button>

              <button
                onClick={() => handleBulkPrintSlips()}
                disabled={dispatching}
                className="inline-flex items-center gap-1.5 border border-border bg-white min-h-[38px] px-3 py-1.5 text-xs uppercase tracking-[0.1em] hover:bg-neutral-100 touch-manipulation"
                title={`Print packing slips using ${bulkPaper === "thermal_80" ? "Thermal 80mm" : "A4"} format`}
              >
                <Printer size={12} /> Slips
              </button>

              <button
                onClick={() => setSelected(new Set())}
                className="min-h-[38px] px-3 py-1.5 inline-flex items-center text-xs uppercase tracking-[0.1em] text-muted-foreground hover:text-foreground touch-manipulation"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        <div className="mt-6 space-y-6">
          {orders === null ? (
            <div className="border border-border p-4 bg-white">
              <div className="divide-y divide-border" aria-busy="true">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="skeleton-shimmer flex items-center justify-between p-3">
                    <div className="h-4 w-28 bg-neutral-200" />
                    <div className="h-4 w-40 bg-neutral-200" />
                    <div className="h-4 w-16 bg-neutral-100" />
                    <div className="h-4 w-20 bg-neutral-200" />
                    <div className="h-5 w-24 bg-neutral-200" />
                  </div>
                ))}
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <p className="border border-border p-6 text-sm text-muted-foreground">
              No orders found.
            </p>
          ) : (
            grouped.map((section: any) => {
              const sectionIds = section.rows.map((r: any) => r.id);
              const allSelected =
                sectionIds.length > 0 && sectionIds.every((id: string) => selected.has(id));
              const sectionTotal = section.rows.reduce(
                (s: number, o: any) => s + (o.total_bdt || 0),
                0,
              );
              const readyPathao = section.rows
                .filter((o: any) => !o.pathao_consignment_id)
                .map((o: any) => o.id);
              const readySteadfast = section.rows
                .filter((o: any) => !o.courier_data?.consignment_id)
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
                          className="min-h-[38px] px-3 py-1.5 inline-flex items-center border border-border text-[11px] uppercase tracking-[0.14em] font-medium hover:bg-white touch-manipulation"
                        >
                          {allSelected
                            ? "All selected"
                            : `Select all ${section.label.toLowerCase()}`}
                        </button>
                      )}
                      {bulkEnabled && readySteadfast.length > 0 && (
                        <button
                          onClick={() => requestSteadfastDispatch(readySteadfast)}
                          disabled={dispatching}
                          className="min-h-[38px] px-3 py-1.5 inline-flex items-center border border-border bg-white text-[11px] uppercase tracking-[0.14em] font-medium hover:bg-neutral-100 disabled:opacity-50 touch-manipulation"
                        >
                          Send {readySteadfast.length} to Steadfast
                        </button>
                      )}
                      {bulkEnabled && readyPathao.length > 0 && (
                        <button
                          onClick={() => requestPathaoDispatch(readyPathao)}
                          disabled={dispatching}
                          className="min-h-[38px] px-3 py-1.5 inline-flex items-center bg-foreground text-[11px] uppercase tracking-[0.14em] font-medium text-background disabled:opacity-50 touch-manipulation"
                        >
                          Send {readyPathao.length} to Pathao
                        </button>
                      )}
                    </div>
                  </div>
                  {/* Mobile Card Stack (< md) — Zero horizontal scrolling */}
                  <div className="divide-y divide-border block md:hidden">
                    {section.rows.map((o: any) => {
                      const sMeta = statusMeta(o.status);
                      const isFocused = focusedId === o.id;
                      return (
                        <div
                          key={`m-${o.id}`}
                          onClick={() => setFocusedId(o.id)}
                          className={`p-3.5 transition-colors cursor-pointer ${
                            isFocused
                              ? "ring-2 ring-black ring-inset bg-neutral-100"
                              : selected.has(o.id)
                                ? "bg-neutral-100"
                                : "bg-white"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-1 min-w-0">
                              {bulkEnabled && (
                                <label
                                  onClick={(e) => e.stopPropagation()}
                                  className="flex items-center justify-center p-2 -m-2 min-h-[44px] min-w-[44px] cursor-pointer touch-manipulation shrink-0"
                                >
                                  <input
                                    type="checkbox"
                                    checked={selected.has(o.id)}
                                    onChange={() => toggle(o.id)}
                                    className="h-4 w-4 rounded-none border-border"
                                  />
                                </label>
                              )}
                              <Link
                                to="/admin/orders/$id"
                                params={{ id: o.id }}
                                className="font-medium text-sm hover:underline truncate"
                              >
                                {o.order_number}
                              </Link>
                            </div>
                            <span className="text-sm font-medium tabular-nums shrink-0">
                              {formatBDT(o.total_bdt)}
                            </span>
                          </div>

                          <div className="mt-1.5 flex items-center justify-between text-xs text-muted-foreground">
                            <span className="truncate font-normal text-foreground">
                              {o.customer_name}
                            </span>
                            <span className="shrink-0 text-[11px] uppercase tracking-wider">
                              {o.area === "dhaka" ? "Dhaka" : "Outside"} · {o.item_count}{" "}
                              {o.item_count === 1 ? "item" : "items"}
                            </span>
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-100">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1.5 border px-2 py-0.5 text-[10px] uppercase tracking-[0.1em] font-medium ${sMeta.pill}`}
                              >
                                <span className={`h-1.5 w-1.5 ${sMeta.dot}`} />
                                {sMeta.label}
                              </span>
                              <span className="inline-flex items-center gap-1 border border-border bg-neutral-50 px-1.5 py-0.5 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                                {(o.payment_method || "cod").toUpperCase()}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              {o.courier === "steadfast" && o.courier_data?.consignment_id && (
                                <a
                                  href={
                                    o.courier_data?.tracking_code
                                      ? `https://steadfast.com.bd/t/${o.courier_data.tracking_code}`
                                      : `https://steadfast.com.bd/t/${o.courier_data.consignment_id}`
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 border border-border bg-white px-2.5 py-1.5 min-h-[36px] text-[10px] uppercase tracking-[0.1em] text-muted-foreground hover:border-foreground hover:text-foreground transition-colors touch-manipulation"
                                  title={`Open Steadfast tracking: ${o.courier_data.tracking_code || o.courier_data.consignment_id}`}
                                >
                                  Steadfast #{o.courier_data.consignment_id}
                                  <ExternalLink size={10} />
                                </a>
                              )}
                              {o.pathao_consignment_id && (
                                <a
                                  href={
                                    o.pathao_tracking_url ||
                                    `https://merchant.pathao.com/tracking?consignment_id=${o.pathao_consignment_id}`
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 border border-border bg-white px-2.5 py-1.5 min-h-[36px] text-[10px] uppercase tracking-[0.1em] text-muted-foreground hover:border-foreground hover:text-foreground transition-colors touch-manipulation"
                                  title={`Open Pathao tracking: ${o.pathao_consignment_id}`}
                                >
                                  Pathao #{o.pathao_consignment_id}
                                  <ExternalLink size={10} />
                                </a>
                              )}
                              <Link
                                to="/admin/orders/$id"
                                params={{ id: o.id }}
                                className="border border-border bg-white px-3 py-1.5 min-h-[36px] flex items-center text-[10px] uppercase tracking-[0.12em] hover:bg-neutral-50 touch-manipulation"
                              >
                                Manage
                              </Link>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Data Grid (>= md) */}
                  <div className="hidden md:block w-full max-w-full overflow-x-auto scroll-smooth-list scrollbar-sleek">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 z-10 border-b border-border bg-neutral-50 text-left text-xs uppercase tracking-[0.1em] text-muted-foreground shadow-[0_1px_0_0_var(--border)]">
                        <tr>
                          <th className={`p-3 w-8 ${bulkEnabled ? "" : "hidden"}`}>
                            <label className="flex items-center justify-center min-h-[44px] min-w-[44px] p-2 -m-2 cursor-pointer touch-manipulation">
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
                                className="h-4 w-4 rounded-none border-border"
                              />
                            </label>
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
                        {section.rows.map((o: any) => {
                          const isFocused = focusedId === o.id;
                          return (
                            <tr
                              key={o.id}
                              tabIndex={0}
                              onClick={() => setFocusedId(o.id)}
                              className={`border-b border-border last:border-0 transition-colors cursor-pointer ${
                                isFocused
                                  ? "ring-2 ring-black ring-inset bg-neutral-100"
                                  : selected.has(o.id)
                                    ? "bg-neutral-100"
                                    : "hover:bg-neutral-50"
                              }`}
                            >
                              <td className={`p-3 ${bulkEnabled ? "" : "hidden"}`}>
                                <label className="flex items-center justify-center min-h-[44px] min-w-[44px] p-2 -m-2 cursor-pointer touch-manipulation">
                                  <input
                                    type="checkbox"
                                    checked={selected.has(o.id)}
                                    onChange={() => toggle(o.id)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="h-4 w-4 rounded-none border-border"
                                  />
                                </label>
                              </td>
                              <td className="p-3">
                                <div className="flex flex-col gap-0.5">
                                  <div className="flex items-center gap-2">
                                    <Link
                                      to="/admin/orders/$id"
                                      params={{ id: o.id }}
                                      className="font-medium hover:underline"
                                    >
                                      {o.order_number}
                                    </Link>
                                    {isFocused && (
                                      <span className="hidden lg:inline-block border border-border bg-white px-1 py-0.2 text-[9px] uppercase tracking-wider text-muted-foreground">
                                        [M to open]
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1">
                                    {o.courier === "steadfast" &&
                                      o.courier_data?.consignment_id && (
                                        <a
                                          href={
                                            o.courier_data?.tracking_code
                                              ? `https://steadfast.com.bd/t/${o.courier_data.tracking_code}`
                                              : `https://steadfast.com.bd/t/${o.courier_data.consignment_id}`
                                          }
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 border border-border bg-white px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em] text-muted-foreground hover:border-foreground hover:text-foreground transition-colors"
                                          title={`Open Steadfast tracking: ${o.courier_data.tracking_code || o.courier_data.consignment_id}`}
                                        >
                                          Steadfast #{o.courier_data.consignment_id}
                                          <ExternalLink size={9} />
                                        </a>
                                      )}
                                    {o.pathao_consignment_id && (
                                      <a
                                        href={
                                          o.pathao_tracking_url ||
                                          `https://merchant.pathao.com/tracking?consignment_id=${o.pathao_consignment_id}`
                                        }
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 border border-border bg-white px-1.5 py-0.5 text-[9px] uppercase tracking-[0.1em] text-muted-foreground hover:border-foreground hover:text-foreground transition-colors"
                                        title={`Open Pathao tracking: ${o.pathao_consignment_id}`}
                                      >
                                        Pathao #{o.pathao_consignment_id}
                                        <ExternalLink size={9} />
                                      </a>
                                    )}
                                  </div>
                                </div>
                              </td>
                              <td className="p-3">
                                <p>{o.customer_name}</p>
                                <p className="text-xs text-muted-foreground">
                                  {o.email || o.phone}
                                </p>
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
                                          <option
                                            key={s}
                                            value={s}
                                            className="bg-background text-foreground"
                                          >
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
                                  className="inline-flex items-center min-h-[36px] px-2 py-1 text-xs uppercase tracking-[0.15em] underline touch-manipulation hover:text-foreground"
                                >
                                  Open
                                </Link>
                                <a
                                  href={`/admin/orders/${o.id}/invoice?autoprint=1`}
                                  target="_blank"
                                  rel="noopener"
                                  title={`Print invoice ${o.order_number}`}
                                  className="ml-2 inline-flex items-center min-h-[36px] px-2 py-1 text-xs uppercase tracking-[0.15em] text-muted-foreground underline hover:text-foreground touch-manipulation"
                                >
                                  Print
                                </a>
                                <a
                                  href={`/admin/orders/${o.id}/invoice?kind=packing_slip&autoprint=1`}
                                  target="_blank"
                                  rel="noopener"
                                  title={`Print packing slip ${o.order_number}`}
                                  className="ml-2 inline-flex items-center min-h-[36px] px-2 py-1 text-xs uppercase tracking-[0.15em] text-muted-foreground underline hover:text-foreground touch-manipulation"
                                >
                                  Slip
                                </a>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    requestDelete(o);
                                  }}
                                  className="ml-2 inline-flex items-center min-h-[36px] px-2 py-1 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground touch-manipulation"
                                >
                                  Delete
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <AdminConfirmDialog
        open={confirmAction !== null}
        title={confirmAction?.title ?? ""}
        description={confirmAction?.description}
        confirmLabel={confirmAction?.confirmLabel ?? "Confirm"}
        destructive={confirmAction?.destructive}
        busy={dispatching}
        onConfirm={async () => {
          const action = confirmAction?.onConfirm;
          setConfirmAction(null);
          if (action) await action();
        }}
        onCancel={() => setConfirmAction(null)}
      />
      <OrdersKeyboardHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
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
