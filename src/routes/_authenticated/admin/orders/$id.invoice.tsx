/**
 * Printable order documents (invoice, packing slip, receipt, shipping label).
 *
 * Admin route file. Only staff can reach it (protected by the
 * _authenticated layout at src/routes/_authenticated/route.tsx).
 *
 * The path stays `/admin/orders/$id/invoice` for backward compatibility with
 * existing deep links; the document kind is chosen through search params:
 *
 *   ?kind=invoice | packing_slip | receipt | shipping_label   (default invoice)
 *   ?combo=1        print invoice + packing slip in one job
 *   ?paper=a4|a5|letter|label_4x6|thermal_80                  (override)
 *   ?notes=1        include internal fulfilment notes
 *   ?autoprint=1    open the browser print dialog once rendered
 *
 * All layout comes from the reusable document engine — this route only loads
 * live order data, emits models and mounts `DocumentView`.
 */
import { createFileRoute, Link } from "@tanstack/react-router";
import { adminErrorComponent, AdminNotFound } from "@/components/patterns/admin/AdminRouteBoundary";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { useFeatureFlag } from "@/hooks/use-feature-flag";
import { adminGetOrder } from "@/lib/admin.functions";
import { DEFAULT_SETTINGS, settingsQueryOptions } from "@/lib/settings";
import {
  PAPER_ORDER,
  PAPER_SIZES,
  documentFilename,
  emitOrderDocument,
  getPaper,
  kindConfig,
  paginateDocument,
  printDocument,
  resolveDocumentSettings,
  type DocumentKind,
  type DocumentSectionKey,
  type OrderRow,
  type PaperSizeId,
} from "@/lib/documents";
import {
  DocumentPrintStyles,
  DocumentStack,
  DocumentView,
  DocumentZoom,
  resolveSections,
} from "@/components/documents";


/** Kinds this route can emit from an order row. */
const ORDER_KINDS: DocumentKind[] = ["invoice", "packing_slip", "receipt", "shipping_label"];

/** Screen-only preview zoom. */
type ZoomLevel = "fit" | "0.5" | "0.75" | "1";

const KIND_LABELS: Record<string, string> = {
  invoice: "Invoice",
  packing_slip: "Packing slip",
  receipt: "Receipt",
  shipping_label: "Shipping label",
};

type DocSearch = {
  kind: DocumentKind;
  combo: boolean;
  paper: PaperSizeId | "";
  notes: boolean;
  autoprint: boolean;
};

export const Route = createFileRoute("/_authenticated/admin/orders/$id/invoice")({
  validateSearch: (search: Record<string, unknown>): DocSearch => {
    const kind = String(search.kind ?? "invoice") as DocumentKind;
    const paper = String(search.paper ?? "");
    const flag = (v: unknown) => v === true || v === "1" || v === "true";
    return {
      kind: ORDER_KINDS.includes(kind) ? kind : "invoice",
      combo: flag(search.combo),
      paper: (paper in PAPER_SIZES ? paper : "") as PaperSizeId | "",
      notes: flag(search.notes),
      autoprint: flag(search.autoprint),
    };
  },
  head: () => ({
    meta: [{ title: "Order document — ELENORM" }, { name: "robots", content: "noindex" }],
  }),
  component: OrderDocumentPage,
  errorComponent: adminErrorComponent("order document"),
  notFoundComponent: AdminNotFound,
});

function OrderDocumentPage() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const get = useServerFn(adminGetOrder);
  const [order, setOrder] = useState<OrderRow | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const settings = useQuery(settingsQueryOptions).data ?? DEFAULT_SETTINGS;
  const printed = useRef(false);
  // Preview zoom is screen-only; paper output is never affected. "Fit width"
  // keeps a 210mm sheet readable on a phone without reflowing the layout.
  const [zoom, setZoom] = useState<ZoomLevel>("fit");

  useEffect(() => {
    let cancelled = false;
    get({ data: { id } })
      .then((o) => {
        if (!cancelled) setOrder(o as unknown as OrderRow);
      })
      .catch((e) => {
        if (!cancelled) setErr(e instanceof Error ? e.message : "Failed to load");
      });
    return () => {
      cancelled = true;
    };
  }, [id, get]);

  const documents = useMemo(
    () => resolveDocumentSettings(settings.documents),
    [settings.documents],
  );

  // Two independent switches gate the QR block: Settings → Integrations →
  // "Invoice tracking QR code" and the `admin_invoice_qr` feature flag.
  const qrFlagOn = useFeatureFlag("admin_invoice_qr").enabled;
  const qrAllowed =
    qrFlagOn && (settings.integrations ?? DEFAULT_SETTINGS.integrations).qr_codes !== false;

  // Combined jobs print the packing slip on the primary document's paper so a
  // single `@page` rule governs the whole job.
  const kinds: DocumentKind[] = search.combo
    ? [search.kind, search.kind === "packing_slip" ? "invoice" : "packing_slip"]
    : [search.kind];

  const models = useMemo(() => {
    if (!order) return [];
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return kinds.map((kind) =>
      emitOrderDocument({ kind, order, settings, documents, origin }),
    );
  }, [order, settings, documents, kinds.join(",")]);

  const paper = getPaper(search.paper || kindConfig(documents, search.kind).paper);

  // Print-time section overrides (also feeds the page-count estimate).
  const sectionOverrides: Partial<Record<DocumentSectionKey, boolean>> = useMemo(
    () => ({
      ...(qrAllowed ? {} : { qr: false }),
      ...(search.notes ? { internal_notes: true } : {}),
    }),
    [qrAllowed, search.notes],
  );



  /** Page count of the whole job — drives the "n pages" hint in the toolbar. */
  const pageCount = useMemo(
    () =>
      models.reduce((sum, model) => {
        const cfg = kindConfig(documents, model.kind);
        return (
          sum +
          paginateDocument({
            lines: model.lines,
            paper,
            compact: cfg.template === "compact" || paper.narrow,
            itemImages: Boolean(
              resolveSections(documents, model.kind, sectionOverrides).items_images,
            ),
            hasTail: model.kind !== "shipping_label",
            hasFooter: true,
          }).total
        );
      }, 0),
    [models, documents, paper, sectionOverrides],
  );

  /** Filename the browser suggests in the "Save as PDF" dialog. */
  const pdfName = models.length
    ? documentFilename({
        recordNumber: models[0].record_number,
        kind: search.combo ? "documents" : search.kind,
      })
    : "document";

  const print = () => printDocument({ filename: pdfName, delayMs: 60 });

  // Autoprint fires once, after the first paint that has both models and
  // settings, so codes and images are in the DOM before the dialog opens.
  useEffect(() => {
    if (!search.autoprint || printed.current || !models.length) return;
    printed.current = true;
    return printDocument({ filename: pdfName, delayMs: 350 });
  }, [search.autoprint, models.length, pdfName]);


  if (err) {
    return <div className="p-8 text-sm text-destructive">Could not load this order: {err}</div>;
  }

  if (!order || !models.length) {
    return (
      <div className="p-8 text-xs uppercase tracking-[0.2em] text-muted-foreground">
        Preparing document…
      </div>
    );
  }

  const set = (patch: Partial<DocSearch>) =>
    navigate({
      search: (prev: DocSearch) => ({ ...prev, ...patch, autoprint: false }),
      replace: true,
    });

  return (
    <div className="min-h-screen bg-neutral-100 print:bg-white">
      <div className="doc-screen-only sticky top-0 z-10 border-b border-border bg-white">
        <div className="mx-auto max-w-5xl px-3 py-2.5 sm:px-4 sm:py-3">
          {/* Row 1 — back navigation + identity + primary action */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 sm:gap-3">
              <Link
                to="/admin/orders/$id"
                params={{ id }}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 border border-border px-2.5 text-[11px] uppercase tracking-[0.12em] text-foreground hover:bg-neutral-100 sm:px-3"
              >
                <ArrowLeft size={14} aria-hidden />
                <span className="hidden sm:inline">Back to order</span>
                <span className="sm:hidden">Order</span>
              </Link>
              <div className="min-w-0">
                <div className="truncate text-[11px] uppercase tracking-[0.2em] text-muted-foreground sm:text-xs">
                  {KIND_LABELS[search.kind]} · {models[0].record_number}
                </div>
                <div className="mt-0.5 text-[10px] uppercase tracking-[0.16em] text-muted-foreground/70">
                  {paper.label} · {pageCount} {pageCount === 1 ? "page" : "pages"}
                </div>
              </div>
            </div>
            <button
              onClick={print}
              title={`Saves as ${pdfName}.pdf when you choose "Save as PDF"`}
              className="inline-flex h-10 shrink-0 items-center gap-2 border border-foreground bg-foreground px-3 text-[11px] uppercase tracking-[0.15em] text-background hover:opacity-90 sm:px-4"
            >
              <Printer size={12} />
              <span className="hidden sm:inline">Print / Save PDF</span>
              <span className="sm:hidden">Print</span>
            </button>
          </div>

          {/* Row 2 — document kind, horizontally scrollable on narrow screens */}
          <div className="-mx-3 mt-2.5 overflow-x-auto px-3 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex w-max items-center gap-1.5">
              {ORDER_KINDS.map((k) => (
                <button
                  key={k}
                  onClick={() => set({ kind: k, paper: "" })}
                  aria-pressed={search.kind === k}
                  className={`h-9 shrink-0 border px-3 text-[11px] uppercase tracking-[0.15em] ${
                    search.kind === k
                      ? "border-foreground bg-foreground text-background"
                      : "border-border hover:bg-neutral-100"
                  }`}
                >
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
          </div>

          {/* Row 3 — output options */}
          <div className="-mx-3 mt-1.5 overflow-x-auto px-3 pb-0.5 sm:mx-0 sm:px-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex w-max items-center gap-1.5">
              <select
                value={search.paper || paper.id}
                onChange={(e) => set({ paper: e.target.value as PaperSizeId })}
                aria-label="Paper size"
                className="h-9 shrink-0 border border-border bg-white px-2 text-[11px] uppercase tracking-[0.12em]"
              >
                {PAPER_ORDER.map((p) => (
                  <option key={p} value={p}>
                    {PAPER_SIZES[p].label}
                  </option>
                ))}
              </select>

              <select
                value={zoom}
                onChange={(e) => setZoom(e.target.value as ZoomLevel)}
                aria-label="Preview zoom"
                className="h-9 shrink-0 border border-border bg-white px-2 text-[11px] uppercase tracking-[0.12em]"
              >
                <option value="fit">Fit width</option>
                <option value="0.5">50%</option>
                <option value="0.75">75%</option>
                <option value="1">100%</option>
              </select>

              <label className="inline-flex h-9 shrink-0 items-center gap-2 border border-border px-3 text-[11px] uppercase tracking-[0.12em]">
                <input
                  type="checkbox"
                  checked={search.combo}
                  onChange={(e) => set({ combo: e.target.checked })}
                />
                Both
              </label>

              <label className="inline-flex h-9 shrink-0 items-center gap-2 border border-border px-3 text-[11px] uppercase tracking-[0.12em]">
                <input
                  type="checkbox"
                  checked={search.notes}
                  onChange={(e) => set({ notes: e.target.checked })}
                />
                Internal notes
              </label>
            </div>
          </div>
        </div>
      </div>

      <DocumentStack>
        {models.map((model) => (
          <DocumentZoom
            key={model.kind}
            paper={paper}
            zoom={zoom === "fit" ? "fit" : Number(zoom)}
          >
            <DocumentView
              model={model}
              settings={documents}
              paperOverride={paper.id}
              sectionOverrides={sectionOverrides}
            />
          </DocumentZoom>
        ))}
      </DocumentStack>


      <DocumentPrintStyles paper={paper} theme={documents.theme} />
    </div>
  );
}
