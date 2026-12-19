/**
 * One order's full detail: items, customer, address, payment, courier dispatch, status changes.
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 */
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AdminShell } from "@/components/admin-shell";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { AdminConfirmDialog } from "@/components/patterns/admin";
import { AdminSegmentedGroup, adminSegmentClass } from "@/components/patterns/admin/AdminSegmented";

import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { PathaoOrderPanel } from "@/components/pathao-order-panel";
import { PathaoReliabilityLookup } from "@/components/pathao-reliability-lookup";
import { SteadfastOrderPanel } from "@/components/steadfast-order-panel";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { useCan } from "@/hooks/use-admin-caps";
import { adminGetOrder, adminUpdateOrder, adminDeleteOrder } from "@/lib/admin.functions";
import { OrderAmendmentModal } from "@/components/admin/order-amendment-modal";
import { ManualShipmentPanel } from "@/components/admin/manual-shipment-panel";

import { removeCustomDesignBackground, getCustomDesignSignedUrl } from "@/lib/removebg.functions";
import { formatBDT } from "@/lib/format";
import { supabase } from "@/integrations/supabase/client";
import { adminSettingsQueryOptions, DEFAULT_SETTINGS } from "@/lib/settings";
import { formatOrderForWhatsapp, whatsappShareUrl } from "@/lib/whatsapp";
import {
  ArrowLeft,
  Copy,
  Printer,
  Phone,
  Mail,
  Trash2,
  Download,
  ExternalLink,
  MessageCircle,
  Wand2,
  Package,
  CreditCard,
  Truck,
  Clock,
  Check,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Hourglass,
  BadgeCheck,
  MapPin,
  Globe,
  Monitor,
  ShieldAlert,
  Pencil,
} from "lucide-react";

type StatusMeta = {
  icon: React.ComponentType<{ size?: number; className?: string }>;
  tone: "solid" | "outline" | "muted" | "danger";
  label: string;
};

const ORDER_STATUS_META: Record<string, StatusMeta> = {
  pending: { icon: Hourglass, tone: "outline", label: "Pending" },
  confirmed: { icon: CheckCircle2, tone: "outline", label: "Confirmed" },
  shipped: { icon: Truck, tone: "solid", label: "Shipped" },
  delivered: { icon: BadgeCheck, tone: "solid", label: "Delivered" },
  cancelled: { icon: XCircle, tone: "danger", label: "Cancelled" },
};

const PAYMENT_STATUS_META: Record<string, StatusMeta> = {
  pending: { icon: Hourglass, tone: "outline", label: "Pending" },
  verified: { icon: BadgeCheck, tone: "solid", label: "Verified" },
  rejected: { icon: XCircle, tone: "danger", label: "Rejected" },
  refunded: { icon: RotateCcw, tone: "muted", label: "Refunded" },
};

const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered", "cancelled"] as const;
const PAYMENT_STATUSES = ["pending", "verified", "rejected", "refunded"] as const;

export const Route = createFileRoute("/_authenticated/admin/orders/$id/")({
  head: () => ({
    meta: [{ title: "Order Details — Admin | ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: OrderDetailsPage,
  errorComponent: adminErrorComponent("order"),
  notFoundComponent: AdminNotFound,
});

function OrderDetailsPage() {
  const { id } = Route.useParams();
  const get = useServerFn(adminGetOrder);
  const update = useServerFn(adminUpdateOrder);
  const del = useServerFn(adminDeleteOrder);
  const navigate = useNavigate();
  const settings = useQuery(adminSettingsQueryOptions).data ?? DEFAULT_SETTINGS;
  const pathaoDispatchEnabled = useFeatureFlag("admin_pathao_dispatch").enabled;
  const steadfastEnabled = useFeatureFlag("steadfast_courier").enabled;
  const canAmendOrders = useCan("orders", "write");

  const [order, setOrder] = useState<any | null>(null);
  const [internalNotes, setInternalNotes] = useState("");
  const [txn, setTxn] = useState("");
  const [busy, setBusy] = useState(false);
  const [amendOpen, setAmendOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const notesDirty = order != null && internalNotes !== (order.internal_notes ?? "");
  const txnDirty = order != null && txn !== (order.transaction_number ?? "");
  useUnsavedChanges(notesDirty || txnDirty);

  function refresh() {
    get({ data: { id } })
      .then((o) => {
        setOrder(o);
        setInternalNotes(o?.internal_notes ?? "");
        setTxn(o?.transaction_number ?? "");
      })
      .catch((e) => toast.error(e.message));
  }
  useEffect(() => {
    let cancelled = false;
    get({ data: { id } })
      .then((o) => {
        if (cancelled) return;
        setOrder(o);
        setInternalNotes(o?.internal_notes ?? "");
        setTxn(o?.transaction_number ?? "");
      })
      .catch((e) => {
        if (!cancelled) toast.error(e.message);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function save(patch: any, success = "Updated") {
    setBusy(true);
    try {
      await update({ data: { id, ...patch } });
      toast.success(success);
      refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  function copyText(text: string, label: string) {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  }

  function copyAddress() {
    if (!order) return;
    const text = [
      order.customer_name,
      order.phone,
      order.address,
      order.district,
      order.postal_code,
    ]
      .filter(Boolean)
      .join("\n");
    copyText(text, "Address");
  }

  async function sendToWhatsapp() {
    if (!order) return;
    const text = formatOrderForWhatsapp(order);
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Order details copied — WhatsApp opening");
    } catch {
      toast.message("WhatsApp opening — paste the details if needed");
    }
    const url = whatsappShareUrl(settings.socials?.whatsapp, text);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  const itemCount = useMemo(
    () => (order?.order_items ?? []).reduce((n: number, it: any) => n + (it.qty ?? 0), 0),
    [order],
  );

  if (!order) {
    return (
      <AdminShell>
        <div className="space-y-4">
          <div className="h-8 w-40 animate-pulse bg-neutral-100" />
          <div className="h-24 w-full animate-pulse bg-neutral-100" />
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="h-64 animate-pulse bg-neutral-100 lg:col-span-2" />
            <div className="h-64 animate-pulse bg-neutral-100" />
          </div>
        </div>
      </AdminShell>
    );
  }

  const remaining =
    order.payment_status === "verified" || order.payment_method === "cod"
      ? 0
      : order.payment_status === "pending"
        ? order.total_bdt
        : 0;

  const created = new Date(order.created_at);

  return (
    <AdminShell>
      <div className="mx-auto w-full max-w-7xl min-w-0">
        {/* Sticky action bar */}
        <div className="sticky top-0 z-20 border border-border bg-background/95 p-3 backdrop-blur print:hidden sm:p-4">
          <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <Link
              to="/admin/orders"
              className="inline-flex min-w-0 items-center gap-2 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft size={14} className="shrink-0" />
              <span className="hidden sm:inline">Back to orders</span>
              <span className="sm:hidden">Back</span>
            </Link>
            <div className="grid grid-cols-5 gap-1 sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:gap-1.5">
              <ActionBtn onClick={copyAddress} icon={<Copy size={12} />} label="Copy address" />
              <ActionBtn
                onClick={sendToWhatsapp}
                icon={<MessageCircle size={12} />}
                label="WhatsApp"
                primary
              />
              <Link
                to="/admin/orders/$id/invoice"
                params={{ id }}
                search={{
                  kind: "invoice",
                  combo: false,
                  paper: "",
                  notes: false,
                  autoprint: true,
                }}
                target="_blank"
                rel="noopener"
                aria-label="Print invoice"
                className="inline-flex h-10 min-w-0 items-center justify-center gap-2 border border-border px-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 sm:h-9 sm:px-3"
              >
                <Printer size={12} />
                <span className="hidden sm:inline">Invoice</span>
              </Link>
              <Link
                to="/admin/orders/$id/invoice"
                params={{ id }}
                search={{
                  kind: "packing_slip",
                  combo: false,
                  paper: "",
                  notes: true,
                  autoprint: true,
                }}
                target="_blank"
                rel="noopener"
                aria-label="Print packing slip"
                className="inline-flex h-10 min-w-0 items-center justify-center gap-2 border border-border px-2 text-xs uppercase tracking-[0.15em] hover:bg-neutral-100 sm:h-9 sm:px-3"
              >
                <Package size={12} />
                <span className="hidden sm:inline">Slip</span>
              </Link>
              <button
                onClick={() => setDeleteConfirmOpen(true)}
                aria-label="Delete order"
                className="inline-flex h-10 min-w-0 items-center justify-center gap-2 border border-border px-2 text-xs uppercase tracking-[0.15em] text-muted-foreground hover:border-foreground hover:bg-neutral-100 hover:text-foreground sm:h-9 sm:px-3"
              >
                <Trash2 size={12} />
                <span className="hidden sm:inline">Delete</span>
              </button>
            </div>
          </div>
        </div>

        {/* Order header */}
        <section className="mt-6 min-w-0 border border-border bg-white p-4 sm:p-6">
          <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.3em] text-muted-foreground">Order</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h1 className="min-w-0 break-words font-poppins text-2xl font-medium tracking-tight sm:text-3xl">
                  {order.order_number}
                </h1>
                <button
                  onClick={() => copyText(order.order_number, "Order number")}
                  aria-label="Copy order number"
                  className="inline-flex h-7 w-7 items-center justify-center border border-border text-muted-foreground hover:border-foreground hover:text-foreground"
                >
                  <Copy size={12} />
                </button>
              </div>
              <p className="mt-2 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <Clock size={12} className="shrink-0" />
                <span className="min-w-0 break-words">
                  {created.toLocaleString("en-BD", {
                    weekday: "short",
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </p>
            </div>
            <div className="flex min-w-0 flex-wrap items-center justify-start gap-2 sm:justify-end">
              <StatusBadge label={order.status} kind="order" />
              <StatusBadge label={order.payment_status ?? "pending"} kind="payment" />
            </div>
          </div>

          {/* KPI strip */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi icon={<Package size={14} />} label="Items" value={String(itemCount)} />
            <Kpi
              icon={<CreditCard size={14} />}
              label="Total"
              value={formatBDT(order.total_bdt)}
              emphasize
            />
            <Kpi
              icon={<CreditCard size={14} />}
              label="Method"
              value={(order.payment_method || "cod").toUpperCase()}
            />
            <Kpi
              icon={<Truck size={14} />}
              label="Area"
              value={order.area === "dhaka" ? "Inside Dhaka" : "Outside Dhaka"}
            />
          </div>
        </section>

        <div className="mt-6 grid min-w-0 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
          {/* MAIN */}
          <div className="min-w-0 space-y-6">
            {/* Items */}
            <Card>
              <CardHeader
                title="Items"
                accessory={
                  <div className="flex items-center gap-3">
                    <span className="hidden text-[11px] tabular-nums text-muted-foreground sm:inline">
                      {itemCount} unit{itemCount === 1 ? "" : "s"} ·{" "}
                      {order.order_items?.length ?? 0} line
                      {(order.order_items?.length ?? 0) === 1 ? "" : "s"}
                    </span>
                    {canAmendOrders && (
                      <button
                        type="button"
                        onClick={() => setAmendOpen(true)}
                        disabled={
                          ["cancelled", "delivered"].includes(order.status) ||
                          order.payment_status === "refunded"
                        }
                        className="inline-flex h-9 items-center gap-2 border border-foreground px-3 text-[10px] font-medium uppercase tracking-[0.14em] hover:bg-foreground hover:text-background disabled:cursor-not-allowed disabled:opacity-40"
                        title="Delivered, cancelled, and refunded orders cannot be amended"
                      >
                        <Pencil size={12} /> Amend order
                      </button>
                    )}
                  </div>
                }
              />
              <ul className="divide-y divide-border">
                {(order.order_items ?? []).map((it: any) => (
                  <li
                    key={it.id}
                    className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-3 p-3 sm:gap-4 sm:p-4"
                  >
                    <div className="relative flex h-20 w-16 flex-shrink-0 items-center justify-center overflow-hidden bg-neutral-100 sm:h-24 sm:w-20">
                      {it.image_snapshot ? (
                        <img
                          src={it.image_snapshot}
                          alt=""
                          loading="lazy"
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <Package size={20} className="text-muted-foreground" />
                      )}
                      <span className="absolute right-1 top-1 min-w-[22px] bg-foreground px-1.5 py-0.5 text-center text-[10px] font-medium tabular-nums text-background">
                        ×{it.qty}
                      </span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="grid min-w-0 gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-3">
                        <p className="min-w-0 flex-1 text-sm font-medium">
                          {it.product_id ? (
                            <Link
                              to="/admin/products/$id"
                              params={{ id: it.product_id }}
                              className="hover:underline"
                            >
                              {it.name_snapshot}
                            </Link>
                          ) : (
                            it.name_snapshot
                          )}
                        </p>
                        <p className="text-left text-sm font-medium tabular-nums sm:shrink-0 sm:whitespace-nowrap sm:text-right">
                          {formatBDT(it.price_snapshot * it.qty)}
                        </p>
                      </div>
                      <p className="mt-1 flex min-w-0 flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        <span className="min-w-0 break-words">Size {it.size_snapshot}</span>
                        {it.color_snapshot && (
                          <span className="min-w-0 break-words">· {it.color_snapshot}</span>
                        )}
                        {it.sku_snapshot && (
                          <span className="min-w-0 break-all font-mono">· {it.sku_snapshot}</span>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                        {formatBDT(it.price_snapshot)} × {it.qty}
                      </p>
                      {(it.custom_design_url || it.custom_design_file_path) && (
                        <CustomDesignLink
                          url={it.custom_design_url}
                          filePath={it.custom_design_file_path}
                          nobgPath={it.custom_design_nobg_path}
                          itemId={it.id}
                          onProcessed={refresh}
                        />
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>

            {/* Financial */}
            <Card>
              <CardHeader title="Financial summary" />
              <dl className="space-y-2 p-4 text-sm sm:p-5">
                <Row label="Subtotal" value={formatBDT(order.subtotal_bdt)} />
                {order.discount_bdt > 0 && (
                  <Row
                    label={`Discount${order.promo_snapshot?.code ? ` (${order.promo_snapshot.code})` : ""}`}
                    value={`−${formatBDT(order.discount_bdt)}`}
                  />
                )}
                <Row label="Delivery" value={formatBDT(order.delivery_fee_bdt)} />
                <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-t border-border pt-3 text-base font-medium">
                  <dt>Total</dt>
                  <dd className="tabular-nums">{formatBDT(order.total_bdt)}</dd>
                </div>
                {remaining > 0 && (
                  <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border border-foreground bg-neutral-50 p-2.5 text-sm">
                    <dt className="uppercase tracking-[0.12em]">Remaining due</dt>
                    <dd className="shrink-0 font-medium tabular-nums">{formatBDT(remaining)}</dd>
                  </div>
                )}
              </dl>
            </Card>

            {/* Notes */}
            <Card>
              <CardHeader title="Internal notes" />
              <div className="p-4 sm:p-5">
                <textarea
                  value={internalNotes}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "s") {
                      e.preventDefault();
                      if (notesDirty && !busy)
                        save({ internal_notes: internalNotes }, "Notes saved");
                    }
                  }}
                  rows={4}
                  maxLength={4000}
                  className="w-full border border-border bg-white p-3 text-sm focus:border-foreground focus:outline-none"
                  placeholder="Notes visible only to admins…"
                />
                <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <span className="flex items-center gap-2 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                    <span>{internalNotes.length}/4000</span>
                    {notesDirty && (
                      <span className="inline-flex items-center gap-1 border border-foreground bg-neutral-50 px-1.5 py-0.5 text-[9px] tracking-[0.18em] text-foreground">
                        <span className="h-1 w-1 animate-pulse bg-foreground" />
                        Unsaved
                      </span>
                    )}
                  </span>
                  <button
                    onClick={() => save({ internal_notes: internalNotes }, "Notes saved")}
                    disabled={busy || !notesDirty}
                    className="btn-elenorm px-4 py-2.5 text-xs disabled:opacity-50"
                  >
                    {notesDirty ? "Save notes" : "Saved"}
                  </button>
                </div>
                {order.customer_notes && (
                  <div className="mt-5 border-t border-border pt-4">
                    <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                      Customer note
                    </p>
                    <p className="mt-2 border-l-2 border-foreground bg-neutral-50 p-3 text-sm italic">
                      {order.customer_notes}
                    </p>
                  </div>
                )}
              </div>
            </Card>

            {/* History */}
            {order.customer_history?.length > 0 && (
              <Card>
                <CardHeader
                  title="Customer purchase history"
                  accessory={
                    <span className="text-[11px] text-muted-foreground">
                      {order.customer_history.length} order
                      {order.customer_history.length === 1 ? "" : "s"}
                    </span>
                  }
                />
                <ul className="divide-y divide-border">
                  {order.customer_history.map((h: any) => (
                    <li
                      key={h.id}
                      className="grid min-w-0 gap-1 px-4 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <Link
                          to="/admin/orders/$id"
                          params={{ id: h.id }}
                          className="block truncate font-medium hover:underline"
                        >
                          {h.order_number}
                        </Link>
                        <p className="mt-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                          {h.status}
                          <span className="hidden sm:inline">
                            {" · "}
                            {new Date(h.created_at).toLocaleDateString("en-BD")}
                          </span>
                        </p>
                      </div>
                      <span className="font-medium tabular-nums sm:shrink-0 sm:whitespace-nowrap sm:text-right">
                        {formatBDT(h.total_bdt)}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>

          {/* SIDEBAR */}
          <aside className="min-w-0 space-y-6 lg:sticky lg:top-24 lg:self-start">
            {/* Order status */}
            <Card>
              <CardHeader title="Order status" />
              <div className="p-4">
                <SegmentedStatus
                  value={order.status}
                  options={ORDER_STATUSES}
                  meta={ORDER_STATUS_META}
                  disabled={busy}
                  onChange={(v) => save({ status: v }, "Status updated")}
                />
              </div>
            </Card>

            {/* Customer */}
            <Card>
              <CardHeader title="Customer" />
              <div className="min-w-0 space-y-3 p-4 text-sm sm:p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium truncate">{order.customer_name}</p>
                    <Link
                      to="/admin/customers"
                      className="shrink-0 text-[10px] uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground hover:underline"
                    >
                      CRM →
                    </Link>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {order.email && (
                      <div className="flex min-w-0 items-center gap-2">
                        <a
                          href={`mailto:${order.email}`}
                          className="inline-flex min-w-0 flex-1 items-center gap-2 truncate text-muted-foreground hover:text-foreground"
                        >
                          <Mail size={12} className="shrink-0" />
                          <span className="truncate">{order.email}</span>
                        </a>
                        <button
                          onClick={() => copyText(order.email, "Email")}
                          aria-label="Copy email"
                          className="inline-flex h-7 w-7 items-center justify-center border border-border text-muted-foreground hover:border-foreground hover:text-foreground"
                        >
                          <Copy size={11} />
                        </button>
                      </div>
                    )}
                    <div className="flex min-w-0 items-center gap-2">
                      <a
                        href={`tel:${order.phone}`}
                        className="inline-flex min-w-0 flex-1 items-center gap-2 truncate text-muted-foreground hover:text-foreground"
                      >
                        <Phone size={12} className="shrink-0" />
                        <span className="truncate">{order.phone}</span>
                      </a>
                      <button
                        onClick={() => copyText(order.phone, "Phone")}
                        aria-label="Copy phone"
                        className="inline-flex h-7 w-7 items-center justify-center border border-border text-muted-foreground hover:border-foreground hover:text-foreground"
                      >
                        <Copy size={11} />
                      </button>
                    </div>
                  </div>
                </div>
                <div className="border-t border-border pt-3">
                  <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    Shipping address
                  </p>
                  <p className="mt-2 whitespace-pre-line break-words text-sm">{order.address}</p>
                  <p className="mt-1.5 break-words text-xs text-muted-foreground">
                    {order.area === "dhaka" ? "Inside Dhaka" : "Outside Dhaka"}
                    {order.district ? ` · ${order.district}` : ""}
                    {order.postal_code ? ` · ${order.postal_code}` : ""}
                  </p>
                </div>
              </div>
            </Card>

            {/* Customer verification (admin-only: IP, estimated location, device) */}
            {(order.ip_address || order.country || order.city || order.user_agent) && (
              <Card>
                <CardHeader
                  title="Verification"
                  accessory={
                    <span className="inline-flex items-center gap-1 text-[9px] uppercase tracking-[0.18em] text-muted-foreground">
                      <ShieldAlert size={11} /> Admin only
                    </span>
                  }
                />
                <div className="min-w-0 space-y-3 p-4 text-sm sm:p-5">
                  {order.ip_address && (
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                      <div className="flex min-w-0 items-center gap-2 text-muted-foreground">
                        <Globe size={12} className="shrink-0" />
                        <span className="truncate font-mono text-xs text-foreground">
                          {order.ip_address}
                        </span>
                      </div>
                      <button
                        onClick={() => copyText(order.ip_address, "IP address")}
                        aria-label="Copy IP address"
                        className="inline-flex h-7 w-7 items-center justify-center border border-border text-muted-foreground hover:border-foreground hover:text-foreground"
                      >
                        <Copy size={11} />
                      </button>
                    </div>
                  )}
                  {(order.city || order.region || order.country || order.timezone) && (
                    <div className="flex min-w-0 items-start gap-2">
                      <MapPin size={12} className="mt-0.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm">
                          {[order.city, order.region, order.country].filter(Boolean).join(", ") ||
                            "Unknown location"}
                        </p>
                        {order.timezone && (
                          <p className="mt-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                            {order.timezone}
                          </p>
                        )}
                        <p className="mt-1 text-[10px] italic text-muted-foreground">
                          Estimated from IP — for verification only.
                        </p>
                      </div>
                    </div>
                  )}
                  {(order.browser || order.os || order.device_type) && (
                    <div className="flex min-w-0 items-start gap-2 border-t border-border pt-3">
                      <Monitor size={12} className="mt-0.5 shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm">
                          {[order.browser, order.os, order.device_type].filter(Boolean).join(" · ")}
                        </p>
                        {order.user_agent && (
                          <p
                            className="mt-1 break-all font-mono text-[10px] leading-relaxed text-muted-foreground"
                            title={order.user_agent}
                          >
                            {order.user_agent}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                  {order.country && order.pathao_city_name && (
                    <div className="border-t border-border pt-3 text-[11px] text-muted-foreground">
                      {order.country.toUpperCase() === "BD" ? (
                        <span className="inline-flex items-center gap-1 text-foreground">
                          <Check size={11} /> IP country matches Bangladesh delivery
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-foreground">
                          <ShieldAlert size={11} /> IP country ({order.country}) differs from BD
                          delivery — verify before dispatch
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            )}

            {/* Reliability */}
            <Card>
              <CardHeader title="Customer reliability" />
              <div className="min-w-0 space-y-3 p-4 sm:p-5">
                <p className="text-xs text-muted-foreground">
                  Check this phone's lifetime delivery record on Pathao before dispatching COD.
                </p>
                <PathaoReliabilityLookup initialPhone={order.phone ?? ""} compact />
              </div>
            </Card>

            {/* Payment */}
            <Card>
              <CardHeader title="Payment" />
              <div className="min-w-0 space-y-4 p-4 text-sm sm:p-5">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border border-border p-3">
                  <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    Method
                  </span>
                  <span className="shrink-0 text-sm font-medium uppercase tracking-wide">
                    {order.payment_method || "cod"}
                  </span>
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    Payment status
                  </label>
                  <div className="mt-2">
                    <SegmentedStatus
                      value={order.payment_status ?? "pending"}
                      options={PAYMENT_STATUSES}
                      meta={PAYMENT_STATUS_META}
                      disabled={busy}
                      onChange={(v) => save({ payment_status: v }, "Payment status updated")}
                    />
                  </div>
                </div>
                <div>
                  <label className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                    <span>Transaction number</span>
                    {txnDirty && (
                      <span className="inline-flex items-center gap-1 border border-foreground bg-neutral-50 px-1.5 py-0.5 text-[9px] tracking-[0.18em] text-foreground">
                        <span className="h-1 w-1 animate-pulse bg-foreground" />
                        Unsaved
                      </span>
                    )}
                  </label>
                  <div className="mt-2 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <input
                      value={txn}
                      onChange={(e) => setTxn(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && txnDirty && !busy) {
                          e.preventDefault();
                          save({ transaction_number: txn || null }, "Transaction saved");
                        }
                      }}
                      maxLength={80}
                      className="min-w-0 border border-border bg-white p-2.5 text-sm focus:border-foreground focus:outline-none"
                      placeholder="—"
                    />
                    <button
                      onClick={() => save({ transaction_number: txn || null }, "Transaction saved")}
                      disabled={busy || !txnDirty}
                      className="inline-flex shrink-0 items-center justify-center gap-1 border border-foreground bg-foreground px-3 text-xs uppercase tracking-[0.12em] text-background hover:opacity-90 disabled:opacity-50"
                    >
                      <Check size={12} /> Save
                    </button>
                  </div>
                </div>
              </div>
            </Card>

            {((settings as any).shipping?.default_courier ?? "pathao") === "steadfast" ? (
              <>
                {steadfastEnabled && <SteadfastOrderPanel order={order} onChanged={refresh} />}
                {pathaoDispatchEnabled && <PathaoOrderPanel order={order} onChanged={refresh} />}
              </>
            ) : (
              <>
                {pathaoDispatchEnabled && <PathaoOrderPanel order={order} onChanged={refresh} />}
                {steadfastEnabled && <SteadfastOrderPanel order={order} onChanged={refresh} />}
              </>
            )}

            <ManualShipmentPanel order={order} onChanged={refresh} disabled={!canAmendOrders} />
          </aside>
        </div>
      </div>
      <OrderAmendmentModal
        open={amendOpen}
        order={order}
        onClose={() => setAmendOpen(false)}
        onSaved={refresh}
      />
      <AdminConfirmDialog
        open={deleteConfirmOpen}
        title={`Delete Order ${order?.order_number ?? ""}`}
        description={`Permanently delete order ${order?.order_number ?? ""}? This removes the order and all its items. This cannot be undone.`}
        confirmLabel="Delete Permanently"
        destructive
        busy={isDeleting}
        onConfirm={async () => {
          setIsDeleting(true);
          try {
            await del({ data: { id } });
            toast.success("Order deleted");
            navigate({ to: "/admin/orders" });
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Delete failed");
          } finally {
            setIsDeleting(false);
            setDeleteConfirmOpen(false);
          }
        }}
        onCancel={() => setDeleteConfirmOpen(false)}
      />
    </AdminShell>
  );
}

/* ============ UI atoms ============ */

function Card({ children }: { children: React.ReactNode }) {
  return (
    <section className="min-w-0 overflow-hidden border border-border bg-white">{children}</section>
  );
}

function CardHeader({ title, accessory }: { title: string; accessory?: React.ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border px-4 py-3 sm:px-5">
      <h2 className="min-w-0 truncate text-[11px] font-medium uppercase tracking-[0.16em] sm:tracking-[0.2em]">
        {title}
      </h2>
      {accessory && <div className="shrink-0">{accessory}</div>}
    </div>
  );
}

function Kpi({
  icon,
  label,
  value,
  emphasize,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  emphasize?: boolean;
}) {
  return (
    <div
      className={`flex h-full flex-col justify-start border bg-white p-3 sm:p-4 ${emphasize ? "border-foreground" : "border-border"}`}
    >
      <div className="flex min-w-0 items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-muted-foreground sm:tracking-[0.2em]">
        <span className="text-foreground/60">{icon}</span>
        <span className="min-w-0 truncate">{label}</span>
      </div>
      <p
        className={`mt-1.5 truncate font-medium tabular-nums ${emphasize ? "text-lg" : "text-sm"}`}
      >
        {value}
      </p>
    </div>
  );
}

function ActionBtn({
  onClick,
  icon,
  label,
  primary,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  primary?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className={`inline-flex h-10 min-w-0 items-center justify-center gap-2 px-2 text-xs uppercase tracking-[0.15em] sm:h-9 sm:px-3 ${
        primary
          ? "border border-foreground bg-foreground text-background hover:opacity-90"
          : "border border-border hover:bg-neutral-100"
      }`}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function SegmentedStatus<T extends string>({
  value,
  options,
  onChange,
  disabled,
  meta,
}: {
  value: T;
  options: readonly T[];
  onChange: (v: T) => void;
  disabled?: boolean;
  meta?: Record<string, StatusMeta>;
}) {
  const currentMeta = meta?.[value];
  const CurrentIcon = currentMeta?.icon;
  const currentLabel = currentMeta?.label ?? String(value);
  const tone = currentMeta?.tone ?? "outline";

  const headerToneClass =
    tone === "solid"
      ? "border-foreground bg-foreground text-background"
      : tone === "muted"
        ? "border-border bg-white text-muted-foreground"
        : "border-foreground bg-white text-foreground";

  const dotClass =
    tone === "solid" ? "bg-background" : tone === "muted" ? "bg-muted-foreground" : "bg-foreground";

  return (
    <div className="space-y-2">
      {/* Current status header */}
      <div
        className={`flex items-center gap-2.5 border px-3 py-2.5 ${headerToneClass}`}
        aria-live="polite"
      >
        <span className={`h-1.5 w-1.5 shrink-0 ${dotClass}`} />
        {CurrentIcon ? <CurrentIcon size={14} className="shrink-0" /> : null}
        <span className="truncate text-[11px] font-semibold uppercase tracking-[0.18em]">
          {currentLabel}
        </span>
      </div>

      {/* Segmented status switcher with concise readable labels */}
      <AdminSegmentedGroup role="radiogroup" ariaLabel="Status" columns={options.length}>
        {options.map((opt) => {
          const active = opt === value;
          const Icon = meta?.[opt]?.icon;
          const label = meta?.[opt]?.label ?? String(opt);
          return (
            <button
              key={opt}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={label}
              title={label}
              onClick={() => !active && onChange(opt)}
              disabled={disabled}
              className={`${adminSegmentClass(active, disabled)} w-full flex-col gap-0.5 px-1 py-1.5`}
            >
              {Icon ? <Icon size={13} className="shrink-0" aria-hidden="true" /> : null}
              <span className="max-w-full truncate text-[8.5px] font-medium uppercase leading-none tracking-[0.06em]">
                {label}
              </span>
            </button>
          );
        })}
      </AdminSegmentedGroup>
    </div>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)_auto] gap-3 ${muted ? "text-muted-foreground" : ""}`}
    >
      <dt className="min-w-0 break-words">{label}</dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}

function CustomDesignLink({
  url,
  filePath,
  nobgPath,
  itemId,
  onProcessed,
}: {
  url?: string | null;
  filePath?: string | null;
  nobgPath?: string | null;
  itemId: string;
  onProcessed: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [bgBusy, setBgBusy] = useState(false);
  const removeBg = useServerFn(removeCustomDesignBackground);
  const getSigned = useServerFn(getCustomDesignSignedUrl);
  async function openPath(path: string) {
    setBusy(true);
    try {
      // Route through the R2 StorageService — never touch Supabase Storage.
      const s = await getSigned({ data: { path } });
      if (!s?.url) throw new Error("Failed to sign URL");
      window.open(s.url, "_blank", "noopener,noreferrer");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not open design");
    } finally {
      setBusy(false);
    }
  }

  async function onRemoveBg() {
    if (!filePath) return;
    setBgBusy(true);
    try {
      const r = await removeBg({ data: { orderItemId: itemId } });
      toast.success("Background removed — ready to download");
      try {
        const s = await getSigned({ data: { path: r.path } });
        window.open(s.url, "_blank", "noopener,noreferrer");
      } catch {
        /* ignore */
      }
      onProcessed();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Background removal failed");
    } finally {
      setBgBusy(false);
    }
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-dashed border-border pt-2 text-xs">
      <span className="uppercase tracking-[0.15em] text-muted-foreground">Custom design:</span>
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 border border-border px-2 py-0.5 hover:bg-neutral-100"
        >
          <ExternalLink size={11} /> Link
        </a>
      )}
      {filePath && (
        <button
          onClick={() => openPath(filePath)}
          disabled={busy}
          className="inline-flex items-center gap-1 border border-border px-2 py-0.5 hover:bg-neutral-100 disabled:opacity-50"
        >
          <Download size={11} /> {busy ? "Opening…" : "Original"}
        </button>
      )}
      {filePath &&
        (nobgPath ? (
          <button
            onClick={() => openPath(nobgPath)}
            className="inline-flex items-center gap-1 border border-foreground bg-foreground px-2 py-0.5 text-background hover:opacity-90"
          >
            <Download size={11} /> No-bg PNG
          </button>
        ) : (
          <button
            onClick={onRemoveBg}
            disabled={bgBusy}
            className="inline-flex items-center gap-1 border border-border px-2 py-0.5 hover:bg-neutral-100 disabled:opacity-50"
          >
            <Wand2 size={11} /> {bgBusy ? "Removing…" : "Remove background"}
          </button>
        ))}
    </div>
  );
}

function StatusBadge({ label, kind }: { label: string; kind: "order" | "payment" }) {
  const meta = (kind === "order" ? ORDER_STATUS_META : PAYMENT_STATUS_META)[label] ?? {
    icon: Hourglass,
    tone: "outline" as const,
  };
  const Icon = meta.icon;
  const tone = meta.tone;
  const toneClass =
    tone === "solid"
      ? "border-foreground bg-foreground text-background"
      : tone === "danger"
        ? "border-foreground bg-white text-foreground"
        : tone === "muted"
          ? "border-dashed border-border bg-white text-muted-foreground"
          : "border-border bg-white text-foreground";
  return (
    <span
      className={`inline-flex max-w-full items-center gap-2 border px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.16em] sm:tracking-[0.2em] ${toneClass}`}
      aria-label={`${kind === "payment" ? "Payment" : "Order"} status: ${label}`}
    >
      <Icon size={12} className="shrink-0" aria-hidden />
      <span className="text-muted-foreground/70 sm:inline">
        <span className={tone === "solid" ? "text-background/70" : ""}>
          {kind === "payment" ? "Payment" : "Order"}
        </span>
      </span>
      <span className={`truncate ${tone === "danger" ? "line-through decoration-1" : ""}`}>
        {label}
      </span>
    </span>
  );
}
