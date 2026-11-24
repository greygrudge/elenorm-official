/**
 * Document render primitives.
 *
 * `DocumentSheet` owns the physical page frame (paper size, margins, base font,
 * theme colours) and injects the print stylesheet for the active paper spec.
 * Everything inside it is plain HTML styled with inline styles + CSS variables
 * so print and PDF export are deterministic — no Tailwind purge surprises, no
 * dependency on the app's theme tokens (documents are always black on white).
 *
 * Templates never touch order rows: they consume a `DocumentModel` and compose
 * the primitives below. That is what keeps new document kinds cheap.
 *
 * Shared React module (client + SSR safe).
 */
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getPaper,
  makeBarcodeSvg,
  makeQrDataUrl,
  type DocumentFontId,
  type DocumentLine,
  type DocumentModel,
  type DocumentParty,
  type DocumentSettings,
  type DocumentTheme,
  type DocumentTotals,
  type PaperSpec,
} from "@/lib/documents";

const BRAND_LOGO_URL = "https://assets.elenormbd.shop/brand/elenorm-logo.jpeg";

/* ------------------------------------------------------------------ fonts */

const FONT_STACKS: Record<DocumentFontId, string> = {
  poppins: "'Poppins', 'Helvetica Neue', Arial, sans-serif",
  inter: "'Inter', 'Helvetica Neue', Arial, sans-serif",
  system:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
};

export function fontStack(id: DocumentFontId | string | undefined): string {
  return FONT_STACKS[(id ?? "poppins") as DocumentFontId] ?? FONT_STACKS.poppins;
}

/* ------------------------------------------------------------- money utils */

/** Money formatter bound to the document currency (never the live store one). */
export function makeMoney(symbol: string) {
  return (amount: number): string =>
    `${symbol}${Math.round(Number(amount) || 0).toLocaleString("en-BD")}`;
}

export function formatDocDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/* ------------------------------------------------------------------ sheet */

export type DocumentSheetProps = {
  paper: PaperSpec;
  theme: DocumentTheme;
  /** Screen-only class hook (print styles come from the injected stylesheet). */
  className?: string;
  children: ReactNode;
};

/**
 * One physical page frame. Multiple sheets can be stacked (invoice + packing
 * slip) and each breaks onto its own printed page.
 */
export function DocumentSheet({ paper, theme, className, children }: DocumentSheetProps) {
  const style: CSSProperties = {
    width: `${paper.width_mm}mm`,
    minHeight: paper.continuous ? undefined : `${paper.height_mm}mm`,
    paddingTop: `${paper.margin_mm.top}mm`,
    paddingRight: `${paper.margin_mm.right}mm`,
    paddingBottom: `${paper.margin_mm.bottom}mm`,
    paddingLeft: `${paper.margin_mm.left}mm`,
    fontFamily: fontStack(theme.body_font),
    fontSize: `${theme.base_pt || paper.base_pt}pt`,
    lineHeight: 1.45,
    color: theme.ink,
    background: "#ffffff",
    boxSizing: "border-box",
    maxWidth: "100%",
    // Column flow lets the page counter stick to the bottom of a fixed sheet.
    display: "flex",
    flexDirection: "column",
  };
  return (
    <section
      className={`doc-sheet${className ? ` ${className}` : ""}`}
      data-paper={paper.id}
      style={style}
    >
      {children}
    </section>
  );
}

/** Print stylesheet for the active paper spec. Render once per print view. */
export function DocumentPrintStyles({ paper, theme }: { paper: PaperSpec; theme: DocumentTheme }) {
  const size = paper.continuous
    ? `${paper.width_mm}mm auto`
    : `${paper.width_mm}mm ${paper.height_mm}mm`;
  return (
    <style>{`
      @page { size: ${size}; margin: 0; }
      .doc-sheet { --doc-ink: ${theme.ink}; --doc-muted: ${theme.muted}; --doc-accent: ${theme.accent}; box-shadow: 0 1px 3px rgba(0,0,0,0.10); }
      .doc-sheet, .doc-sheet * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .doc-display { font-family: ${fontStack(theme.display_font)}; }
      .doc-table { width: 100%; border-collapse: collapse; }
      .doc-table thead { display: table-header-group; }
      .doc-table tfoot { display: table-footer-group; }
      .doc-table tr, .doc-avoid-break { break-inside: avoid; page-break-inside: avoid; }
      @media print {
        html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; }
        .doc-screen-only { display: none !important; }
        .doc-stack { gap: 0 !important; padding: 0 !important; background: #fff !important; }
        .doc-sheet { box-shadow: none !important; margin: 0 !important; break-after: page; page-break-after: always; }
        /* Only the very last sheet of the whole job avoids a trailing blank page. */
        .doc-stack > :last-child .doc-sheet:last-of-type { break-after: auto; page-break-after: auto; }
        /* Screen zoom must never reach paper. */
        .doc-zoom-outer { height: auto !important; overflow: visible !important; }
        .doc-zoom-mid { width: auto !important; height: auto !important; margin: 0 !important; }
        .doc-zoom-inner { transform: none !important; width: auto !important; }
      }

    `}</style>
  );
}

/** Screen wrapper that centres sheets on a neutral backdrop. */
export function DocumentStack({ children }: { children: ReactNode }) {
  return (
    <div
      className="doc-stack flex flex-col items-center gap-4 bg-neutral-100 p-3 sm:gap-6 sm:p-6 print:bg-white"
      style={{ minHeight: "100%" }}
    >
      {children}
    </div>
  );
}

/** CSS pixels per millimetre (CSS defines 1in = 96px). */
const PX_PER_MM = 96 / 25.4;

/**
 * Screen-only zoom frame.
 *
 * A sheet is sized in physical millimetres, so on a phone an A4 page is ~2×
 * wider than the viewport. Rather than let it overflow (or reflow the paper,
 * which would make the preview lie about the printed result), the sheet is
 * scaled with a transform: geometry stays exact, only the on-screen size
 * changes. Print styles above reset the transform, so paper is unaffected.
 *
 * `zoom = "fit"` scales the page down to the available width (never up).
 */
export function DocumentZoom({
  paper,
  zoom,
  children,
}: {
  paper: PaperSpec;
  zoom: number | "fit";
  children: ReactNode;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [naturalHeight, setNaturalHeight] = useState(0);

  const sheetPx = paper.width_mm * PX_PER_MM;

  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const measure = () => {
      const avail = el.clientWidth;
      if (avail > 0) setContainerWidth(avail);
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Before the first measurement assume the sheet must shrink, so a phone never
  // paints one frame of an overflowing A4 page.
  const fitScale = containerWidth > 0 ? Math.min(1, containerWidth / sheetPx) : 0.28;
  const scale = zoom === "fit" ? fitScale : zoom;

  useEffect(() => {
    const el = inner.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setNaturalHeight(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [children]);

  // Scaled footprint the sheet occupies on screen. The middle wrapper owns this
  // box so the transformed sheet can be centred without over-constrained
  // `margin: auto` (which collapses to 0 when the child is wider than its
  // parent — that was what pushed pages off the right edge on phones).
  const scaledWidth = sheetPx * scale;
  const scaledHeight = naturalHeight ? naturalHeight * scale : undefined;
  const overflowsX = scaledWidth > containerWidth + 1;

  return (
    <div
      ref={outer}
      className="doc-zoom-outer w-full"
      style={{
        overflowX: overflowsX ? "auto" : "hidden",
        overflowY: "hidden",
        WebkitOverflowScrolling: "touch",
      }}
    >
      <div
        className="doc-zoom-mid"
        style={{
          width: scaledWidth,
          height: scaledHeight,
          margin: "0 auto",
        }}
      >
        <div
          ref={inner}
          className="doc-zoom-inner"
          style={{
            width: `${paper.width_mm}mm`,
            transform: scale === 1 ? undefined : `scale(${scale})`,
            transformOrigin: "top left",
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- primitives */

const label: CSSProperties = {
  fontSize: "0.72em",
  letterSpacing: "0.22em",
  textTransform: "uppercase",
};

export function DocLabel({ children, muted }: { children: ReactNode; muted: string }) {
  return <div style={{ ...label, color: muted }}>{children}</div>;
}

export function DocumentHeader({
  model,
  settings,
  showLogo,
}: {
  model: DocumentModel;
  settings: DocumentSettings;
  showLogo: boolean;
}) {
  const { theme, company } = settings;
  const monogram = (model.seller.name || "E").trim().charAt(0).toUpperCase();
  // Brand logo lives in the project's own Cloudflare R2 bucket (public CDN host).
  const logoUrl = company.logo_url || BRAND_LOGO_URL;
  return (
    <header
      className="doc-avoid-break"
      style={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: "8mm",
        borderBottom: `1.5pt solid ${theme.accent}`,
        paddingBottom: "4mm",
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: "4mm", minWidth: 0 }}>
        {showLogo ? (
          <img
            src={logoUrl}
            alt={model.seller.name}
            style={{
              height: `${company.logo_height_mm || 12}mm`,
              width: `${company.logo_height_mm || 12}mm`,
              objectFit: "contain",
              flexShrink: 0,
            }}
            onError={(e) => {
              // Falls back to the monogram square if the logo image fails to load.
              const target = e.currentTarget;
              target.style.display = "none";
              const fallback = document.createElement("div");
              fallback.className = "doc-display";
              fallback.style.height = `${company.logo_height_mm || 12}mm`;
              fallback.style.width = `${company.logo_height_mm || 12}mm`;
              fallback.style.display = "flex";
              fallback.style.alignItems = "center";
              fallback.style.justifyContent = "center";
              fallback.style.background = theme.ink;
              fallback.style.color = "#fff";
              fallback.style.fontSize = "1.5em";
              fallback.style.fontWeight = "600";
              fallback.textContent = monogram;
              target.parentElement?.appendChild(fallback);
            }}
          />
        ) : null}
        <div style={{ minWidth: 0 }}>
          <div
            className="doc-display"
            style={{ fontSize: "1.3em", fontWeight: 600, letterSpacing: "0.24em" }}
          >
            {model.seller.name.toUpperCase()}
          </div>
          <div style={{ marginTop: "1mm", color: theme.muted, fontSize: "0.86em" }}>
            {model.seller.lines.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
            {model.seller.email ? <div>{model.seller.email}</div> : null}
          </div>
        </div>
      </div>
      <div style={{ textAlign: "right", minWidth: "50mm" }}>
        <DocLabel muted={theme.muted}>{model.title}</DocLabel>
        <div
          className="doc-display"
          style={{ fontSize: "1.7em", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
        >
          {model.number}
        </div>
        <div style={{ color: theme.muted, fontSize: "0.86em", marginTop: "1mm" }}>
          {formatDocDate(model.issued_at)}
        </div>
      </div>
    </header>
  );
}

export function PartyBlock({ party, theme }: { party: DocumentParty; theme: DocumentTheme }) {
  return (
    <div className="doc-avoid-break" style={{ minWidth: 0 }}>
      <DocLabel muted={theme.muted}>{party.label}</DocLabel>
      <div style={{ marginTop: "1.5mm", fontWeight: 600 }}>{party.name}</div>
      <div style={{ color: theme.muted, whiteSpace: "pre-line" }}>
        {party.lines.map((l, i) => (
          <div key={i}>{l}</div>
        ))}
      </div>
    </div>
  );
}

export function MetaTable({ model, theme }: { model: DocumentModel; theme: DocumentTheme }) {
  return (
    <table className="doc-table doc-avoid-break" style={{ fontSize: "0.9em" }}>
      <tbody>
        {model.meta.map((f) => (
          <tr key={f.label}>
            <td style={{ ...label, color: theme.muted, padding: "0.6mm 0", whiteSpace: "nowrap" }}>
              {f.label}
            </td>
            <td style={{ padding: "0.6mm 0", textAlign: "right" }}>{f.value || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function PaidStamp({ model, theme }: { model: DocumentModel; theme: DocumentTheme }) {
  return (
    <div
      aria-hidden
      className="doc-avoid-break"
      style={{
        display: "inline-block",
        border: `2pt solid ${theme.ink}`,
        padding: "1mm 4mm",
        fontWeight: 700,
        letterSpacing: "0.24em",
        textTransform: "uppercase",
        opacity: 0.55,
        transform: "rotate(-8deg)",
      }}
    >
      {model.status.paid ? "Paid" : "Unpaid"}
    </div>
  );
}

export type ItemsTableColumns = {
  images: boolean;
  sku: boolean;
  variant: boolean;
  /** Money columns (hidden on packing slips). */
  money: boolean;
  /** Empty tick box for warehouse picking (packing slips only). */
  pick?: boolean;
};

/**
 * Item titles are clamped to two printed lines. Product names can be very
 * long; without a clamp a single row can grow tall enough to push the totals
 * block off the physical sheet, because pagination budgets a fixed row height.
 */
const CLAMP_2: CSSProperties = {
  display: "-webkit-box",
  WebkitBoxOrient: "vertical",
  WebkitLineClamp: 2,
  overflow: "hidden",
};

export function ItemsTable({
  lines,
  theme,
  columns,
  money,
}: {
  lines: DocumentLine[];
  theme: DocumentTheme;
  columns: ItemsTableColumns;
  money: (n: number) => string;
}) {
  const th: CSSProperties = {
    ...label,
    background: theme.ink,
    color: "#fff",
    padding: "1.6mm 2mm",
    textAlign: "left",
    fontSize: "0.7em",
  };
  const td: CSSProperties = {
    borderBottom: `0.5pt solid ${theme.muted}`,
    padding: "1.8mm 2mm",
    verticalAlign: "top",
  };
  if (!lines.length) {
    return (
      <div
        style={{
          border: `0.5pt solid ${theme.muted}`,
          padding: "6mm",
          textAlign: "center",
          color: theme.muted,
        }}
      >
        No items on this document.
      </div>
    );
  }
  return (
    <table className="doc-table">
      <thead>
        <tr>
          <th style={{ ...th, width: "8mm" }}>#</th>
          {columns.images ? <th style={{ ...th, width: "16mm" }}>Item</th> : null}
          <th style={th}>Description</th>
          {columns.sku ? <th style={{ ...th, width: "26mm" }}>SKU</th> : null}
          <th style={{ ...th, textAlign: "right", width: columns.money ? "12mm" : "16mm" }}>Qty</th>
          {columns.money ? (
            <>
              <th style={{ ...th, textAlign: "right", width: "22mm" }}>Unit</th>
              <th style={{ ...th, textAlign: "right", width: "24mm" }}>Amount</th>
            </>
          ) : null}
          {columns.pick ? (
            <th style={{ ...th, textAlign: "center", width: "14mm" }}>Picked</th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.id}>
            <td style={{ ...td, color: theme.muted, fontVariantNumeric: "tabular-nums" }}>
              {String(l.index).padStart(2, "0")}
            </td>
            {columns.images ? (
              <td style={td}>
                {l.image_url ? (
                  <img
                    src={l.image_url}
                    alt=""
                    style={{ width: "14mm", height: "14mm", objectFit: "cover" }}
                  />
                ) : (
                  <div
                    style={{
                      width: "14mm",
                      height: "14mm",
                      border: `0.5pt solid ${theme.muted}`,
                    }}
                  />
                )}
              </td>
            ) : null}
            <td style={td}>
              <div style={{ fontWeight: 500, ...CLAMP_2 }}>{l.title}</div>
              {columns.variant && l.variant ? (
                <div
                  style={{
                    color: theme.muted,
                    fontSize: "0.86em",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {l.variant}
                </div>
              ) : null}
            </td>
            {columns.sku ? (
              <td
                style={{
                  ...td,
                  fontSize: "0.86em",
                  fontVariantNumeric: "tabular-nums",
                  whiteSpace: "nowrap",
                }}
              >
                {l.sku || "—"}
              </td>
            ) : null}
            <td
              style={{
                ...td,
                textAlign: "right",
                fontVariantNumeric: "tabular-nums",
                fontWeight: columns.money ? 400 : 700,
                fontSize: columns.money ? undefined : "1.1em",
              }}
            >
              {l.qty}
            </td>
            {columns.money ? (
              <>
                <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                  {money(l.unit)}
                </td>
                <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                  {money(l.amount)}
                </td>
              </>
            ) : null}
            {columns.pick ? (
              <td style={{ ...td, textAlign: "center" }}>
                <span
                  style={{
                    display: "inline-block",
                    width: "5mm",
                    height: "5mm",
                    border: `0.7pt solid ${theme.ink}`,
                  }}
                />
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TotalsTable({
  totals,
  theme,
  money,
  showTax,
}: {
  totals: DocumentTotals;
  theme: DocumentTheme;
  money: (n: number) => string;
  showTax: boolean;
}) {
  const row: CSSProperties = { padding: "0.8mm 0" };
  const num: CSSProperties = {
    ...row,
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
  };
  return (
    <table className="doc-table doc-avoid-break">
      <tbody>
        <tr>
          <td style={{ ...row, color: theme.muted }}>Subtotal</td>
          <td style={num}>{money(totals.subtotal)}</td>
        </tr>
        {totals.discount > 0 ? (
          <tr>
            <td style={{ ...row, color: theme.muted }}>
              Discount{totals.coupon ? ` (${totals.coupon})` : ""}
            </td>
            <td style={num}>− {money(totals.discount)}</td>
          </tr>
        ) : null}
        <tr>
          <td style={{ ...row, color: theme.muted }}>Delivery</td>
          <td style={num}>{totals.delivery > 0 ? money(totals.delivery) : "Free"}</td>
        </tr>
        {showTax ? (
          <tr>
            <td style={{ ...row, color: theme.muted }}>
              {totals.tax_rate > 0
                ? `VAT ${totals.tax_inclusive ? "included" : ""} (${totals.tax_rate}%)`
                : "Tax"}
            </td>
            <td style={num}>{totals.tax_rate > 0 ? money(totals.tax) : "—"}</td>
          </tr>
        ) : null}
        <tr>
          <td
            style={{
              ...row,
              borderTop: `1.5pt solid ${theme.accent}`,
              fontWeight: 700,
              fontSize: "1.1em",
            }}
          >
            Grand total
          </td>
          <td
            style={{
              ...num,
              borderTop: `1.5pt solid ${theme.accent}`,
              fontWeight: 700,
              fontSize: "1.1em",
            }}
          >
            {money(totals.total)}
          </td>
        </tr>
        <tr>
          <td style={{ ...label, ...row, color: theme.muted }}>Balance due</td>
          <td style={{ ...num, fontWeight: 600 }}>{money(totals.balance_due)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * QR + barcode block. Codes are generated in an effect (barcode needs the DOM),
 * and the block reserves its final height up-front so print has zero shift.
 */
export function CodesBlock({
  model,
  settings,
  showQr,
  showBarcode,
  theme,
}: {
  model: DocumentModel;
  settings: DocumentSettings;
  showQr: boolean;
  showBarcode: boolean;
  theme: DocumentTheme;
}) {
  const codes = settings.codes;
  const qrOn = showQr && codes.qr_enabled && Boolean(model.codes.qr_value);
  const barOn = showBarcode && codes.barcode !== "none" && Boolean(model.codes.barcode_value);
  const [qr, setQr] = useState("");
  const [bar, setBar] = useState("");

  useEffect(() => {
    if (!qrOn) {
      setQr("");
      return;
    }
    let cancelled = false;
    makeQrDataUrl(model.codes.qr_value, Math.round((codes.qr_size_mm || 22) * 12)).then((v) => {
      if (!cancelled) setQr(v);
    });
    return () => {
      cancelled = true;
    };
  }, [qrOn, model.codes.qr_value, codes.qr_size_mm]);

  useEffect(() => {
    if (!barOn) {
      setBar("");
      return;
    }
    setBar(
      makeBarcodeSvg(model.codes.barcode_value, {
        symbology: codes.barcode,
        heightPx: Math.round((codes.barcode_height_mm || 12) * 3.78),
        showText: codes.barcode_show_text,
      }),
    );
  }, [
    barOn,
    model.codes.barcode_value,
    codes.barcode,
    codes.barcode_height_mm,
    codes.barcode_show_text,
  ]);

  if (!qrOn && !barOn) return null;

  return (
    <div
      className="doc-avoid-break"
      style={{ display: "flex", alignItems: "flex-end", gap: "6mm" }}
    >
      {qrOn ? (
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              width: `${codes.qr_size_mm || 22}mm`,
              height: `${codes.qr_size_mm || 22}mm`,
            }}
          >
            {qr ? (
              <img
                src={qr}
                alt={`Scan ${model.record_number}`}
                style={{ width: "100%", height: "100%", imageRendering: "pixelated" }}
              />
            ) : null}
          </div>
          <div style={{ ...label, color: theme.muted, fontSize: "0.66em", marginTop: "0.5mm" }}>
            Scan
          </div>
        </div>
      ) : null}
      {barOn ? (
        <div
          style={{
            minHeight: `${(codes.barcode_height_mm || 12) + (codes.barcode_show_text ? 5 : 0)}mm`,
          }}
          dangerouslySetInnerHTML={{ __html: bar }}
        />
      ) : null}
    </div>
  );
}

/**
 * "Continued from page N" strip shown at the top of follow-up pages so a loose
 * sheet is never ambiguous.
 */
export function ContinuedNotice({
  model,
  page,
  theme,
}: {
  model: DocumentModel;
  page: number;
  theme: DocumentTheme;
}) {
  return (
    <div
      className="doc-avoid-break"
      style={{
        ...label,
        color: theme.muted,
        borderBottom: `0.5pt solid ${theme.muted}`,
        paddingBottom: "1.5mm",
        display: "flex",
        justifyContent: "space-between",
        gap: "4mm",
      }}
    >
      <span>{model.title} continued</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>from page {page - 1}</span>
    </div>
  );
}

/** Page counter strip. Rendered on every sheet of a paginated document. */
export function PageBar({
  model,
  page,
  total,
  theme,
}: {
  model: DocumentModel;
  page: number;
  total: number;
  theme: DocumentTheme;
}) {
  return (
    <div
      className="doc-avoid-break"
      style={{
        ...label,
        marginTop: "auto",
        paddingTop: "2mm",
        borderTop: `0.5pt solid ${theme.muted}`,
        color: theme.muted,
        display: "flex",
        justifyContent: "space-between",
        gap: "4mm",
        fontSize: "0.66em",
      }}
    >
      <span style={{ fontVariantNumeric: "tabular-nums" }}>{model.record_number}</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>
        Page {page} of {total}
        {page < total ? " · continued overleaf" : ""}
      </span>
    </div>
  );
}

/**
 * Cursive signature text for "Mahathir".
 *
 * Uses a standard cursive font stack so it renders cleanly on screen, in print
 * and in generated PDFs without relying on external font files.
 */
export function SignatureBlock({ name, theme }: { name: string; theme: DocumentTheme }) {
  return (
    <div
      className="doc-avoid-break"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "60mm",
        maxWidth: "100%",
        textAlign: "center",
      }}
    >
      <DocLabel muted={theme.muted}>Authorised signature</DocLabel>
      <div
        style={{
          marginTop: "1.5mm",
          color: theme.ink,
          fontFamily: '"Segoe Script", "Brush Script MT", "Apple Chancery", cursive',
          fontStyle: "italic",
          fontSize: "1.45em",
          lineHeight: 1.25,
        }}
      >
        Mahathir
      </div>

      <div
        style={{
          marginTop: "1.5mm",
          width: "100%",
          borderTop: `0.5pt solid ${theme.ink}`,
        }}
      />
    </div>
  );
}

export function DocumentFooter({
  model,
  settings,
  sections,
}: {
  model: DocumentModel;
  settings: DocumentSettings;
  sections: { policy: boolean; support: boolean; thanks: boolean; legal: boolean };
}) {
  const { theme, text } = settings;
  const bits: string[] = [];
  if (sections.policy && text.return_policy) bits.push(text.return_policy);
  if (sections.support && (text.support_text || model.seller.phone || model.seller.email)) {
    bits.push(
      text.support_text ||
        `Support · ${[model.seller.phone, model.seller.email].filter(Boolean).join(" · ")}`,
    );
  }
  if (sections.legal && text.legal_text) bits.push(text.legal_text);
  if (text.footer_text) bits.push(text.footer_text);
  const thanks = sections.thanks ? text.thank_you : "";
  if (!bits.length && !thanks) return null;
  return (
    <footer
      className="doc-avoid-break"
      style={{
        marginTop: "6mm",
        borderTop: `0.5pt solid ${theme.muted}`,
        paddingTop: "2mm",
        color: theme.muted,
        fontSize: "0.8em",
      }}
    >
      {bits.map((b, i) => (
        <p key={i} style={{ margin: "0 0 1mm" }}>
          {b}
        </p>
      ))}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: "4mm",
          marginTop: "1mm",
        }}
      >
        <span>{thanks}</span>
        <span style={{ fontVariantNumeric: "tabular-nums" }}>{model.number}</span>
      </div>
    </footer>
  );
}

/** Convenience hook: memoised money formatter for a model. */
export function useDocMoney(model: DocumentModel) {
  return useMemo(() => makeMoney(model.currency_symbol || "৳"), [model.currency_symbol]);
}

export { getPaper };
