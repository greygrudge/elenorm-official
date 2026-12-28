/**
 * Public order-tracking page. Guest enters order number + email/phone to see the status.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  HelpCircle,
  Package,
  PackageCheck,
  PhoneCall,
  Search,
  Truck,
  XCircle,
} from "lucide-react";
import { Header, Footer } from "@/components/site-chrome";
import { HairlineParcelTracker } from "@/components/hairline/figures";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { lookupOrder } from "@/lib/orders.functions";
import { getMyAccount } from "@/lib/account.functions";
import { formatBDT } from "@/lib/format";
import { supabase } from "@/integrations/supabase/client";
import { settingsQueryOptions } from "@/lib/settings";
import { normalizePolicies, type PoliciesSettings } from "@/lib/policies";
import { toast } from "sonner";

export const Route = createFileRoute("/track-order")({
  head: () => ({
    meta: [
      { title: "Track your order — ELENORM" },
      {
        name: "description",
        content:
          "Check the status of your ELENORM order using your order number and the email or phone used at checkout.",
      },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: TrackOrderPage,
});

function statusLabel(s?: string | null) {
  return (s ?? "pending").replace(/_/g, " ");
}

function stageIndex(status?: string | null): number {
  const s = (status || "").toLowerCase();
  if (["delivered", "completed"].includes(s)) return 3;
  if (["shipped", "in_transit", "dispatched", "out_for_delivery"].includes(s)) return 2;
  if (["confirmed", "processing", "packed", "ready_to_ship"].includes(s)) return 1;
  if (["cancelled", "canceled", "returned", "refunded"].includes(s)) return -1;
  return 0;
}

const STAGES: {
  label: string;
  hint: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}[] = [
  { label: "Placed", hint: "We've received your order", icon: CheckCircle2 },
  { label: "Confirmed", hint: "Confirmation call complete", icon: PhoneCall },
  { label: "Shipped", hint: "Handed to Pathao", icon: PackageCheck },
  { label: "Delivered", hint: "At your door", icon: Truck },
];

function etaHint(
  policies: PoliciesSettings,
  area?: string | null,
  idx?: number,
): string {
  const isDhaka = (area || "").toLowerCase() === "dhaka";
  if (idx === 3) return "Delivered";
  if (idx === -1) return "Order closed";
  if (idx === 2) {
    return isDhaka
      ? `Dhaka: ${policies.delivery.dhaka.etaText}`
      : `Outside Dhaka: ${policies.delivery.outside.etaText}`;
  }
  if (idx === 1) return policies.delivery.processingText;
  return isDhaka
    ? `Delivery in ${policies.delivery.dhaka.etaText}`
    : `Delivery in ${policies.delivery.outside.etaText}`;
}

function TrackOrderPage() {
  const settingsQ = useQuery(settingsQueryOptions);
  const policies = normalizePolicies(settingsQ.data?.policies);
  // Admin flag: `track_order_page` off → the public tracking form is withdrawn.
  const trackingEnabled = useFeatureFlag("track_order_page").enabled;
  const realtimeStatus = useFeatureFlag("order_status_realtime").enabled;
  const lookup = useServerFn(lookupOrder);
  const account = useServerFn(getMyAccount);
  const [orderNumber, setOrderNumber] = useState("");
  const [contact, setContact] = useState("");
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [filter, setFilter] = useState<"all" | "active" | "delivered">("all");
  const [q, setQ] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSignedIn(!!data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSignedIn(!!s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const myOrdersQ = useQuery({
    queryKey: ["track-order", "my-orders"],
    queryFn: () => account(),
    enabled: signedIn === true,
    refetchOnWindowFocus: true,
    // Live status polling is gated so ops can shed load without a deploy.
    refetchInterval: realtimeStatus ? 60_000 : false,
    staleTime: 30_000,
  });

  const mutation = useMutation({
    mutationFn: (input: { order_number: string; contact: string }) => lookup({ data: input }),
  });

  const result = mutation.data;

  const orders = useMemo(() => (myOrdersQ.data?.orders ?? []) as any[], [myOrdersQ.data?.orders]);
  const kpis = useMemo(() => {
    const total = orders.length;
    let inTransit = 0;
    let delivered = 0;
    for (const o of orders) {
      const idx = stageIndex(o.status);
      if (idx === 2) inTransit += 1;
      if (idx === 3) delivered += 1;
    }
    return { total, inTransit, delivered };
  }, [orders]);

  const visibleOrders = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return orders.filter((o) => {
      const idx = stageIndex(o.status);
      if (filter === "active" && (idx === 3 || idx === -1)) return false;
      if (filter === "delivered" && idx !== 3) return false;
      if (
        qq &&
        !String(o.order_number ?? "")
          .toLowerCase()
          .includes(qq)
      )
        return false;
      return true;
    });
  }, [orders, filter, q]);

  async function copyText(s: string, label = "Copied") {
    try {
      await navigator.clipboard.writeText(s);
      toast.success(label);
    } catch {
      toast.error("Couldn't copy");
    }
  }

  if (!trackingEnabled) {
    return (
      <div className="flex min-h-screen flex-col bg-background">
        <Header />
        <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-24 text-center sm:px-6">
          <h1 className="text-xl font-semibold">Order tracking is temporarily unavailable</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            Please contact support with your order number and we'll update you directly.
          </p>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        {/* Hero */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-border pb-6">
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">Order status</p>
            <h1 className="mt-3 text-3xl font-medium tracking-tight sm:text-4xl">Track your order</h1>
            <p className="mt-3 max-w-xl text-sm text-muted-foreground">
              {signedIn
                ? "Your orders update automatically every minute. Tap any order for the full timeline and receipt."
                : "Enter your order number and the email or phone number used at checkout. Signed-in customers see all orders automatically."}
            </p>
          </div>
          <HairlineParcelTracker className="h-20 w-20 shrink-0 hidden sm:inline-flex" />
        </header>

        {/* Signed-in dashboard */}
        {signedIn && (
          <section className="mt-8">
            {/* KPI strip */}
            {orders.length > 0 && (
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {[
                  { label: "Orders", value: kpis.total },
                  { label: "In transit", value: kpis.inTransit },
                  { label: "Delivered", value: kpis.delivered },
                ].map((k) => (
                  <div key={k.label} className="border border-border bg-card px-3 py-3 sm:px-4">
                    <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                      {k.label}
                    </p>
                    <p className="mt-1 text-xl font-medium tabular-nums sm:text-2xl">{k.value}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Filter + search */}
            {orders.length > 0 && (
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label="Filter orders"
                  className="inline-flex border border-border"
                >
                  {(
                    [
                      ["all", "All"],
                      ["active", "Active"],
                      ["delivered", "Delivered"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={filter === key}
                      onClick={() => setFilter(key)}
                      className={`min-h-11 px-3 text-[11px] uppercase tracking-[0.15em] transition-colors ${
                        filter === key ? "bg-foreground text-background" : "hover:bg-muted"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <label className="relative ml-auto min-w-[9rem] flex-1 sm:max-w-xs">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Filter by order #"
                    aria-label="Filter orders by number"
                    className="w-full border border-border bg-background py-2 pl-8 pr-3 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                  />
                </label>
                {myOrdersQ.isFetching && !myOrdersQ.isLoading && (
                  <span
                    aria-live="polite"
                    className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground"
                  >
                    Refreshing…
                  </span>
                )}
              </div>
            )}

            {myOrdersQ.isLoading && (
              <div className="mt-6 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-32 animate-pulse border border-border bg-muted" />
                ))}
              </div>
            )}

            {myOrdersQ.error && (
              <div className="mt-6 border border-border bg-muted px-4 py-3 text-sm">
                Couldn't load your orders.{" "}
                <button
                  className="underline underline-offset-2"
                  onClick={() => myOrdersQ.refetch()}
                >
                  Retry
                </button>
              </div>
            )}

            {myOrdersQ.data && orders.length === 0 && (
              <div className="mt-6 border border-dashed border-border px-5 py-10 text-center">
                <Package size={22} strokeWidth={1.5} className="mx-auto text-muted-foreground" />
                <p className="mt-3 text-sm font-medium">No orders yet</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Your future orders will appear here with live status.
                </p>
                <Link
                  to="/shop"
                  className="mt-4 inline-block text-xs uppercase tracking-[0.15em] underline underline-offset-4"
                >
                  Browse the shop →
                </Link>
              </div>
            )}

            {orders.length > 0 && visibleOrders.length === 0 && (
              <div className="mt-6 border border-dashed border-border px-5 py-8 text-center text-sm text-muted-foreground">
                No orders match this filter.
              </div>
            )}

            {visibleOrders.length > 0 && (
              <ul className="mt-6 space-y-3">
                {visibleOrders.map((o: any) => {
                  const idx = stageIndex(o.status);
                  const cancelled = idx === -1;
                  const eta = etaHint(policies, o.area, idx);
                  const created = new Date(o.created_at);
                  return (
                    <li key={o.id} className="group border border-border bg-card">
                      <Link
                        to="/order/$id"
                        params={{ id: o.id }}
                        className="block px-4 py-4 transition-colors hover:bg-muted sm:px-5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <p className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
                                Order
                              </p>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  copyText(o.order_number, "Order number copied");
                                }}
                                aria-label="Copy order number"
                                className="grid h-6 w-6 place-items-center text-muted-foreground hover:bg-muted"
                              >
                                <Copy size={11} />
                              </button>
                            </div>
                            <p className="mt-1 font-mono text-sm">{o.order_number}</p>
                            <p className="mt-1 text-[11px] text-muted-foreground">
                              {created.toLocaleDateString(undefined, {
                                year: "numeric",
                                month: "short",
                                day: "numeric",
                              })}
                              {" · "}
                              {formatBDT(o.total_bdt)}
                              {o.area && (
                                <>
                                  {" · "}
                                  {o.area === "dhaka" ? "Inside Dhaka" : "Outside Dhaka"}
                                </>
                              )}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] ${
                                cancelled
                                  ? "border-border text-muted-foreground line-through"
                                  : idx === 3
                                    ? "border-foreground bg-foreground text-background"
                                    : "border-foreground"
                              }`}
                            >
                              {cancelled ? (
                                <XCircle size={11} strokeWidth={1.8} />
                              ) : idx === 3 ? (
                                <Check size={11} strokeWidth={2.4} />
                              ) : (
                                <Truck size={11} strokeWidth={1.8} />
                              )}
                              {statusLabel(o.status)}
                            </span>
                            {o.payment_status && (
                              <span className="border border-border px-2 py-0.5 text-[10px] uppercase tracking-[0.15em] text-muted-foreground">
                                {statusLabel(o.payment_status)}
                              </span>
                            )}
                          </div>
                        </div>

                        {!cancelled && (
                          <>
                            <ol
                              className="mt-5 grid grid-cols-4 gap-2"
                              aria-label={`Order ${o.order_number} progress`}
                            >
                              {STAGES.map((step, i) => {
                                const done = i <= idx;
                                const active = i === idx && idx !== 3;
                                const Icon = step.icon;
                                return (
                                  <li key={step.label} className="text-center">
                                    <div className="relative mx-auto flex flex-col items-center">
                                      <div
                                        className={`relative grid h-7 w-7 place-items-center border transition-colors ${
                                          done
                                            ? "border-foreground bg-foreground text-background"
                                            : "border-border text-muted-foreground"
                                        }`}
                                      >
                                        {done && !active ? (
                                          <Check size={12} strokeWidth={2.4} />
                                        ) : (
                                          <Icon size={12} strokeWidth={1.8} />
                                        )}
                                        {active && (
                                          <span
                                            aria-hidden
                                            className="absolute inset-0 -m-0.5 animate-ping border border-foreground/40"
                                          />
                                        )}
                                      </div>
                                      <div
                                        className={`mt-2 h-0.5 w-full ${done ? "bg-foreground" : "bg-border"}`}
                                        aria-hidden
                                      />
                                    </div>
                                    <p
                                      className={`mt-1.5 text-[9px] uppercase tracking-[0.15em] ${
                                        done ? "text-foreground" : "text-muted-foreground"
                                      }`}
                                    >
                                      {step.label}
                                    </p>
                                  </li>
                                );
                              })}
                            </ol>

                            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                              {idx === 3 ? (
                                <p className="text-[11px] text-muted-foreground">
                                  <span className="uppercase tracking-[0.15em]">Delivered</span>
                                  {" · Thank you for shopping with ELENORM"}
                                </p>
                              ) : (
                                <p className="text-[11px] text-muted-foreground">
                                  <span className="uppercase tracking-[0.15em]">Next: </span>
                                  {STAGES[Math.min(idx + 1, STAGES.length - 1)]?.hint}
                                  {" · "}
                                  {eta}
                                </p>
                              )}
                              <div className="flex items-center gap-3">
                                {o.pathao_tracking_url && (
                                  <a
                                    href={o.pathao_tracking_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-[10px] uppercase tracking-[0.15em] underline underline-offset-4 hover:no-underline"
                                  >
                                    Track on Pathao →
                                  </a>
                                )}
                                <span className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground group-hover:text-foreground">
                                  Details →
                                </span>
                              </div>
                            </div>
                          </>
                        )}

                        {cancelled && (
                          <p className="mt-4 text-[11px] text-muted-foreground">
                            This order was {statusLabel(o.status)}. Need help?{" "}
                            <Link
                              to="/contact"
                              className="underline underline-offset-2"
                              onClick={(e) => e.stopPropagation()}
                            >
                              Contact support
                            </Link>
                            .
                          </p>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* Guest / secondary lookup */}
        <section className="mt-12 border-t border-border pt-10">
          <h2 className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
            {signedIn ? "Look up a different order" : "Guest order lookup"}
          </h2>
          <p className="mt-2 max-w-xl text-xs text-muted-foreground">
            {signedIn
              ? "Enter an order number and the email or phone used at checkout to see any order — including ones placed before signing in."
              : "Signed-in customers see every order automatically. Guests can look up any order using the number and contact info from checkout."}
          </p>

          <form
            data-clarity-mask="true"
            className="mt-6 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              if (!orderNumber.trim() || !contact.trim()) return;
              mutation.mutate({ order_number: orderNumber.trim(), contact: contact.trim() });
            }}
          >
            <label className="block">
              <span className="sr-only">Order number</span>
              <input
                className="min-h-11 w-full border border-border bg-background px-3 py-3 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                placeholder="Order number (e.g. EL-1006)"
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                inputMode="text"
                required
              />
            </label>
            <label className="block">
              <span className="sr-only">Email or phone</span>
              <input
                className="min-h-11 w-full border border-border bg-background px-3 py-3 text-sm outline-none focus:border-foreground focus-visible:ring-1 focus-visible:ring-foreground"
                placeholder="Email or phone"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                autoComplete="email"
                spellCheck={false}
                required
              />
            </label>
            <button
              type="submit"
              className="btn-elenorm min-h-[44px]"
              disabled={mutation.isPending}
            >
              {mutation.isPending ? "Checking…" : "Track Order"}
            </button>
          </form>

          {mutation.isError && (
            <p className="mt-6 border border-border bg-muted px-4 py-3 text-sm">
              Something went wrong. Please try again.
            </p>
          )}

          {result && !result.found && (
            <div className="mt-6 border border-border px-5 py-6">
              <p className="text-sm font-medium">We couldn't find that order.</p>
              <p className="mt-2 text-sm text-muted-foreground">
                Double-check the order number and that the email or phone matches what you used at
                checkout.
              </p>
              <Link
                to="/contact"
                className="mt-4 inline-flex min-h-9 items-center gap-2 text-xs uppercase tracking-[0.15em] underline underline-offset-4"
              >
                <HelpCircle size={12} aria-hidden="true" /> Contact support →
              </Link>
            </div>
          )}
        </section>

        {result && result.found && (
          <div data-clarity-mask="true" className="mt-8 border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Order</p>
                <div className="mt-1 flex items-center gap-2">
                  <p className="font-mono font-medium">{result.order.order_number}</p>
                  <button
                    type="button"
                    onClick={() => copyText(result.order.order_number, "Order number copied")}
                    aria-label="Copy order number"
                    className="grid h-6 w-6 place-items-center text-muted-foreground hover:bg-muted"
                  >
                    <Copy size={11} />
                  </button>
                </div>
              </div>
              <div className="text-right">
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Status</p>
                <p className="mt-1 inline-block border border-foreground px-2 py-0.5 text-xs uppercase tracking-[0.15em]">
                  {statusLabel(result.order.status)}
                </p>
              </div>
            </div>

            {/* Timeline */}
            <div className="border-b border-border px-5 py-6">
              <ol className="grid grid-cols-4 gap-2">
                {result.order.timeline.map((step) => (
                  <li key={step.key} className="text-center">
                    <div
                      className={`mx-auto grid h-6 w-6 place-items-center border ${
                        step.state === "done"
                          ? "border-foreground bg-foreground text-background"
                          : step.state === "active"
                            ? "border-foreground bg-background"
                            : step.state === "skipped"
                              ? "border-border bg-background opacity-40"
                              : "border-border bg-background"
                      }`}
                      aria-hidden
                    >
                      {step.state === "done" && <Check size={11} strokeWidth={2.4} />}
                    </div>
                    <p
                      className={`mt-2 text-[10px] uppercase tracking-[0.15em] ${
                        step.state === "todo" || step.state === "skipped"
                          ? "text-muted-foreground"
                          : ""
                      }`}
                    >
                      {step.label}
                    </p>
                    {step.at && step.state !== "todo" && (
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        {new Date(step.at).toLocaleDateString()}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
              {result.order.cancelled && (
                <p className="mt-4 border border-border bg-muted px-3 py-2 text-xs uppercase tracking-[0.15em] text-muted-foreground">
                  This order was {statusLabel(result.order.status)}.
                </p>
              )}
            </div>

            <div className="grid gap-6 px-5 py-5 sm:grid-cols-2">
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Placed</p>
                <p className="mt-1 text-sm">
                  {result.order.placed_at ? new Date(result.order.placed_at).toLocaleString() : "—"}
                </p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Payment</p>
                <p className="mt-1 text-sm">{result.order.payment_method_label}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Ships to</p>
                <p className="mt-1 text-sm">
                  {result.order.masked_address}
                  {result.order.district ? `, ${result.order.district}` : ""} ({result.order.area})
                </p>
              </div>
              {(result.order.pathao_status || result.order.pathao_tracking_url) && (
                <div>
                  <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">
                    Courier
                  </p>
                  <p className="mt-1 text-sm">
                    Pathao
                    {result.order.pathao_status
                      ? ` · ${statusLabel(result.order.pathao_status)}`
                      : ""}
                  </p>
                  {result.order.pathao_tracking_url && (
                    <a
                      href={result.order.pathao_tracking_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-block text-xs uppercase tracking-[0.15em] underline underline-offset-4"
                    >
                      Track on Pathao →
                    </a>
                  )}
                  {result.order.pathao_consignment_id && (
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      Consignment: {result.order.pathao_consignment_id}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="border-t border-border px-5 py-5">
              <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Items</p>
              <ul className="mt-3 divide-y divide-border">
                {result.order.items.map((it, idx) => (
                  <li key={idx} className="flex items-start justify-between gap-4 py-3 text-sm">
                    <div className="flex items-start gap-3">
                      {it.image && (
                        <img
                          src={it.image}
                          alt=""
                          width={56}
                          height={56}
                          decoding="async"
                          loading="lazy"
                          className="h-14 w-14 object-cover"
                        />
                      )}
                      <div>
                        <p className="font-medium">{it.name}</p>
                        {it.variant_label && (
                          <p className="text-xs text-muted-foreground">{it.variant_label}</p>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <p>× {it.qty}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatBDT(it.unit_price_bdt)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-border px-5 py-5 text-sm">
              <div className="flex justify-between py-1">
                <span className="text-muted-foreground">Subtotal</span>
                <span>{formatBDT(result.order.subtotal_bdt)}</span>
              </div>
              <div className="flex justify-between py-1">
                <span className="text-muted-foreground">Shipping</span>
                <span>{formatBDT(result.order.shipping_bdt)}</span>
              </div>
              {result.order.discount_bdt > 0 && (
                <div className="flex justify-between py-1">
                  <span className="text-muted-foreground">Discount</span>
                  <span>− {formatBDT(result.order.discount_bdt)}</span>
                </div>
              )}
              <div className="mt-2 flex justify-between border-t border-border pt-3 font-medium">
                <span>Total</span>
                <span>{formatBDT(result.order.total_bdt)}</span>
              </div>
            </div>

            <div className="border-t border-border px-5 py-4">
              <Link
                to="/contact"
                className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.15em] underline underline-offset-4 hover:no-underline"
              >
                <HelpCircle size={12} /> Need help with this order?
              </Link>
            </div>
          </div>
        )}

        {/* Help footer */}
        <section className="mt-12 border border-border bg-muted px-5 py-5 text-sm">
          <p className="text-xs uppercase tracking-[0.2em] text-muted-foreground">Need a hand?</p>
          <p className="mt-2 text-sm">
            Delivery takes{" "}
            <span className="font-medium">{policies.delivery.dhaka.etaText} inside Dhaka</span> and{" "}
            <span className="font-medium">
              {policies.delivery.outside.etaText} outside Dhaka
            </span>
            . {policies.delivery.processingText} If your order is past that window, our team is
            here to help.
          </p>
          <div className="mt-3 flex flex-wrap gap-4">
            <Link
              to="/contact"
              className="inline-flex min-h-9 items-center text-xs uppercase tracking-[0.15em] underline underline-offset-4 hover:no-underline"
            >
              Contact support →
            </Link>
            <Link
              to="/shipping"
              className="inline-flex min-h-9 items-center text-xs uppercase tracking-[0.15em] underline underline-offset-4 hover:no-underline"
            >
              Shipping policy →
            </Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
