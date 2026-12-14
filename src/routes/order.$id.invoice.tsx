/**
 * Public customer invoice.
 *
 * Auto-generated for every order from the live order row — there is nothing to
 * "issue": opening the link renders the current state of the order. The page
 * polls the order every 15 seconds (and on tab focus / reconnect), so when
 * staff change the order or payment status the invoice, PAID stamp and balance
 * due update without a manual reload.
 *
 * Layout is the shared document engine, so the customer copy is identical to
 * the staff invoice minus internal-only sections.
 */
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer, RefreshCw } from "lucide-react";
import { RouteErrorFallback } from "@/components/route-fallbacks";
import { Header, Footer } from "@/components/site-chrome";
import { getPublicOrderInvoice } from "@/lib/public-invoice.functions";
import {
  documentFilename,
  emitOrderDocument,
  getPaper,
  kindConfig,
  printDocument,
} from "@/lib/documents";
import {
  DocumentPrintStyles,
  DocumentStack,
  DocumentView,
  DocumentZoom,
} from "@/components/documents";

export const Route = createFileRoute("/order/$id/invoice")({
  loader: async ({ params }) => {
    const payload = await getPublicOrderInvoice({ data: { id: params.id } });
    if (!payload) throw notFound();
    return payload;
  },
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData
          ? `Invoice ${loaderData.order.order_number} — ELENORM`
          : "Invoice — ELENORM",
      },
      {
        name: "description",
        content: "Your ELENORM invoice — items, totals and live payment status.",
      },
      { property: "og:title", content: "Order invoice — ELENORM" },
      {
        property: "og:description",
        content: "Your ELENORM invoice with current order and payment status.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PublicInvoicePage,
  errorComponent: ({ error, reset }) => <RouteErrorFallback error={error} reset={reset} />,
  notFoundComponent: () => (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex flex-1 items-center justify-center px-4 py-20 text-center">
        <div>
          <h1 className="text-2xl font-medium">Invoice not found</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            This invoice link is invalid or the order no longer exists.
          </p>
          <Link to="/track-order" className="btn-elenorm mt-6">
            Track an order
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  ),
});

function PublicInvoicePage() {
  const { id } = Route.useParams();
  const initial = Route.useLoaderData();
  const fetchInvoice = useServerFn(getPublicOrderInvoice);

  // Live refresh: any staff-side status/payment change lands here within 15s,
  // instantly when the customer returns to the tab.
  const { data, isFetching, refetch } = useQuery({
    queryKey: ["public-invoice", id],
    queryFn: () => fetchInvoice({ data: { id } }),
    initialData: initial,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    staleTime: 0,
  });

  const payload = data ?? initial;
  const { order, documents, settings } = payload;

  const model = useMemo(
    () =>
      emitOrderDocument({
        kind: "invoice",
        order,
        settings,
        documents,
        origin: typeof window !== "undefined" ? window.location.origin : "",
      }),
    [order, settings, documents],
  );

  const paper = getPaper(kindConfig(documents, "invoice").paper);
  const pdfName = documentFilename({ recordNumber: model.record_number, kind: "invoice" });
  const print = () => printDocument({ filename: pdfName, delayMs: 60 });

  const updated = new Date(payload.fetched_at);

  return (
    <div className="min-h-screen bg-neutral-100 print:bg-white">
      <div className="doc-screen-only sticky top-0 z-10 border-b border-border bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-3 py-2.5 sm:px-4 sm:py-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            <Link
              to="/order/$id"
              params={{ id }}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 border border-border px-2.5 text-[11px] uppercase tracking-[0.12em] text-foreground hover:bg-neutral-100 sm:px-3"
            >
              <ArrowLeft size={14} aria-hidden />
              <span className="hidden sm:inline">Back to order</span>
              <span className="sm:hidden">Order</span>
            </Link>
            <div className="min-w-0">
              <div className="truncate text-[11px] uppercase tracking-[0.2em] text-muted-foreground sm:text-xs">
                Invoice · {model.record_number}
              </div>
              <div className="mt-0.5 truncate text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
                {model.status.order || "Pending"} · {model.status.payment || "Pending"} · live
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => refetch()}
              aria-label="Refresh invoice"
              className="inline-flex h-10 items-center gap-2 border border-border px-2.5 text-[11px] uppercase tracking-[0.12em] hover:bg-neutral-100 sm:px-3"
            >
              <RefreshCw size={13} className={isFetching ? "animate-spin" : ""} aria-hidden />
              <span className="hidden sm:inline">
                {updated.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
              </span>
            </button>
            <button
              type="button"
              onClick={print}
              className="inline-flex h-10 items-center gap-2 border border-foreground bg-foreground px-3 text-[11px] uppercase tracking-[0.15em] text-background hover:opacity-90 sm:px-4"
            >
              <Printer size={12} aria-hidden />
              <span className="hidden sm:inline">Print / Save PDF</span>
              <span className="sm:hidden">Print</span>
            </button>
          </div>
        </div>
      </div>

      <DocumentPrintStyles paper={paper} theme={documents.theme} />
      <div data-clarity-mask="true" className="py-4 sm:py-8 print:p-0">
        <DocumentStack>
          <DocumentZoom paper={paper} zoom="fit">
            <DocumentView
              model={model}
              settings={documents}
              sectionOverrides={{ internal_notes: false }}
            />
          </DocumentZoom>
        </DocumentStack>
      </div>
    </div>
  );
}
