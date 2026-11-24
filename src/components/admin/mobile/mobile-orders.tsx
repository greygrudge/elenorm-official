/**
 * Mobile Orders — card list with server-side paging, instant search, filter
 * drawer, sort sheet and per-card quick actions.
 *
 * Reuses the existing admin server functions (RBAC + audit intact); this file
 * is presentation + client state only.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  ArrowUpDown,
  Copy,
  Filter,
  Phone,
  Printer,
  RefreshCw,
  Share2,
  StickyNote,
  Truck,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { useCan } from "@/hooks/use-admin-caps";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { supabase } from "@/integrations/supabase/client";
import { adminMobileFacets, adminMobileListOrders } from "@/lib/admin-mobile.functions";
import { adminUpdateOrderStatus } from "@/lib/admin.functions";
import { formatBDT } from "@/lib/format";
import type { AdminMobileSettings } from "@/lib/settings";
import { MobileAdminShell } from "./mobile-admin-shell";
import { MobileCreateMenu } from "./mobile-create-menu";
import {
  MActiveFilters,
  MBadge,
  MButton,
  MCardSkeleton,
  MEmpty,
  MField,
  MInfiniteSentinel,
  MInput,
  MSearch,
  MSegmented,
  MSelect,
  MOfflineNotice,
  MSheet,
  LIST_ITEM_CV,
  cardPad,
  haptic,
  useDebounced,
  useLatestRequest,
  useRecentSearches,
  useStickyState,
} from "./ui";

const CLEARED_FILTERS: Filters = {
  status: "all",
  payment_status: "all",
  courier: "all",
  city: "all",
  date_from: "",
  date_to: "",
  min_amount: "",
  max_amount: "",
};

const FILTER_LABELS: Record<keyof Filters, string> = {
  status: "Status",
  payment_status: "Payment",
  courier: "Courier",
  city: "City",
  date_from: "From",
  date_to: "To",
  min_amount: "Min",
  max_amount: "Max",
};

const STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled"] as const;

type Filters = {
  status: string;
  payment_status: string;
  courier: string;
  city: string;
  date_from: string;
  date_to: string;
  min_amount: string;
  max_amount: string;
};

function initials(name: string) {
  return (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

function statusTone(s: string): "strong" | "neutral" | "muted" {
  if (s === "delivered") return "strong";
  if (s === "cancelled") return "muted";
  return "neutral";
}

export function MobileOrders({ config }: { config: AdminMobileSettings }) {
  const list = useServerFn(adminMobileListOrders);
  const facetsFn = useServerFn(adminMobileFacets);
  const updateStatus = useServerFn(adminUpdateOrderStatus);
  // Same RBAC contract as the desktop list: read-only staff never see writes.
  const canWrite = useCan("orders", "write");
  // `admin_realtime_orders` also drives the mobile list so a new checkout shows
  // up without a manual pull-to-refresh.
  const realtimeEnabled = useFeatureFlag("admin_realtime_orders").enabled;

  const [rows, setRows] = useState<any[] | null>(null);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [channel, setChannel] = useState("all");
  // Sort + filters persist per device so returning to the list keeps context.
  const [sort, setSort] = useStickyState<typeof config.orders_default_sort>(
    "orders.sort",
    config.orders_default_sort,
  );
  const [rawQuery, setRawQuery] = useState("");
  const query = useDebounced(rawQuery, 300);
  const { recent, remember } = useRecentSearches("orders");
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [sheetOrder, setSheetOrder] = useState<any | null>(null);
  const { online } = useOnlineStatus();
  const { begin, isCurrent } = useLatestRequest();
  const [filters, setFilters] = useStickyState<Filters>("orders.filters", {
    status: config.orders_default_status,
    payment_status: "all",
    courier: "all",
    city: "all",
    date_from: "",
    date_to: "",
    min_amount: "",
    max_amount: "",
  });
  const [draft, setDraft] = useState<Filters>(filters);

  const activeFilterCount = useMemo(
    () => Object.entries(filters).filter(([, v]) => v !== "" && v !== "all").length,
    [filters],
  );

  const params = useMemo(
    () => ({
      limit: config.items_per_load,
      q: query,
      status: filters.status,
      payment_status: filters.payment_status,
      courier: filters.courier,
      city: filters.city,
      channel,
      date_from: filters.date_from,
      date_to: filters.date_to,
      min_amount: filters.min_amount ? Number(filters.min_amount) : null,
      max_amount: filters.max_amount ? Number(filters.max_amount) : null,
      sort,
    }),
    [config.items_per_load, query, filters, channel, sort],
  );

  const load = useCallback(
    async (from: number, append: boolean) => {
      if (append) setLoadingMore(true);
      const token = begin();
      try {
        const res: any = await list({ data: { ...params, cursor: from } });
        // Drop out-of-order responses (fast typing / rapid filter changes).
        if (!isCurrent(token)) return;
        setRows((prev) => (append && prev ? [...prev, ...res.rows] : res.rows));
        setTotal(res.total);
        setCursor(res.nextCursor);
        setHasMore(res.hasMore);
      } catch (e) {
        if (!isCurrent(token)) return;
        toast.error(e instanceof Error ? e.message : "Could not load orders");
        if (!append) setRows([]);
      } finally {
        if (isCurrent(token)) setLoadingMore(false);
      }
    },
    [list, params, begin, isCurrent],
  );

  useEffect(() => {
    setRows(null);
    void load(0, false);
  }, [load]);

  // Live order feed — same flag and coalescing window as the desktop list, so
  // both surfaces behave identically when `admin_realtime_orders` is on.
  useEffect(() => {
    if (!realtimeEnabled) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channel = supabase
      .channel("admin-mobile-orders-feed")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void load(0, false), 800);
      })
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [realtimeEnabled, load]);

  // Facets are shared with Products and rarely change — cache them so the
  // filter drawer never refetches on every mount.
  const facetsQ = useQuery({
    queryKey: ["admin-mobile-facets"],
    queryFn: () => facetsFn() as any,
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
  });
  const facets: { cities: string[]; couriers: string[] } | null = facetsQ.data
    ? { cities: facetsQ.data.cities ?? [], couriers: facetsQ.data.couriers ?? [] }
    : null;

  useEffect(() => {
    if (query.trim().length > 1) remember(query);
    // `remember` is stable enough for this effect's purpose (recent-search log).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  async function setStatus(id: string, status: (typeof STATUSES)[number]) {
    // Optimistic: flip the card immediately, roll back on failure.
    const prev = rows;
    haptic(8);
    setRows((r) => (r ? r.map((o) => (o.id === id ? { ...o, status } : o)) : r));
    try {
      await updateStatus({ data: { id, status } });
      toast.success(`Marked ${status}`);
    } catch (e) {
      setRows(prev ?? null);
      toast.error(e instanceof Error ? e.message : "Update failed");
    }
  }

  async function copyPhone(phone: string) {
    try {
      await navigator.clipboard.writeText(phone);
      toast.success("Phone copied");
    } catch {
      toast.error("Could not copy");
    }
  }

  async function shareOrder(o: any) {
    const text = `${o.order_number} · ${o.customer_name} · ${formatBDT(o.total_bdt)}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: o.order_number, text });
        return;
      } catch {
        /* user dismissed */
      }
    }
    void copyPhone(text);
  }

  const chips = useMemo(
    () =>
      (Object.keys(filters) as (keyof Filters)[])
        .filter((k) => filters[k] !== "" && filters[k] !== "all")
        .map((k) => ({
          key: k,
          label: `${FILTER_LABELS[k]}: ${filters[k]}`,
          onClear: () => setFilters((f) => ({ ...f, [k]: CLEARED_FILTERS[k] })),
        })),
    [filters],
  );

  const sticky = (
    <div className="space-y-2">
      <MSearch
        label="Search orders"
        value={rawQuery}
        onChange={setRawQuery}
        onSubmitTerm={remember}
        suggestions={recent}
        placeholder="Order #, name, phone, email"
      />
      <div className="flex items-center gap-2">
        <MButton
          onClick={() => {
            setDraft(filters);
            setFilterOpen(true);
          }}
          className="flex-1"
        >
          <Filter size={14} aria-hidden />
          Filters
          {activeFilterCount > 0 && <span className="tabular-nums">{activeFilterCount}</span>}
        </MButton>
        <MButton onClick={() => setSortOpen(true)} aria-label="Sort orders">
          <ArrowUpDown size={14} aria-hidden />
          Sort
        </MButton>
        <MButton
          onClick={() => {
            haptic(6);
            void load(0, false);
          }}
          disabled={!online}
          aria-label="Refresh orders"
        >
          <RefreshCw size={14} aria-hidden />
        </MButton>
      </div>
      {config.sticky_filters && (
        <MSegmented
          ariaLabel="Order channel"
          value={channel}
          onChange={setChannel}
          options={[
            { value: "all", label: "All" },
            { value: "online", label: "Account" },
            { value: "guest", label: "Guest" },
          ]}
        />
      )}
      <MActiveFilters chips={chips} onClearAll={() => setFilters(CLEARED_FILTERS)} />
    </div>
  );

  return (
    <MobileAdminShell
      title="Orders"
      eyebrow={rows ? `${total} total` : "Sales"}
      activeNav="orders"
      config={config}
      sticky={sticky}
      onRefresh={() => load(0, false)}
      actions={<MobileCreateMenu module="orders" />}
      fab={canWrite ? { to: "/admin/orders/new", label: "Manual order" } : undefined}
    >
      <MOfflineNotice online={online} />
      {rows === null ? (
        <MCardSkeleton />
      ) : rows.length === 0 ? (
        <MEmpty
          title="No orders match these filters"
          hint={
            activeFilterCount > 0 || query
              ? "Try clearing the search or filters to widen the results."
              : "New orders will appear here as soon as they come in."
          }
          actionLabel={activeFilterCount > 0 || query ? "Clear filters" : undefined}
          onAction={
            activeFilterCount > 0 || query
              ? () => {
                  setRawQuery("");
                  setFilters(CLEARED_FILTERS);
                }
              : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((o) => (
            <li
              key={o.id}
              className={`rounded-[var(--radius-lg)] border border-border/70 bg-card shadow-[var(--shadow-soft-sm)] ${LIST_ITEM_CV} ${cardPad(config.card_density)}`}
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground"
                >
                  {initials(o.customer_name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <Link
                      to="/admin/orders/$id"
                      params={{ id: o.id }}
                      className="truncate text-sm font-semibold tracking-wide underline-offset-4 hover:underline"
                    >
                      {o.order_number}
                    </Link>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">
                      {formatBDT(o.total_bdt)}
                    </span>
                  </div>
                  <p className="truncate text-sm">{o.customer_name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {o.phone}
                    {o.city ? ` · ${o.city}` : o.area === "dhaka" ? " · Dhaka" : " · Outside"}
                  </p>
                  <p className="mt-1 truncate text-xs text-muted-foreground">
                    {o.line_count} item{o.line_count === 1 ? "" : "s"} · {o.item_count} qty ·{" "}
                    {new Date(o.created_at).toLocaleString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                <MBadge tone={statusTone(o.status)} style={config.badge_style}>
                  {o.status}
                </MBadge>
                <MBadge
                  tone={
                    o.payment_status === "verified" || o.payment_status === "paid"
                      ? "strong"
                      : "muted"
                  }
                  style={config.badge_style}
                >
                  {o.payment_status ?? "pending"}
                </MBadge>
                <MBadge tone="muted" style={config.badge_style}>
                  {(o.payment_method || "cod").toUpperCase()}
                </MBadge>
                {o.pathao_consignment_id && (
                  <MBadge tone="neutral" style={config.badge_style}>
                    <Truck size={10} aria-hidden /> {o.pathao_status || "sent"}
                  </MBadge>
                )}
                {o.has_notes && (
                  <MBadge tone="muted" style={config.badge_style}>
                    <StickyNote size={10} aria-hidden /> Notes
                  </MBadge>
                )}
                {o.status === "pending" && (
                  <MBadge tone="neutral" style={config.badge_style}>
                    Needs action
                  </MBadge>
                )}
              </div>

              <div className="mt-3 grid grid-cols-4 gap-2 border-t border-border/60 pt-3">
                <a
                  href={`tel:${o.phone}`}
                  aria-label={`Call ${o.customer_name}`}
                  className="grid min-h-11 place-items-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Phone size={16} aria-hidden />
                </a>
                <button
                  onClick={() => copyPhone(o.phone ?? "")}
                  aria-label="Copy phone number"
                  className="grid min-h-11 place-items-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Copy size={16} aria-hidden />
                </button>
                <Link
                  to="/admin/orders/$id/invoice"
                  params={{ id: o.id }}
                  search={{ kind: "invoice" } as never}
                  aria-label="Print invoice"
                  className="grid min-h-11 place-items-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Printer size={16} aria-hidden />
                </Link>
                <button
                  onClick={() => shareOrder(o)}
                  aria-label="Share order"
                  className="grid min-h-11 place-items-center rounded-full border border-border/70 bg-card text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Share2 size={16} aria-hidden />
                </button>
              </div>

              {canWrite && (
                <button
                  onClick={() => setSheetOrder(o)}
                  className="mt-2 min-h-11 w-full rounded-full border border-border/70 bg-card text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  Update status
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {rows !== null && (
        <MInfiniteSentinel
          disabled={!hasMore || loadingMore}
          onHit={() => void load(cursor, true)}
        />
      )}
      {loadingMore && <MCardSkeleton rows={2} />}

      {/* Status quick-action sheet */}
      <MSheet
        open={!!sheetOrder}
        onClose={() => setSheetOrder(null)}
        title={sheetOrder ? `${sheetOrder.order_number}` : "Order"}
        animate={config.animations}
      >
        <div className="space-y-2">
          {STATUSES.map((s) => (
            <MButton
              key={s}
              variant={sheetOrder?.status === s ? "solid" : "ghost"}
              className="w-full"
              onClick={() => {
                const id = sheetOrder?.id;
                setSheetOrder(null);
                if (id) void setStatus(id, s);
              }}
            >
              {s}
            </MButton>
          ))}
          {sheetOrder && (
            <Link
              to="/admin/orders/$id"
              params={{ id: sheetOrder.id }}
              className="mt-2 flex min-h-11 items-center justify-center rounded-full bg-foreground text-[11px] font-medium text-background shadow-[var(--shadow-soft-sm)]"
            >
              Open full order
            </Link>
          )}
        </div>
      </MSheet>

      {/* Sort sheet */}
      <MSheet
        open={sortOpen}
        onClose={() => setSortOpen(false)}
        title="Sort"
        animate={config.animations}
      >
        <div className="space-y-2">
          {[
            { v: "newest", l: "Newest first" },
            { v: "oldest", l: "Oldest first" },
            { v: "amount_desc", l: "Highest amount" },
            { v: "amount_asc", l: "Lowest amount" },
          ].map((o) => (
            <MButton
              key={o.v}
              variant={sort === o.v ? "solid" : "ghost"}
              className="w-full"
              onClick={() => {
                setSort(o.v as typeof sort);
                setSortOpen(false);
              }}
            >
              {o.l}
            </MButton>
          ))}
        </div>
      </MSheet>

      {/* Filter drawer */}
      <MSheet
        open={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Filters"
        animate={config.animations}
        footer={
          <div className="flex gap-2">
            <MButton
              className="flex-1"
              onClick={() => {
                const cleared: Filters = {
                  status: "all",
                  payment_status: "all",
                  courier: "all",
                  city: "all",
                  date_from: "",
                  date_to: "",
                  min_amount: "",
                  max_amount: "",
                };
                setDraft(cleared);
                setFilters(cleared);
                setFilterOpen(false);
              }}
            >
              Clear all
            </MButton>
            <MButton
              variant="solid"
              className="flex-1"
              onClick={() => {
                setFilters(draft);
                setFilterOpen(false);
              }}
            >
              Apply
            </MButton>
          </div>
        }
      >
        <div className="space-y-4">
          <MField label="Order status">
            <MSelect
              value={draft.status}
              onChange={(v) => setDraft({ ...draft, status: v })}
              options={[
                { value: "all", label: "All statuses" },
                ...STATUSES.map((s) => ({ value: s, label: s })),
              ]}
            />
          </MField>
          <MField label="Payment">
            <MSelect
              value={draft.payment_status}
              onChange={(v) => setDraft({ ...draft, payment_status: v })}
              options={[
                { value: "all", label: "All payments" },
                { value: "pending", label: "pending" },
                { value: "verified", label: "verified" },
                { value: "rejected", label: "rejected" },
                { value: "refunded", label: "refunded" },
              ]}
            />
          </MField>
          <MField label="Courier">
            <MSelect
              value={draft.courier}
              onChange={(v) => setDraft({ ...draft, courier: v })}
              options={[
                { value: "all", label: "Any courier" },
                ...(facets?.couriers ?? []).map((c) => ({ value: c, label: c })),
              ]}
            />
          </MField>
          <MField label="City">
            <MSelect
              value={draft.city}
              onChange={(v) => setDraft({ ...draft, city: v })}
              options={[
                { value: "all", label: "Any city" },
                ...(facets?.cities ?? []).map((c) => ({ value: c, label: c })),
              ]}
            />
          </MField>
          <div className="grid grid-cols-2 gap-3">
            <MField label="From">
              <MInput
                type="date"
                value={draft.date_from}
                onChange={(e) => setDraft({ ...draft, date_from: e.target.value })}
              />
            </MField>
            <MField label="To">
              <MInput
                type="date"
                value={draft.date_to}
                onChange={(e) => setDraft({ ...draft, date_to: e.target.value })}
              />
            </MField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <MField label="Min amount">
              <MInput
                type="number"
                inputMode="numeric"
                value={draft.min_amount}
                onChange={(e) => setDraft({ ...draft, min_amount: e.target.value })}
              />
            </MField>
            <MField label="Max amount">
              <MInput
                type="number"
                inputMode="numeric"
                value={draft.max_amount}
                onChange={(e) => setDraft({ ...draft, max_amount: e.target.value })}
              />
            </MField>
          </div>
        </div>
      </MSheet>
    </MobileAdminShell>
  );
}
