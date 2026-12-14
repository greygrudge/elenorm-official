/**
 * Elevated Order Confirmation / "Thank You" page shown right after checkout and from account.
 * Tailored for high-converting luxury Bangladesh e-commerce:
 * - Dynamic Concierge Greeting with 1-click copy & ETA pill
 * - Instant WhatsApp Concierge Action
 * - Elevated 4-Stage Progress Tracker with pulse indicator & live courier tracking
 * - Streamlined Item & Financial Breakdown with Official Invoice & Receipt buttons
 * - 220+ GSM Combed Cotton Garment Care Guide
 * - 24-hour Hassle-Free Size Exchange for plain dropshoulders
 * - "Complete the Look" Editorial Discovery recommendations
 */
import { RouteErrorFallback } from "@/components/route-fallbacks";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  Copy,
  PackageCheck,
  PhoneCall,
  Truck,
  MessageSquare,
  ExternalLink,
  FileText,
  Printer,
  Sparkles,
  RefreshCw,
  ShieldCheck,
  ArrowRight,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Header, Footer } from "@/components/site-chrome";
import { OrderPageSkeleton } from "@/components/motion";
import { CheckoutSteps } from "@/components/checkout-steps";
import { formatBDT } from "@/lib/format";
import { getOrder } from "@/lib/orders.functions";
import { listProducts } from "@/lib/products.functions";
import { settingsQueryOptions } from "@/lib/settings";
import {
  formatPolicyReturnText,
  normalizePolicies,
  type PoliciesSettings,
} from "@/lib/policies";
import { ReturnRequestForm } from "@/components/return-request-form";
import { OrderHelpCard } from "@/components/order-help-card";
import { ProductImage } from "@/components/product-image";
import { toast } from "sonner";

type TimelineStage = "placed" | "confirmed" | "shipped" | "delivered";

function timelineSteps(policies: PoliciesSettings): {
  key: TimelineStage;
  title: string;
  body: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}[] {
  return [
    {
      key: "placed",
      title: "Order placed",
      body: "We received your order and sent confirmation details to your inbox.",
      icon: CheckCircle2,
    },
    {
      key: "confirmed",
      title: "Concierge verification",
      body: "Our concierge team calls to verify size, fit, and delivery details before dispatch.",
      icon: PhoneCall,
    },
    {
      key: "shipped",
      title: "Dispatched via courier",
      body: "Handed over to Pathao or Steadfast express delivery for secure nationwide transit.",
      icon: PackageCheck,
    },
    {
      key: "delivered",
      title: "Delivered to your door",
      body: `Inside Dhaka: ${policies.delivery.dhaka.etaText} · Outside Dhaka: ${policies.delivery.outside.etaText} · Inspect before paying on COD.`,
      icon: Truck,
    },
  ];
}

function currentStageIndex(status: string): number {
  const s = (status || "").toLowerCase();
  if (["delivered", "completed"].includes(s)) return 3;
  if (["shipped", "in_transit", "dispatched", "out_for_delivery"].includes(s)) return 2;
  if (["confirmed", "processing", "packed", "ready_to_ship"].includes(s)) return 1;
  return 0;
}

function isDeliveredStatus(status: string): boolean {
  return currentStageIndex(status) === 3;
}

export const Route = createFileRoute("/order/$id/")({
  loader: async ({ params }) => {
    const order = await getOrder({ data: { id: params.id } });
    if (!order) throw notFound();
    return order;
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `Order ${loaderData.order_number} — ELENORM` : "Order — ELENORM" },
      {
        name: "description",
        content:
          "Your ELENORM order confirmation — review items, delivery details, and payment status, or request a return from this page.",
      },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: OrderConfirmPage,
  pendingComponent: OrderPageSkeleton,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex flex-1 items-center justify-center px-4 py-20 text-center">
        <div>
          <h1 className="text-2xl font-medium">Order not found</h1>
          <Link to="/" className="btn-elenorm mt-6">
            Home
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  ),
});

function OrderConfirmPage() {
  const order = Route.useLoaderData();
  const settingsQ = useQuery(settingsQueryOptions);
  const policies = normalizePolicies(settingsQ.data?.policies);
  const timeline = timelineSteps(policies);
  const [copied, setCopied] = useState(false);
  const [careOpen, setCareOpen] = useState(false);
  const delivered = isDeliveredStatus(order.status);

  // Formatted payment label
  const paymentLabel = (() => {
    const m = (order.payment_method ?? "").toLowerCase();
    if (!m) return "";
    if (m === "cod" || m.includes("cash")) return "Cash on Delivery";
    if (m === "bkash") return "bKash Transfer";
    if (m === "nagad") return "Nagad Transfer";
    return m.charAt(0).toUpperCase() + m.slice(1);
  })();

  const firstName = order.customer_first_name?.trim();
  const heroTitle = delivered
    ? firstName
      ? `Delivered to you, ${firstName}`
      : "Order Delivered"
    : firstName
      ? `Thank you, ${firstName} — your order is confirmed.`
      : "Thank you — your order is confirmed.";

  const heroSubtitle = delivered
    ? "Your ELENORM pieces have landed safely. We hope they elevate your wardrobe."
    : "We're preparing your garment with meticulous craftsmanship. A confirmation has been dispatched to your contact details.";

  const etaPillText =
    order.area === "dhaka"
      ? `Inside Dhaka: ${policies.delivery.dhaka.etaText}`
      : `Outside Dhaka: ${policies.delivery.outside.etaText}`;

  // Pre-filled WhatsApp concierge support link
  const conciergeWhatsAppUrl = `https://wa.me/8801726372143?text=${encodeURIComponent(
    `Hi ELENORM, regarding order #${order.order_number}${firstName ? ` (${firstName})` : ""}: I'd like to check on my delivery / request an update.`,
  )}`;

  // Size exchange WhatsApp link
  const exchangeWhatsAppUrl = `https://wa.me/8801726372143?text=${encodeURIComponent(
    `Hi ELENORM, I received order #${order.order_number} and would like to request a ${policies.returns.windowHours}-hour size swap.`,
  )}`;

  // Courier tracking link
  const liveTrackingUrl =
    order.pathao_tracking_url ||
    (order.pathao_consignment_id
      ? `https://merchant.pathao.com/tracking?consignment_id=${order.pathao_consignment_id}`
      : (order as any).courier === "steadfast" && (order as any).courier_data?.tracking_code
        ? `https://steadfast.com.bd/t/${(order as any).courier_data.tracking_code}`
        : null);

  const trackingCode =
    order.pathao_consignment_id ||
    (order as any).courier_data?.tracking_code ||
    (order as any).courier_data?.consignment_id;

  const courierName =
    (order as any).courier === "steadfast"
      ? "Steadfast"
      : order.pathao_consignment_id || order.pathao_tracking_url
        ? "Pathao"
        : "Courier";

  // Check if order contains plain items (without custom design files/urls)
  const hasPlainItems = (order.order_items ?? []).some(
    (it: any) => !it.custom_design_url && !it.custom_design_file_path,
  );

  // Recommendations: Complete the look
  const currentItemIds = (order.order_items ?? []).map((i: any) => i.product_id).filter(Boolean);
  const discoveryQ = useQuery({
    queryKey: ["order-discovery-products"],
    queryFn: () => listProducts(),
    staleTime: 5 * 60 * 1000,
  });
  const discoveryItems = (discoveryQ.data ?? [])
    .filter((p) => !currentItemIds.includes(p.id))
    .slice(0, 3);

  async function copyOrderNumber() {
    try {
      await navigator.clipboard.writeText(order.order_number);
      setCopied(true);
      toast.success("Order number copied to clipboard");
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Couldn't copy — long-press to select.");
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6 md:py-20">
        <CheckoutSteps current="confirm" />

        {/* 1. Hero Confirmation & Concierge Greeting */}
        <div className="mt-8 border border-border bg-white p-8 text-center">
          <div className="mx-auto grid h-14 w-14 place-items-center border border-foreground bg-neutral-50 text-foreground">
            <CheckCircle2 size={26} strokeWidth={1.8} />
          </div>

          <p className="mt-5 text-xs uppercase tracking-[0.25em] text-muted-foreground">
            {delivered ? "Order Delivered" : "Order Confirmed"}
          </p>

          <h1 className="mt-2 text-2xl font-medium sm:text-3xl tracking-tight">{heroTitle}</h1>

          <p className="mx-auto mt-3 max-w-md text-xs sm:text-sm text-muted-foreground leading-relaxed">
            {heroSubtitle}
          </p>

          {/* Order number + ETA Pill */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <div className="inline-flex items-center gap-2 border border-border bg-neutral-50 px-3 py-1.5 text-xs">
              <span className="uppercase tracking-[0.15em] text-muted-foreground">Order</span>
              <span className="font-mono font-medium">{order.order_number}</span>
              <button
                type="button"
                onClick={copyOrderNumber}
                aria-label="Copy order number"
                className="motion-press motion-focus-ring ml-1 grid h-7 w-7 place-items-center transition-colors hover:bg-neutral-200 touch-manipulation"
              >
                {copied ? <Check size={13} strokeWidth={2.5} /> : <Copy size={13} />}
              </button>
              <span
                aria-live="polite"
                className="text-[10px] uppercase tracking-[0.15em] text-foreground font-medium"
              >
                {copied ? "Copied" : ""}
              </span>
            </div>

            <div className="inline-flex items-center gap-1.5 border border-border bg-white px-3 py-1.5 text-xs">
              <Truck size={12} strokeWidth={1.8} className="text-muted-foreground" />
              <span className="text-[11px] uppercase tracking-[0.12em] text-foreground font-medium">
                {etaPillText}
              </span>
            </div>
          </div>

          {/* Instant WhatsApp Concierge Action */}
          <div className="mt-6 border-t border-border pt-6">
            <a
              href={conciergeWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-elenorm inline-flex items-center justify-center gap-2 text-xs uppercase tracking-[0.15em] py-3 px-5 w-full sm:w-auto"
            >
              <MessageSquare size={14} strokeWidth={1.8} />
              <span>Need help or instant changes? Chat on WhatsApp</span>
            </a>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Direct access to our Dhaka concierge for size tweaks, address changes, or live
              dispatch updates.
            </p>
          </div>
        </div>

        {/* 2. Elevated Progress Tracker */}
        <section className="mt-8 border border-border bg-white p-6 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] font-medium text-foreground">
                Order Progress &amp; Fulfillment
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Live timeline updated automatically at each milestone
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 border border-border bg-neutral-50 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-foreground">
              <Truck size={11} strokeWidth={1.8} /> {courierName}
            </span>
          </div>

          {(() => {
            const activeIdx = currentStageIndex(order.status);
            const isDelivered = activeIdx === timeline.length - 1;
            return (
              <ol className="mt-7 space-y-7">
                {timeline.map((step, i) => {
                  const done = isDelivered ? i <= activeIdx : i < activeIdx;
                  const active = !isDelivered && i === activeIdx;
                  const Icon = step.icon;
                  return (
                    <li key={step.key} className="relative flex gap-4">
                      {i < timeline.length - 1 && (
                        <span
                          aria-hidden
                          className={`absolute left-[17px] top-9 h-[calc(100%-6px)] w-px ${
                            done ? "bg-foreground" : "bg-neutral-200"
                          }`}
                        />
                      )}
                      <div
                        className={`relative grid h-9 w-9 shrink-0 place-items-center border transition-colors ${
                          done
                            ? "border-foreground bg-foreground text-background"
                            : active
                              ? "border-foreground bg-neutral-50 text-foreground"
                              : "border-border text-muted-foreground bg-white"
                        }`}
                      >
                        {done ? (
                          <Check size={14} strokeWidth={2.6} />
                        ) : (
                          <Icon size={15} strokeWidth={1.7} />
                        )}
                        {active && (
                          <span
                            aria-hidden
                            className="absolute inset-0 -m-1 animate-ping border border-foreground/40"
                          />
                        )}
                      </div>
                      <div className="pt-0.5">
                        <p
                          className={`text-sm ${
                            done || active ? "font-medium text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {step.title}
                          {active && (
                            <span className="ml-2 inline-block border border-foreground/30 bg-neutral-100 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.18em] text-foreground font-medium">
                              Active Stage
                            </span>
                          )}
                          {isDelivered && i === activeIdx && (
                            <span className="ml-2 inline-block border border-foreground/30 bg-neutral-100 px-1.5 py-0.5 text-[9px] uppercase tracking-[0.18em] text-foreground font-medium">
                              Completed
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                          {step.body}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            );
          })()}

          {/* Live Courier Tracking card if consignment/tracking info exists */}
          {liveTrackingUrl ? (
            <div className="mt-7 flex flex-col gap-3 border border-border bg-neutral-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                  Courier Consignment Tracking
                </p>
                <p className="mt-1 text-xs font-medium text-foreground">
                  {courierName} Tracking:{" "}
                  <span className="font-mono">{trackingCode || "In Transit"}</span>
                </p>
              </div>
              <a
                href={liveTrackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-elenorm inline-flex items-center justify-center gap-1.5 text-xs uppercase tracking-[0.15em] py-2 px-4 shrink-0"
              >
                <Truck size={13} strokeWidth={1.8} />
                <span>Track Courier Live</span>
                <ExternalLink size={12} />
              </a>
            </div>
          ) : (
            <div className="mt-6 border-t border-border pt-4">
              <Link
                to="/track-order"
                className="text-xs uppercase tracking-[0.15em] underline underline-offset-4 hover:no-underline"
              >
                Track this order anytime via phone or email →
              </Link>
            </div>
          )}
        </section>

        {/* 3. Actionable Official Invoice & Receipt Bar */}
        <div className="mt-8 flex flex-col gap-4 border border-border bg-white p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Official Documentation
            </p>
            <p className="mt-1 text-sm font-medium text-foreground">
              Tax Invoice &amp; Payment Receipt
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Official document reflecting latest verification, payment, and delivery status.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              to="/order/$id/invoice"
              params={{ id: order.id }}
              className="btn-elenorm inline-flex min-h-[40px] items-center gap-1.5 text-xs uppercase tracking-[0.15em] py-2 px-4 touch-manipulation"
            >
              <FileText size={13} strokeWidth={1.8} />
              <span>View Invoice</span>
            </Link>
            <button
              type="button"
              onClick={() => window.print()}
              className="border border-border bg-white hover:border-foreground min-h-[40px] px-3.5 py-2 text-xs uppercase tracking-[0.15em] inline-flex items-center gap-1.5 transition-colors touch-manipulation"
              title="Print confirmation receipt"
            >
              <Printer size={13} strokeWidth={1.8} />
              <span>Print Receipt</span>
            </button>
          </div>
        </div>

        {/* 4. Streamlined Item & Financial Breakdown */}
        <div className="mt-8 border border-border bg-white">
          <div className="border-b border-border p-5">
            <div className="flex items-center justify-between">
              <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Items in this order
              </p>
              <span className="text-xs text-muted-foreground tabular-nums">
                {(order.order_items ?? []).reduce((sum: number, it: any) => sum + (it.qty || 1), 0)}{" "}
                piece(s)
              </span>
            </div>

            <ul className="mt-4 space-y-4 text-sm">
              {order.order_items?.map((i: any, idx: number) => (
                <li key={idx} className="flex items-center gap-3.5">
                  <div className="w-14 shrink-0 border border-border bg-neutral-50">
                    <ProductImage
                      src={i.image_snapshot}
                      alt={i.name_snapshot}
                      ratio="4/5"
                      fit="contain"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{i.name_snapshot}</p>
                    <p className="mt-0.5 text-xs uppercase tracking-[0.1em] text-muted-foreground">
                      Size {i.size_snapshot}
                      {i.color_snapshot ? ` · ${i.color_snapshot}` : ""} · Qty {i.qty}
                    </p>
                    {i.custom_design_url && (
                      <span className="mt-1 inline-block border border-border px-1.5 py-0.5 text-[9px] uppercase tracking-[0.15em] text-muted-foreground">
                        Custom Design
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 tabular-nums font-medium text-foreground">
                    {formatBDT(i.price_snapshot * i.qty)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2.5 p-5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span className="tabular-nums">{formatBDT(order.subtotal_bdt)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                Delivery ({order.area === "dhaka" ? "Inside Dhaka" : "Outside Dhaka"})
              </span>
              <span className="tabular-nums">{formatBDT(order.delivery_fee_bdt)}</span>
            </div>
            {Number(order.discount_bdt) > 0 && (
              <div className="flex justify-between text-foreground font-medium">
                <span>Discount</span>
                <span className="tabular-nums">−{formatBDT(order.discount_bdt)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-3 text-base font-medium">
              <span>Total{paymentLabel ? ` (${paymentLabel})` : ""}</span>
              <span className="tabular-nums">{formatBDT(order.total_bdt)}</span>
            </div>
          </div>
        </div>

        {/* 5. Destination & Contact Privacy Summary */}
        <div data-clarity-mask="true" className="mt-8 border border-border bg-white p-5 text-sm">
          <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Delivering to</p>
          <p className="mt-2 font-medium">{order.customer_first_name || "Customer"}</p>
          <p className="text-muted-foreground">{order.masked_address}</p>
          {order.pathao_city_name && (
            <p className="mt-1 text-muted-foreground">
              {order.pathao_city_name}
              {order.pathao_zone_name ? ` · ${order.pathao_zone_name}` : ""}
              {order.pathao_area_name ? ` · ${order.pathao_area_name}` : ""}
            </p>
          )}
          <p className="mt-3 text-[11px] text-muted-foreground">
            Contact phone and email are masked for privacy. Use the tracking portal to view full
            details.
          </p>
        </div>

        {/* 6. Heavyweight Garment Care Guide */}
        <div className="mt-8 border border-border bg-white p-6">
          <button
            type="button"
            onClick={() => setCareOpen((v) => !v)}
            className="flex w-full items-center justify-between text-left"
            aria-expanded={careOpen}
          >
            <div className="flex items-center gap-2.5">
              <Sparkles size={16} strokeWidth={1.8} className="text-foreground shrink-0" />
              <div>
                <p className="text-xs uppercase tracking-[0.2em] font-medium text-foreground">
                  Heavyweight Garment Care Guide
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  How to preserve your 220+ GSM Combed Cotton garments
                </p>
              </div>
            </div>
            <span className="text-xs uppercase tracking-[0.15em] text-muted-foreground flex items-center gap-1">
              <span>{careOpen ? "Hide" : "Care Rules"}</span>
              {careOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </span>
          </button>

          {careOpen && (
            <div className="mt-6 border-t border-border pt-5">
              <div className="grid gap-3.5 sm:grid-cols-2 text-xs text-muted-foreground">
                <div className="border border-border p-3.5 bg-neutral-50">
                  <p className="font-medium uppercase tracking-[0.12em] text-foreground">
                    1. Cold Wash Inside Out
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Wash in cold water (≤30°C) with like dark colours. Turning inside out protects
                    the combed face and preserves dense weave depth.
                  </p>
                </div>
                <div className="border border-border p-3.5 bg-neutral-50">
                  <p className="font-medium uppercase tracking-[0.12em] text-foreground">
                    2. Do Not Bleach or Soak
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Avoid chlorine, harsh detergents, and extended soaking. Pure combed yarns retain
                    natural resilience when washed gently.
                  </p>
                </div>
                <div className="border border-border p-3.5 bg-neutral-50">
                  <p className="font-medium uppercase tracking-[0.12em] text-foreground">
                    3. Hang Dry in Shade
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Avoid high-heat tumble dryers to eliminate shrinkage. Hang or lay flat in shade
                    to preserve structured dropshoulder drape.
                  </p>
                </div>
                <div className="border border-border p-3.5 bg-neutral-50">
                  <p className="font-medium uppercase tracking-[0.12em] text-foreground">
                    4. Cool Iron Reverse Side
                  </p>
                  <p className="mt-1 leading-relaxed">
                    Iron inside out on low heat. Never apply hot iron plates directly over screen
                    prints, transfers, or silicone branded tags.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 7. 24-Hour Hassle-Free Size Exchange Reassurance */}
        <div className="mt-8 border border-border bg-neutral-50 p-6">
          <div className="flex items-start gap-3.5">
            <div className="grid size-9 shrink-0 place-items-center border border-foreground bg-white text-foreground">
              <RefreshCw size={15} strokeWidth={2} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs uppercase tracking-[0.2em] font-medium text-foreground">
                  {policies.returns.windowHours}-Hour Return &amp; Exchange Window
                </p>
                <span className="border border-border bg-white px-2 py-0.5 text-[9px] uppercase tracking-[0.15em] text-foreground font-medium">
                  Doorstep Courier Swap
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                {hasPlainItems
                  ? `${formatPolicyReturnText(policies.returns.exchangePolicyText, policies.returns.windowHours)} (${policies.returns.finalSaleText})`
                  : `${formatPolicyReturnText(policies.returns.summaryShort, policies.returns.windowHours)}. ${policies.returns.finalSaleText}`}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <a
                  href={exchangeWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 border border-foreground bg-foreground text-background px-3.5 py-1.5 text-[11px] uppercase tracking-[0.15em] transition-opacity hover:opacity-85"
                >
                  <MessageSquare size={12} strokeWidth={2} />
                  <span>Request Size Swap</span>
                </a>
                <span className="text-[11px] text-muted-foreground">
                  Instant concierge response on WhatsApp
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 8. Order Help / Contact Information */}
        <OrderHelpCard
          orderNumber={order.order_number}
          createdAt={order.created_at}
          area={order.area}
          delivered={delivered}
        />

        {/* 9. Product Reviews if Delivered */}
        {order.status === "delivered" &&
          (order.order_items ?? []).some((i: any) => i.product_id && i.products?.slug) && (
            <div className="mt-8 border border-border bg-white p-5">
              <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
                Review your items
              </p>
              <ul className="mt-3 divide-y divide-border">
                {Array.from(
                  new Map(
                    (order.order_items ?? [])
                      .filter((i: any) => i.product_id && i.products?.slug)
                      .map((i: any) => [i.product_id, i]),
                  ).values(),
                ).map((i: any) => (
                  <li key={i.product_id} className="flex items-center justify-between gap-3 py-3">
                    <span className="truncate text-sm font-medium">{i.name_snapshot}</span>
                    <Link
                      to="/product/$slug"
                      params={{ slug: i.products.slug }}
                      search={{ review: order.id }}
                      className="shrink-0 text-xs uppercase tracking-[0.15em] underline underline-offset-4 hover:no-underline"
                    >
                      Write review →
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

        {/* 10. Return / Exchange Request Form */}
        <ReturnRequestForm orderId={order.id} eligible={order.status === "delivered"} />

        {/* 11. "Complete the Look" / Editorial Discovery Strip */}
        {discoveryItems.length > 0 && (
          <section className="mt-12 border-t border-border pt-10">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-[0.25em] text-muted-foreground">
                  Editorial Discovery
                </p>
                <h2 className="mt-1 text-lg font-medium tracking-tight">
                  Pieces that pair effortlessly with your order
                </h2>
              </div>
              <Link
                to="/shop"
                className="text-xs uppercase tracking-[0.15em] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
              >
                <span>View All</span>
                <ArrowRight size={12} />
              </Link>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3">
              {discoveryItems.map((p) => (
                <Link
                  key={p.id}
                  to="/product/$slug"
                  params={{ slug: p.slug }}
                  className="group block border border-border bg-white transition-colors hover:border-foreground"
                >
                  <div className="aspect-[4/5] w-full overflow-hidden bg-neutral-100">
                    <ProductImage src={p.image} alt={p.name} ratio="4/5" fit="cover" />
                  </div>
                  <div className="p-3">
                    <p className="truncate text-xs font-medium text-foreground group-hover:underline">
                      {p.name}
                    </p>
                    <p className="mt-1 text-xs tabular-nums text-muted-foreground">
                      {formatBDT(p.price_bdt)}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="mt-12 flex justify-center gap-3">
          <Link
            to="/shop"
            className="btn-elenorm-outline min-h-[44px] py-3 px-8 text-xs uppercase tracking-[0.15em] inline-flex items-center justify-center touch-manipulation"
          >
            Continue Shopping
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
