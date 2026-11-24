/**
 * Document templates.
 *
 * A template is a pure function of (`DocumentModel`, `DocumentSettings`,
 * per-kind config). Three layouts cover every paper size we support:
 *
 *  - `classic`  full-width sheet (A4 / A5 / Letter) — invoices, packing slips
 *  - `compact`  single column (80 mm thermal, 4×6 label) — receipts, labels
 *  - `minimal`  classic without decoration — plain, ink-frugal
 *
 * Adding a document kind never adds a layout: it adds an emitter in
 * `src/lib/documents/model.ts` plus section defaults.
 *
 * Shared React module (client + SSR safe).
 */
import {
  CodesBlock,
  ContinuedNotice,
  DocLabel,
  DocumentFooter,
  DocumentHeader,
  DocumentSheet,
  ItemsTable,
  MetaTable,
  PageBar,
  PaidStamp,
  PartyBlock,
  SignatureBlock,
  TotalsTable,
  formatDocDate,
  makeMoney,
} from "./document-sheet";
import {
  defaultSections,
  getPaper,
  kindConfig,
  paginateDocument,
  type DocumentKind,
  type DocumentModel,
  type DocumentSectionKey,
  type DocumentSettings,
} from "@/lib/documents";

export type DocumentViewProps = {
  model: DocumentModel;
  settings: DocumentSettings;
  /** Overrides the configured paper size (print launcher / preview). */
  paperOverride?: string | null;
  /** Force sections on/off at print time (e.g. hide internal notes). */
  sectionOverrides?: Partial<Record<DocumentSectionKey, boolean>>;
  /**
   * Render only the first page (used by the settings live preview, which shows
   * a scaled thumbnail rather than the whole job).
   */
  firstPageOnly?: boolean;
};

/** Resolve the effective section map for a kind. */
export function resolveSections(
  settings: DocumentSettings,
  kind: DocumentKind,
  overrides?: Partial<Record<DocumentSectionKey, boolean>>,
): Record<DocumentSectionKey, boolean> {
  const cfg = kindConfig(settings, kind);
  return {
    ...defaultSections(kind),
    ...(cfg.sections ?? {}),
    ...(overrides ?? {}),
  } as Record<DocumentSectionKey, boolean>;
}

/**
 * Renders any document kind onto its configured paper with its configured
 * template. This is the single entry point every print surface uses.
 */
export function DocumentView({
  model,
  settings,
  paperOverride,
  sectionOverrides,
  firstPageOnly,
}: DocumentViewProps) {
  const cfg = kindConfig(settings, model.kind);
  const paper = getPaper(paperOverride || cfg.paper);
  const theme = { ...settings.theme, base_pt: settings.theme.base_pt || paper.base_pt };
  const s = resolveSections(settings, model.kind, sectionOverrides);
  const money = makeMoney(model.currency_symbol || "৳");
  const compact = cfg.template === "compact" || paper.narrow;
  const minimal = cfg.template === "minimal";

  // Deterministic pagination: line items are chunked to fit the physical page,
  // so identity, totals and the page counter are never split by the browser.
  const pagination = paginateDocument({
    lines: model.lines,
    paper,
    basePt: theme.base_pt,
    compact,
    itemImages: Boolean(s.items_images),
    hasTail: model.kind !== "shipping_label",
    hasFooter: true,
  });
  const pages = firstPageOnly ? pagination.pages.slice(0, 1) : pagination.pages;
  const total = pagination.total;

  const compactBody = (
    /* ------------------------------------------------ compact (roll/label) */
    <div style={{ display: "flex", flexDirection: "column", gap: "3mm" }}>
      <div style={{ textAlign: "center" }}>
        {s.logo && settings.company.logo_url ? (
          <img
            src={settings.company.logo_url}
            alt={model.seller.name}
            style={{ height: `${settings.company.logo_height_mm || 10}mm`, margin: "0 auto" }}
          />
        ) : (
          <div
            className="doc-display"
            style={{ fontWeight: 700, letterSpacing: "0.22em", fontSize: "1.2em" }}
          >
            {model.seller.name.toUpperCase()}
          </div>
        )}
        <div style={{ color: theme.muted, fontSize: "0.82em" }}>
          {model.title} · {model.number}
        </div>
        <div style={{ color: theme.muted, fontSize: "0.82em" }}>
          {formatDocDate(model.issued_at)}
        </div>
      </div>

      {s.ship_to_block ? (
        <div style={{ borderTop: `0.5pt solid ${theme.muted}`, paddingTop: "2mm" }}>
          <PartyBlock party={model.ship_to} theme={theme} />
        </div>
      ) : null}

      {s.meta_table ? <MetaTable model={model} theme={theme} /> : null}

      <ItemsTable
        lines={model.lines}
        theme={theme}
        money={money}
        columns={{
          // Roll paper is only ~72mm of printable width — thumbnails and a SKU
          // column squeeze the description into unreadable wraps.
          images: Boolean(s.items_images) && !paper.narrow,
          sku: Boolean(s.items_sku) && !paper.narrow,
          variant: Boolean(s.items_variant),
          money: model.kind !== "packing_slip" && model.kind !== "shipping_label",
          pick: model.kind === "packing_slip",
        }}
      />

      {model.kind === "packing_slip" ? (
        <div
          className="doc-avoid-break"
          style={{
            borderTop: `0.5pt solid ${theme.muted}`,
            paddingTop: "2mm",
            fontSize: "0.86em",
          }}
        >
          <DocLabel muted={theme.muted}>Fulfilment</DocLabel>
          <div>
            {model.fulfilment.courier || "—"} · {model.fulfilment.delivery_area}
          </div>
          <div style={{ color: theme.muted }}>
            Units · {model.fulfilment.total_units}
            {model.fulfilment.tracking_code ? ` · ${model.fulfilment.tracking_code}` : ""}
          </div>
          {model.fulfilment.gift ? (
            <div style={{ marginTop: "1mm", fontWeight: 700, letterSpacing: "0.18em" }}>
              GIFT ORDER
            </div>
          ) : null}
        </div>
      ) : null}

      {model.kind !== "packing_slip" && model.kind !== "shipping_label" ? (
        <TotalsTable
          totals={model.totals}
          theme={theme}
          money={money}
          showTax={Boolean(s.totals_tax)}
        />
      ) : null}

      {model.kind !== "packing_slip" && model.kind !== "shipping_label" ? (
        <div
          className="doc-avoid-break"
          style={{
            borderTop: `0.5pt solid ${theme.muted}`,
            paddingTop: "2mm",
            fontSize: "0.88em",
            display: "flex",
            flexDirection: "column",
            gap: "1.2mm",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", gap: "3mm" }}>
            <span style={{ color: theme.muted }}>Payment</span>
            <span style={{ textAlign: "right" }}>
              {model.payment.method || "—"}
              {model.payment.status ? ` · ${model.payment.status}` : ""}
            </span>
          </div>
          {model.payment.transaction ? (
            <div style={{ display: "flex", justifyContent: "space-between", gap: "3mm" }}>
              <span style={{ color: theme.muted }}>Txn</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>
                {model.payment.transaction}
              </span>
            </div>
          ) : null}
          {s.amount_in_words ? (
            <div style={{ color: theme.muted, fontStyle: "italic" }}>{model.amount_in_words}</div>
          ) : null}
          {/* The rotated stamp never fits a roll; the settlement banner is the
              compact equivalent and honours the same `paid_stamp` switch. */}
          {s.paid_stamp ? (
            <div
              style={{
                marginTop: "1mm",
                border: `1pt solid ${theme.ink}`,
                padding: "1.4mm",
                textAlign: "center",
                fontWeight: 700,
                letterSpacing: "0.22em",
                textTransform: "uppercase",
              }}
            >
              {model.status.paid
                ? "Paid in full"
                : `Due ${money(model.totals.balance_due || model.totals.total)}`}
            </div>
          ) : null}
        </div>
      ) : null}

      <div style={{ display: "flex", justifyContent: "center" }}>
        <CodesBlock
          model={model}
          settings={settings}
          theme={theme}
          showQr={Boolean(s.qr)}
          showBarcode={Boolean(s.barcode)}
        />
      </div>

      <DocumentFooter
        model={model}
        settings={settings}
        sections={{
          policy: Boolean(s.footer_policy),
          support: Boolean(s.footer_support),
          thanks: Boolean(s.footer_thanks),
          legal: Boolean(s.legal_text),
        }}
      />
    </div>
  );

  /* ------------------------------------------------------- shipping label */
  /**
   * Couriers read a label from ~1m away: the consignee block, the COD amount
   * and the barcode must dominate. Line items, totals and marketing copy are
   * deliberately absent — the packing slip inside the parcel carries those.
   */
  const codAmount = model.totals.balance_due > 0 ? model.totals.balance_due : 0;
  const labelBody = (
    <div style={{ display: "flex", flex: 1, flexDirection: "column", gap: "2mm" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "3mm",
          borderBottom: `1pt solid ${theme.ink}`,
          paddingBottom: "1.5mm",
        }}
      >
        <div style={{ minWidth: 0 }}>
          {s.logo && settings.company.logo_url ? (
            <img
              src={settings.company.logo_url}
              alt={model.seller.name}
              style={{ height: `${Math.min(settings.company.logo_height_mm || 8, 9)}mm` }}
            />
          ) : (
            <div
              className="doc-display"
              style={{ fontWeight: 700, letterSpacing: "0.2em", fontSize: "1.05em" }}
            >
              {model.seller.name.toUpperCase()}
            </div>
          )}
          <div style={{ color: theme.muted, fontSize: "0.78em" }}>
            {model.fulfilment.courier || "Courier"} · {model.fulfilment.delivery_area}
          </div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontWeight: 700, fontSize: "1.1em", fontVariantNumeric: "tabular-nums" }}>
            {model.record_number}
          </div>
          <div style={{ color: theme.muted, fontSize: "0.78em" }}>
            {formatDocDate(model.issued_at)}
          </div>
        </div>
      </div>

      <div style={{ border: `1pt solid ${theme.ink}`, padding: "2mm" }}>
        <DocLabel muted={theme.muted}>Deliver to</DocLabel>
        <div style={{ fontWeight: 700, fontSize: "1.5em", lineHeight: 1.15 }}>
          {model.ship_to.name}
        </div>
        <div style={{ fontSize: "1.05em", lineHeight: 1.3 }}>
          {model.ship_to.lines.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
        {model.ship_to.phone ? (
          <div
            style={{
              marginTop: "1mm",
              fontWeight: 700,
              fontSize: "1.15em",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {model.ship_to.phone}
          </div>
        ) : null}
      </div>

      <div style={{ display: "flex", gap: "2mm" }}>
        <div style={{ flex: 1, border: `0.5pt solid ${theme.muted}`, padding: "1.5mm" }}>
          <DocLabel muted={theme.muted}>{codAmount > 0 ? "Collect (COD)" : "Prepaid"}</DocLabel>
          <div style={{ fontWeight: 700, fontSize: "1.45em", fontVariantNumeric: "tabular-nums" }}>
            {codAmount > 0 ? money(codAmount) : money(0)}
          </div>
          <div style={{ color: theme.muted, fontSize: "0.78em" }}>
            {model.payment.method || "—"}
          </div>
        </div>
        <div style={{ flex: 1, border: `0.5pt solid ${theme.muted}`, padding: "1.5mm" }}>
          <DocLabel muted={theme.muted}>Parcel</DocLabel>
          <div style={{ fontWeight: 700, fontSize: "1.2em", fontVariantNumeric: "tabular-nums" }}>
            {model.fulfilment.total_units} {model.fulfilment.total_units === 1 ? "unit" : "units"}
          </div>
          <div style={{ color: theme.muted, fontSize: "0.78em" }}>
            {model.fulfilment.city || "—"}
            {model.fulfilment.zone ? ` · ${model.fulfilment.zone}` : ""}
          </div>
        </div>
      </div>

      {model.fulfilment.gift ? (
        <div
          style={{
            border: `1pt solid ${theme.ink}`,
            padding: "1mm",
            textAlign: "center",
            fontWeight: 700,
            letterSpacing: "0.2em",
          }}
        >
          GIFT — NO INVOICE INSIDE
        </div>
      ) : null}

      <div style={{ marginTop: "auto", display: "flex", justifyContent: "center" }}>
        <CodesBlock
          model={model}
          settings={settings}
          theme={theme}
          showQr={Boolean(s.qr)}
          showBarcode={Boolean(s.barcode)}
        />
      </div>

      <div
        style={{
          borderTop: `0.5pt solid ${theme.muted}`,
          paddingTop: "1mm",
          color: theme.muted,
          fontSize: "0.72em",
          display: "flex",
          justifyContent: "space-between",
          gap: "2mm",
        }}
      >
        <span
          style={{
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          From · {model.seller.name}
          {model.seller.phone ? ` · ${model.seller.phone}` : ""}
        </span>
        <span style={{ whiteSpace: "nowrap" }}>
          {model.fulfilment.tracking_code || model.number}
        </span>
      </div>
    </div>
  );

  /* ----------------------------------------------------- classic/minimal */
  const classicPage = (pg: (typeof pages)[number]) => (
    <div style={{ display: "flex", flex: 1, flexDirection: "column", gap: "5mm" }}>
      <DocumentHeader model={model} settings={settings} showLogo={Boolean(s.logo)} />

      {pg.first ? null : <ContinuedNotice model={model} page={pg.page} theme={theme} />}

      {pg.first ? (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr 1fr",
            gap: "6mm",
            alignItems: "start",
          }}
        >
          {s.buyer_block ? <PartyBlock party={model.buyer} theme={theme} /> : <div />}
          {s.ship_to_block ? <PartyBlock party={model.ship_to} theme={theme} /> : <div />}
          {s.meta_table ? <MetaTable model={model} theme={theme} /> : <div />}
        </div>
      ) : null}

      {pg.first && s.paid_stamp && model.kind !== "packing_slip" ? (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <PaidStamp model={model} theme={theme} />
        </div>
      ) : null}

      <ItemsTable
        lines={pg.lines}

        theme={theme}
        money={money}
        columns={{
          images: Boolean(s.items_images),
          sku: Boolean(s.items_sku),
          variant: Boolean(s.items_variant),
          money: model.kind !== "packing_slip",
          pick: model.kind === "packing_slip",
        }}
      />

      {/* Totals, payment, codes and footer belong on the final page only. */}
      {pg.last ? (
        <>
          {model.kind === "packing_slip" ? (
            <div
              className="doc-avoid-break"
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "6mm",
                borderTop: `0.5pt solid ${theme.muted}`,
                paddingTop: "3mm",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "2.5mm" }}>
                <div>
                  <DocLabel muted={theme.muted}>Fulfilment</DocLabel>
                  <div>
                    {model.fulfilment.courier || "—"} · {model.fulfilment.delivery_area}
                  </div>
                  <div style={{ color: theme.muted }}>
                    Units · {model.fulfilment.total_units}
                    {model.fulfilment.tracking_code ? ` · ${model.fulfilment.tracking_code}` : ""}
                  </div>
                  {model.fulfilment.gift ? (
                    <div style={{ marginTop: "1mm", fontWeight: 700, letterSpacing: "0.18em" }}>
                      GIFT ORDER
                    </div>
                  ) : null}
                </div>
                {s.customer_notes && model.notes.customer ? (
                  <div>
                    <DocLabel muted={theme.muted}>Customer notes</DocLabel>
                    <div style={{ whiteSpace: "pre-line" }}>{model.notes.customer}</div>
                  </div>
                ) : null}
                {s.internal_notes && model.notes.internal ? (
                  <div>
                    <DocLabel muted={theme.muted}>Internal notes</DocLabel>
                    <div style={{ whiteSpace: "pre-line" }}>{model.notes.internal}</div>
                  </div>
                ) : null}
              </div>

              <CodesBlock
                model={model}
                settings={settings}
                theme={theme}
                showQr={Boolean(s.qr)}
                showBarcode={Boolean(s.barcode)}
              />
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 72mm",
                gap: "8mm",
                alignItems: "start",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "3mm" }}>
                {s.amount_in_words ? (
                  <div>
                    <DocLabel muted={theme.muted}>Amount in words</DocLabel>
                    <div style={{ fontStyle: "italic" }}>{model.amount_in_words}</div>
                  </div>
                ) : null}
                <div>
                  <DocLabel muted={theme.muted}>Payment</DocLabel>
                  <div>
                    {model.payment.method || "—"}
                    {model.payment.status ? ` · ${model.payment.status}` : ""}
                  </div>
                  {model.payment.transaction ? (
                    <div style={{ color: theme.muted, fontVariantNumeric: "tabular-nums" }}>
                      Txn · {model.payment.transaction}
                    </div>
                  ) : null}
                </div>
                {s.customer_notes && model.notes.customer ? (
                  <div>
                    <DocLabel muted={theme.muted}>Customer notes</DocLabel>
                    <div style={{ whiteSpace: "pre-line" }}>{model.notes.customer}</div>
                  </div>
                ) : null}
                {s.internal_notes && model.notes.internal ? (
                  <div>
                    <DocLabel muted={theme.muted}>Internal notes</DocLabel>
                    <div style={{ whiteSpace: "pre-line" }}>{model.notes.internal}</div>
                  </div>
                ) : null}
              </div>
              <TotalsTable
                totals={model.totals}
                theme={theme}
                money={money}
                showTax={Boolean(s.totals_tax)}
              />
            </div>
          )}

          {model.kind !== "packing_slip" ? (
            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "space-between",
                gap: "6mm",
                borderTop: minimal ? undefined : `0.5pt solid ${theme.muted}`,
                paddingTop: "3mm",
              }}
            >
              <CodesBlock
                model={model}
                settings={settings}
                theme={theme}
                showQr={Boolean(s.qr)}
                showBarcode={Boolean(s.barcode)}
              />
              {s.signature ? <SignatureBlock name={model.seller.name} theme={theme} /> : null}
            </div>
          ) : null}

          {settings.text.terms ? (
            <div className="doc-avoid-break" style={{ color: theme.muted, fontSize: "0.82em" }}>
              <DocLabel muted={theme.muted}>Terms &amp; conditions</DocLabel>
              <div style={{ whiteSpace: "pre-line" }}>{settings.text.terms}</div>
            </div>
          ) : null}

          <DocumentFooter
            model={model}
            settings={settings}
            sections={{
              policy: Boolean(s.footer_policy),
              support: Boolean(s.footer_support),
              thanks: Boolean(s.footer_thanks),
              legal: Boolean(s.legal_text),
            }}
          />
        </>
      ) : null}

      {total > 1 ? <PageBar model={model} page={pg.page} total={total} theme={theme} /> : null}
    </div>
  );

  // Shipping labels always use the dedicated label body, on whatever paper the
  // operator selected (4×6 roll, or an A4 sheet for office printers).
  if (model.kind === "shipping_label") {
    return (
      <DocumentSheet paper={paper} theme={theme}>
        {labelBody}
      </DocumentSheet>
    );
  }

  if (compact) {
    return (
      <DocumentSheet paper={paper} theme={theme}>
        {compactBody}
      </DocumentSheet>
    );
  }

  return (
    <>
      {pages.map((pg) => (
        <DocumentSheet key={pg.page} paper={paper} theme={theme}>
          {classicPage(pg)}
        </DocumentSheet>
      ))}
    </>
  );
}
