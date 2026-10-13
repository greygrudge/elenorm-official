/**
 * Order confirmation / details page shown right after checkout and from the account page.
 *
 * This is a route file. TanStack Router picks it up automatically
 * because it lives in src/routes/. The Route export below defines
 * the URL, the page's <head> tags, and the component to render.
 */
import { RouteErrorFallback } from "@/components/route-fallbacks";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useState } from "react";
import { Check, CheckCircle2, Copy, PackageCheck, PhoneCall, Truck } from "lucide-react";
import { Header, Footer } from "@/components/site-chrome";
import { OrderPageSkeleton } from "@/components/motion";
import { CheckoutSteps } from "@/components/checkout-steps";
import { getOrder } from "@/lib/orders.functions";
import { formatBDT } from "@/lib/format";
import { ReturnRequestForm } from "@/components/return-request-form";
import { OrderHelpCard } from "@/components/order-help-card";
import { ProductImage } from "@/components/product-image";
import { toast } from "sonner";

type TimelineStage = "placed" | "confirmed" | "shipped" | "delivered";

const TIMELINE: {
  key: TimelineStage;
  title: string;
  body: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}[] = [
  {
    key: "placed",
    title: "Order placed",
    body: "We received your order and sent a confirmation to your inbox.",
    icon: CheckCircle2,
  },
  {
    key: "confirmed",
    title: "Confirmation call",
    body: "Our team rings within a few hours to confirm your address and items.",
    icon: PhoneCall,
  },
  {
    key: "shipped",
    title: "Handed to Pathao",
    body: "Packed with care and dispatched within one working day.",
    icon: PackageCheck,
  },
  {
    key: "delivered",
    title: "Delivered to your door",
    body: "Dhaka: 4–5 days. Outside Dhaka: 5–7 days.",
    icon: Truck,
  },
];

function currentStageIndex(status: string): number {
  const s = (status || "").toLowerCase();
  if (["delivered", "completed"].includes(s)) return 3;
  if (["shipped", "in_transit", "dispatched", "out_for_delivery"].includes(s)) return 2;
  if (["confirmed", "processing", "packed", "ready_to_ship"].includes(s)) return 1;
  return 0;
}

function isDeliveredStatus(status: string): boolean {
  return currentStageIndex(status) === TIMELINE.length - 1;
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
      { name: "robots", content: "noindex" },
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
  const [copied, setCopied] = useState(false);
  const delivered = isDeliveredStatus(order.status);
  // Show the real payment method on the total row instead of assuming COD.
  const paymentLabel = (() => {
    const m = (order.payment_method ?? "").toLowerCase();
    if (!m) return "";
    if (m === "cod" || m.includes("cash")) return "COD";
    return m.charAt(0).toUpperCase() + m.slice(1);
  })();

  async function copyOrderNumber() {
    try {
      await navigator.clipboard.writeText(order.order_number);
      setCopied(true);
      toast.success("Order number copied");
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Couldn't copy — long-press to select.");
    }
  }

  return (

    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <Header />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6 md:py-20">
        <CheckoutSteps current="confirm" />
        <div className="mt-6 border border-border p-8 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center border border-border">
            <CheckCircle2 size={22} strokeWidth={1.5} />
          </div>
          <p className="mt-5 text-xs uppercase tracking-[0.25em] text-muted-foreground">
            {delivered ? "Order Delivered" : "Order Placed"}
          </p>
          <h1 className="mt-2 text-3xl font-medium">
            {delivered ? "Delivered" : "Thank you"}
          </h1>
          <p className="mt-3 text-sm text-muted-foreground">
            {delivered
              ? "Your order has been delivered. Thank you for shopping with ELENORM."
              : "We'll call to confirm shortly. A copy of your order is on its way to your inbox."}
          </p>
          <div className="mx-auto mt-5 inline-flex items-center gap-2 border border-border px-3 py-2 text-xs">
            <span className="uppercase tracking-[0.15em] text-muted-foreground">Order</span>
            <span className="font-mono">{order.order_number}</span>
            <button
              type="button"
              onClick={copyOrderNumber}
              aria-label="Copy order number"
              className="motion-press motion-focus-ring ml-1 grid h-6 w-6 place-items-center transition-colors hover:bg-muted"
            >
              <Copy size={12} />
            </button>
            <span aria-live="polite" className="min-w-[3.25rem] text-left text-[10px] uppercase tracking-[0.15em]">
              {copied ? "Copied" : ""}
            </span>
          </div>
        </div>

        <section className="mt-8 border border-border p-6">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">
              Order progress
            </p>
            <span className="inline-flex items-center gap-1.5 border border-border px-2 py-1 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
              <Truck size={11} strokeWidth={1.6} /> Pathao
            </span>
          </div>
          {(() => {
            const activeIdx = currentStageIndex(order.status);
            const isDelivered = activeIdx === TIMELINE.length - 1;
            return (
              <ol className="mt-6 space-y-6">
                {TIMELINE.map((step, i) => {
                  const done = isDelivered ? i <= activeIdx : i < activeIdx;
                  const active = !isDelivered && i === activeIdx;
                  const Icon = step.icon;
                  return (
                    <li key={step.key} className="relative flex gap-4">
                      {i < TIMELINE.length - 1 && (
                        <span
                          aria-hidden
                          className={`absolute left-[17px] top-9 h-[calc(100%-8px)] w-px ${
                            done ? "bg-foreground" : "bg-border"
                          }`}
                        />
                      )}
                      <div
                        className={`relative grid h-9 w-9 shrink-0 place-items-center border transition-colors ${
                          done
                            ? "border-foreground bg-foreground text-background"
                            : active
                              ? "border-foreground text-foreground"
                              : "border-border text-muted-foreground"
                        }`}
                      >
                        {done ? (
                          <Check size={14} strokeWidth={2.4} />
                        ) : (
                          <Icon size={15} strokeWidth={1.6} />
                        )}
                        {active && (
                          <span
                            aria-hidden
                            className="absolute inset-0 -m-1 animate-ping border border-foreground/40"
                          />
                        )}
                      </div>
                      <div className="pt-1">
                        <p
                          className={`text-sm ${
                            done || active ? "font-medium" : "text-muted-foreground"
                          }`}
                        >
                          {step.title}
                          {active && (
                            <span className="ml-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                              · In progress
                            </span>
                          )}
                          {isDelivered && i === activeIdx && (
                            <span className="ml-2 text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
                              · Completed
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">{step.body}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            );
          })()}
          <div className="mt-6 border-t border-border pt-4">
            <Link
              to="/track-order"
              className="text-xs uppercase tracking-[0.15em] underline underline-offset-4 hover:no-underline"
            >
              Track this order →
            </Link>
          </div>
        </section>

        <OrderHelpCard
          orderNumber={order.order_number}
          createdAt={order.created_at}
          area={order.area}
          delivered={delivered}
        />

        <div className="mt-8 flex flex-col gap-3 border border-border p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Invoice</p>
            <p className="mt-2 text-sm text-muted-foreground">
              Your invoice is generated automatically and always shows the latest order and payment
              status.
            </p>
          </div>
          <Link
            to="/order/$id/invoice"
            params={{ id: order.id }}
            className="btn-elenorm shrink-0 text-center"
          >
            View invoice
          </Link>
        </div>

        {order.pathao_tracking_url && (
          <div className="mt-8 flex flex-col gap-3 border border-border p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Shipment</p>
              <p className="mt-2 text-sm text-muted-foreground">
                Your parcel is with the courier
                {order.pathao_status ? ` · ${order.pathao_status.replace(/_/g, " ")}` : ""}. Follow it
                live any time.
              </p>
            </div>
            <a
              href={order.pathao_tracking_url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-elenorm shrink-0 text-center"
            >
              Track shipment
            </a>
          </div>
        )}


        <div className="mt-8 border border-border">
          <div className="border-b border-border p-5">
            <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Items</p>
            <ul className="mt-4 space-y-4 text-sm">
              {order.order_items?.map((i: any, idx: number) => (
                <li key={idx} className="flex items-center gap-3">
                  <div className="w-14 shrink-0">
                    <ProductImage src={i.image_snapshot} alt={i.name_snapshot} ratio="4/5" fit="contain" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate">{i.name_snapshot}</p>
                    <p className="mt-0.5 text-xs uppercase tracking-[0.1em] text-muted-foreground">
                      Size {i.size_snapshot}
                      {i.color_snapshot ? ` · ${i.color_snapshot}` : ""} · Qty {i.qty}
                    </p>
                  </div>
                  <span className="shrink-0 tabular-nums">
                    {formatBDT(i.price_snapshot * i.qty)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-2 p-5 text-sm">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatBDT(order.subtotal_bdt)}</span>
            </div>
            <div className="flex justify-between">
              <span>Delivery ({order.area === "dhaka" ? "Inside Dhaka" : "Outside Dhaka"})</span>
              <span className="tabular-nums">{formatBDT(order.delivery_fee_bdt)}</span>
            </div>
            {Number(order.discount_bdt) > 0 && (
              <div className="flex justify-between">
                <span>Discount</span>
                <span className="tabular-nums">−{formatBDT(order.discount_bdt)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-2 text-base font-medium">
              <span>Total{paymentLabel ? ` (${paymentLabel})` : ""}</span>
              <span className="tabular-nums">{formatBDT(order.total_bdt)}</span>
            </div>
          </div>
        </div>

        <div className="mt-8 border border-border p-5 text-sm">
          <p className="text-xs uppercase tracking-[0.15em] text-muted-foreground">Delivery to</p>
          <p className="mt-2">{order.customer_first_name}</p>
          <p className="text-muted-foreground">{order.masked_address}</p>
          {order.pathao_city_name && (
            <p className="mt-1 text-muted-foreground">
              {order.pathao_city_name}
              {order.pathao_zone_name ? ` · ${order.pathao_zone_name}` : ""}
              {order.pathao_area_name ? ` · ${order.pathao_area_name}` : ""}
            </p>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            Contact details are hidden here for your privacy. Use the tracking page with your email
            or phone to see full details.
          </p>
        </div>


        {order.status === "delivered" &&
          (order.order_items ?? []).some((i: any) => i.product_id && i.products?.slug) && (
            <div className="mt-8 border border-border p-5">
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
                    <span className="truncate text-sm">{i.name_snapshot}</span>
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

        <ReturnRequestForm orderId={order.id} eligible={order.status === "delivered"} />

        <div className="mt-10 flex justify-center gap-3">
          <Link to="/shop" className="btn-elenorm-outline">
            Continue Shopping
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
