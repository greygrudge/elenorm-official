/**
 * Admin → Settings → Documents.
 *
 * Full editor for the enterprise document engine (`src/lib/documents`):
 * company identity, print theme, QR/barcode behaviour, static text blocks and
 * per-document-kind layout + numbering + section visibility. A live, scaled
 * preview renders the real template with sample data so administrators see the
 * exact printed result before saving.
 *
 * Admin React component.
 */
import { useMemo, useState } from "react";

import { EnterpriseImagePicker } from "@/components/enterprise-image-picker";
import { DocumentView } from "@/components/documents";
import {
  DOCUMENT_TITLES,
  NUMBER_TOKENS,
  PAPER_ORDER,
  PAPER_SIZES,
  defaultSections,
  emitOrderDocument,
  formatDocumentNumber,
  resolveDocumentSettings,
  type DocumentFontId,
  type DocumentKind,
  type DocumentKindConfig,
  type DocumentSectionKey,
  type DocumentSettings,
  type DocumentTemplateId,
  type OrderRow,
  type PaperSizeId,
} from "@/lib/documents";
import type { SiteSettings } from "@/lib/settings";

/* ------------------------------------------------------------------ config */

const SUB_TABS = [
  { id: "company", label: "Company" },
  { id: "theme", label: "Print theme" },
  { id: "codes", label: "QR & barcode" },
  { id: "text", label: "Text blocks" },
  { id: "kinds", label: "Documents" },
] as const;
type SubTabId = (typeof SUB_TABS)[number]["id"];

/** Kinds exposed in the editor — every kind the engine can emit. */
const KIND_ORDER: DocumentKind[] = [
  "invoice",
  "packing_slip",
  "receipt",
  "credit_note",
  "return_form",
  "purchase_order",
  "quotation",
  "shipping_label",
];

const TEMPLATES: { id: DocumentTemplateId; label: string; hint: string }[] = [
  { id: "classic", label: "Classic", hint: "Full A4/A5 layout with header, parties and totals." },
  { id: "compact", label: "Compact", hint: "Single-column roll/label layout for thermal output." },
  { id: "minimal", label: "Minimal", hint: "Reduced rules and labels for a quieter document." },
];

const FONTS: { id: DocumentFontId; label: string }[] = [
  { id: "poppins", label: "Poppins (brand)" },
  { id: "inter", label: "Inter" },
  { id: "system", label: "System sans" },
];

const SECTION_GROUPS: { group: string; keys: { key: DocumentSectionKey; label: string }[] }[] = [
  {
    group: "Header",
    keys: [
      { key: "logo", label: "Logo" },
      { key: "seller_block", label: "Seller block" },
      { key: "buyer_block", label: "Billed-to block" },
      { key: "ship_to_block", label: "Ship-to block" },
      { key: "meta_table", label: "Meta table" },
      { key: "paid_stamp", label: "Paid stamp" },
    ],
  },
  {
    group: "Items & totals",
    keys: [
      { key: "items_images", label: "Product thumbnails" },
      { key: "items_sku", label: "SKU column" },
      { key: "items_variant", label: "Variant column" },
      { key: "totals_tax", label: "Tax row" },
      { key: "amount_in_words", label: "Amount in words" },
    ],
  },
  {
    group: "Codes & notes",
    keys: [
      { key: "qr", label: "QR code" },
      { key: "barcode", label: "Barcode" },
      { key: "customer_notes", label: "Customer notes" },
      { key: "internal_notes", label: "Internal notes" },
    ],
  },
  {
    group: "Footer",
    keys: [
      { key: "signature", label: "Signature line" },
      { key: "footer_policy", label: "Return policy" },
      { key: "footer_support", label: "Support text" },
      { key: "footer_thanks", label: "Thank-you line" },
      { key: "legal_text", label: "Legal text" },
    ],
  },
];

/* ------------------------------------------------------------- sample order */

const SAMPLE_ORDER: OrderRow = {
  id: "00000000-0000-4000-8000-0000000000ab",
  order_number: "ELN-100248",
  created_at: new Date().toISOString(),
  status: "confirmed",
  customer_name: "Rahat Karim",
  email: "rahat.karim@example.com",
  phone: "+8801712345678",
  address: "House 42, Road 11, Banani",
  district: "Dhaka",
  city: "Dhaka",
  postal_code: "1213",
  pathao_city_name: "Dhaka",
  pathao_zone_name: "Banani",
  pathao_area_name: "Banani DOHS",
  courier: "pathao",
  pathao_consignment_id: "DA240730XYZ12",
  subtotal_bdt: 1818,
  discount_bdt: 200,
  delivery_fee_bdt: 70,
  total_bdt: 1688,
  payment_method: "bkash",
  payment_status: "verified",
  transaction_number: "8ND4K21QW",
  customer_notes: "Please call before delivery.",
  internal_notes: "Repeat customer — pack with care card.",
  is_gift: false,
  promo_snapshot: { code: "WELCOME200" },
  order_items: [
    {
      id: "i1",
      name_snapshot: "Drop Shoulder Tee — Charcoal",
      size_snapshot: "L",
      color_snapshot: "Charcoal",
      sku_snapshot: "ELN-DS-CHR-L",
      qty: 2,
      price_snapshot: 609,
    },
    {
      id: "i2",
      name_snapshot: "Oversized Tee — Off White",
      size_snapshot: "XL",
      color_snapshot: "Off White",
      sku_snapshot: "ELN-OS-OFW-XL",
      qty: 1,
      price_snapshot: 600,
    },
  ],
};

/* ------------------------------------------------------------------- inputs */

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-xs uppercase tracking-[0.15em]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

const inputCls =
  "mt-2 w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none";

function TextIn({
  label,
  value,
  onChange,
  placeholder,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <input
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={inputCls}
      />
    </Field>
  );
}

function AreaIn({
  label,
  value,
  onChange,
  rows = 3,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <textarea
        value={value ?? ""}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className={inputCls}
      />
    </Field>
  );
}

function NumIn({
  label,
  value,
  onChange,
  min = 0,
  max = 999,
  step = 1,
  suffix,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  hint?: string;
}) {
  return (
    <Field label={suffix ? `${label} (${suffix})` : label} hint={hint}>
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => {
          const n = Number(e.target.value);
          onChange(Math.min(max, Math.max(min, Number.isFinite(n) ? n : min)));
        }}
        className={inputCls}
      />
    </Field>
  );
}

function SelectIn<T extends string>({
  label,
  value,
  onChange,
  options,
  hint,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className={inputCls}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

function ColorIn({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label={label}>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#111111"}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`${label} colour picker`}
          className="h-9 w-12 cursor-pointer border border-border bg-white p-1"
        />
        <input
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          className="w-full border border-border bg-white px-3 py-2 text-sm focus:border-foreground focus:outline-none"
        />
      </div>
    </Field>
  );
}

function CheckIn({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={!!value}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        {label}
        {hint && <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  );
}

/* -------------------------------------------------------------------- panel */

export type DocumentsPanelProps = {
  /** Persisted `documents` settings value (may be partial or absent). */
  value: Partial<DocumentSettings> | undefined;
  onChange: (next: Partial<DocumentSettings>) => void;
  /** Full site settings — required to emit the preview model. */
  siteSettings: SiteSettings;
  onSave: () => void;
  busy: boolean;
};

export function DocumentsPanel({
  value,
  onChange,
  siteSettings,
  onSave,
  busy,
}: DocumentsPanelProps) {
  const [sub, setSub] = useState<SubTabId>("company");
  const [previewKind, setPreviewKind] = useState<DocumentKind>("invoice");
  const [showPreview, setShowPreview] = useState(true);

  /** Always edit against a fully-resolved object so no field is undefined. */
  const settings = useMemo(() => resolveDocumentSettings(value), [value]);

  function patch(next: Partial<DocumentSettings>) {
    onChange({ ...settings, ...next });
  }
  function patchKind(kind: DocumentKind, next: Partial<DocumentKindConfig>) {
    const current = settings.kinds[kind]!;
    patch({ kinds: { ...settings.kinds, [kind]: { ...current, ...next } } });
  }

  const previewCfg = settings.kinds[previewKind]!;
  const previewModel = useMemo(() => {
    try {
      return emitOrderDocument({
        kind: previewKind,
        order: SAMPLE_ORDER,
        settings: siteSettings,
        documents: settings,
        origin:
          typeof window !== "undefined" ? window.location.origin : "https://elenormbd.shop",
      });
    } catch {
      return null;
    }
  }, [previewKind, settings, siteSettings]);

  const previewPaper = PAPER_SIZES[previewCfg.paper as PaperSizeId] ?? PAPER_SIZES.a4;
  /** Scale the mm-sized sheet down to fit the preview column. */
  const scale = previewPaper.narrow ? 1.6 : 0.42;

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        Controls every printed document — invoices, packing slips, receipts and labels. Changes
        apply immediately to the Print actions on Orders. Nothing here requires a code change.
      </p>

      {/* sub navigation — underlined, no contrasting container */}
      <div className="flex flex-wrap items-center gap-4 border-b border-border">
        {SUB_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSub(t.id)}
            aria-current={sub === t.id ? "page" : undefined}
            className={`-mb-px border-b-2 px-0.5 pb-2 text-[11px] uppercase tracking-[0.2em] transition-colors ${
              sub === t.id
                ? "border-foreground text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className={showPreview ? "grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]" : ""}>
        <div className="space-y-5">
          {sub === "company" && (
            <>
              <EnterpriseImagePicker
                label="Document logo"
                helper="Printed at the top of every document. PNG or SVG with transparent background works best."
                value={settings.company.logo_url}
                onChange={(v) => patch({ company: { ...settings.company, logo_url: v } })}
                area="settings"
                keyPrefix="settings/documents"
                aspect="banner"
              />
              <NumIn
                label="Logo height"
                suffix="mm"
                min={4}
                max={40}
                value={settings.company.logo_height_mm}
                onChange={(v) => patch({ company: { ...settings.company, logo_height_mm: v } })}
                hint="8–14 mm suits A4 invoices. Leave the logo blank to print a text monogram instead."
              />
              <div className="grid gap-4 md:grid-cols-2">
                <TextIn
                  label="Legal name"
                  value={settings.company.legal_name}
                  onChange={(v) => patch({ company: { ...settings.company, legal_name: v } })}
                  placeholder="Falls back to Store & Invoicing"
                />
                <TextIn
                  label="Website"
                  value={settings.company.website}
                  onChange={(v) => patch({ company: { ...settings.company, website: v } })}
                  placeholder="elenormbd.shop"
                />
                <TextIn
                  label="Phone"
                  value={settings.company.phone}
                  onChange={(v) => patch({ company: { ...settings.company, phone: v } })}
                />
                <TextIn
                  label="Email"
                  value={settings.company.email}
                  onChange={(v) => patch({ company: { ...settings.company, email: v } })}
                />
                <TextIn
                  label="BIN"
                  value={settings.company.bin}
                  onChange={(v) => patch({ company: { ...settings.company, bin: v } })}
                />
                <TextIn
                  label="TIN"
                  value={settings.company.tin}
                  onChange={(v) => patch({ company: { ...settings.company, tin: v } })}
                />
              </div>
              <AreaIn
                label="Address"
                value={settings.company.address}
                onChange={(v) => patch({ company: { ...settings.company, address: v } })}
                hint="Blank fields fall back to Store & Invoicing, then Contact Info."
              />
            </>
          )}

          {sub === "theme" && (
            <>
              <div className="grid gap-4 md:grid-cols-3">
                <ColorIn
                  label="Ink"
                  value={settings.theme.ink}
                  onChange={(v) => patch({ theme: { ...settings.theme, ink: v } })}
                />
                <ColorIn
                  label="Muted"
                  value={settings.theme.muted}
                  onChange={(v) => patch({ theme: { ...settings.theme, muted: v } })}
                />
                <ColorIn
                  label="Accent"
                  value={settings.theme.accent}
                  onChange={(v) => patch({ theme: { ...settings.theme, accent: v } })}
                />
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <SelectIn
                  label="Display font"
                  value={settings.theme.display_font}
                  onChange={(v) => patch({ theme: { ...settings.theme, display_font: v } })}
                  options={FONTS.map((f) => ({ value: f.id, label: f.label }))}
                />
                <SelectIn
                  label="Body font"
                  value={settings.theme.body_font}
                  onChange={(v) => patch({ theme: { ...settings.theme, body_font: v } })}
                  options={FONTS.map((f) => ({ value: f.id, label: f.label }))}
                />
                <NumIn
                  label="Base size"
                  suffix="pt"
                  min={6}
                  max={14}
                  value={settings.theme.base_pt}
                  onChange={(v) => patch({ theme: { ...settings.theme, base_pt: v } })}
                  hint="9 pt prints cleanly on A4. Thermal rolls use the paper default."
                />
              </div>
              <p className="border border-border p-3 text-xs text-muted-foreground">
                Print colours are intentionally near-black for toner economy and scanner
                reliability. Keep contrast high — light inks fail on thermal printers.
              </p>
            </>
          )}

          {sub === "codes" && (
            <>
              <CheckIn
                label="Print QR code"
                hint="Scans to the public order-tracking page or the raw order reference."
                value={settings.codes.qr_enabled}
                onChange={(v) => patch({ codes: { ...settings.codes, qr_enabled: v } })}
              />
              <div className="grid gap-4 md:grid-cols-2">
                <SelectIn
                  label="QR payload"
                  value={settings.codes.qr_payload}
                  onChange={(v) => patch({ codes: { ...settings.codes, qr_payload: v } })}
                  options={[
                    { value: "tracking_url", label: "Tracking URL" },
                    { value: "order_number", label: "Order number" },
                    { value: "order_id", label: "Order ID" },
                  ]}
                />
                <NumIn
                  label="QR size"
                  suffix="mm"
                  min={12}
                  max={40}
                  value={settings.codes.qr_size_mm}
                  onChange={(v) => patch({ codes: { ...settings.codes, qr_size_mm: v } })}
                />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <SelectIn
                  label="Barcode symbology"
                  value={settings.codes.barcode}
                  onChange={(v) => patch({ codes: { ...settings.codes, barcode: v } })}
                  options={[
                    { value: "code128", label: "Code 128" },
                    { value: "none", label: "None" },
                  ]}
                />
                <SelectIn
                  label="Barcode payload"
                  value={settings.codes.barcode_payload}
                  onChange={(v) => patch({ codes: { ...settings.codes, barcode_payload: v } })}
                  options={[
                    { value: "order_number", label: "Order number" },
                    { value: "order_id", label: "Order ID" },
                    { value: "tracking_url", label: "Tracking URL" },
                  ]}
                />
                <NumIn
                  label="Barcode height"
                  suffix="mm"
                  min={6}
                  max={30}
                  value={settings.codes.barcode_height_mm}
                  onChange={(v) => patch({ codes: { ...settings.codes, barcode_height_mm: v } })}
                />
              </div>
              <CheckIn
                label="Print human-readable value under the barcode"
                value={settings.codes.barcode_show_text}
                onChange={(v) => patch({ codes: { ...settings.codes, barcode_show_text: v } })}
              />
              <p className="border border-border p-3 text-xs text-muted-foreground">
                Individual documents can still hide codes — see the section switches under
                Documents.
              </p>
            </>
          )}

          {sub === "text" && (
            <>
              <AreaIn
                label="Return policy"
                rows={3}
                value={settings.text.return_policy}
                onChange={(v) => patch({ text: { ...settings.text, return_policy: v } })}
              />
              <AreaIn
                label="Support text"
                rows={2}
                value={settings.text.support_text}
                onChange={(v) => patch({ text: { ...settings.text, support_text: v } })}
                hint="Blank falls back to your Contact Info phone and email."
              />
              <TextIn
                label="Thank-you line"
                value={settings.text.thank_you}
                onChange={(v) => patch({ text: { ...settings.text, thank_you: v } })}
              />
              <AreaIn
                label="Footer text"
                rows={2}
                value={settings.text.footer_text}
                onChange={(v) => patch({ text: { ...settings.text, footer_text: v } })}
              />
              <AreaIn
                label="Legal text"
                rows={2}
                value={settings.text.legal_text}
                onChange={(v) => patch({ text: { ...settings.text, legal_text: v } })}
                hint="Printed in small type at the very bottom — VAT notes, disclaimers."
              />
              <AreaIn
                label="Terms"
                rows={3}
                value={settings.text.terms}
                onChange={(v) => patch({ text: { ...settings.text, terms: v } })}
              />
            </>
          )}

          {sub === "kinds" && (
            <>
              <SelectIn
                label="Document"
                value={previewKind}
                onChange={(v) => setPreviewKind(v)}
                options={KIND_ORDER.map((k) => ({ value: k, label: DOCUMENT_TITLES[k] }))}
                hint="Each document keeps its own template, paper size, numbering and sections."
              />

              <div className="grid gap-4 md:grid-cols-2">
                <TextIn
                  label="Printed title"
                  value={previewCfg.title}
                  onChange={(v) => patchKind(previewKind, { title: v })}
                  placeholder={DOCUMENT_TITLES[previewKind]}
                />
                <SelectIn
                  label="Paper size"
                  value={previewCfg.paper}
                  onChange={(v) => patchKind(previewKind, { paper: v })}
                  options={PAPER_ORDER.map((p) => ({
                    value: p,
                    label: PAPER_SIZES[p].label,
                  }))}
                />
              </div>

              <div className="space-y-2">
                <span className="text-xs uppercase tracking-[0.15em]">Template</span>
                <div className="grid gap-3 md:grid-cols-3">
                  {TEMPLATES.map((t) => {
                    const on = previewCfg.template === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => patchKind(previewKind, { template: t.id })}
                        aria-pressed={on}
                        className={`border p-3 text-left transition-colors ${
                          on
                            ? "border-foreground"
                            : "border-border text-muted-foreground hover:border-foreground/40"
                        }`}
                      >
                        <span className="block text-xs uppercase tracking-[0.18em]">
                          {t.label}
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">{t.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <TextIn
                label="Number format"
                value={previewCfg.number_format}
                onChange={(v) => patchKind(previewKind, { number_format: v })}
                hint={`Tokens: ${NUMBER_TOKENS.map((t) => t.token).join(" · ")}`}
              />
              <p className="border border-border p-3 text-xs">
                <span className="text-muted-foreground">Sample number · </span>
                <span className="font-medium">
                  {formatDocumentNumber(previewCfg.number_format, {
                    recordNumber: SAMPLE_ORDER.order_number,
                    recordId: SAMPLE_ORDER.id,
                    date: new Date(),
                    prefix: siteSettings.store?.invoice_prefix ?? "INV-",
                  })}
                </span>
              </p>

              <div className="space-y-4">
                <span className="text-xs uppercase tracking-[0.15em]">Sections</span>
                {SECTION_GROUPS.map((g) => {
                  const base = defaultSections(previewKind);
                  return (
                    <div key={g.group} className="border border-border p-3">
                      <p className="pb-2 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                        {g.group}
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {g.keys.map((s) => (
                          <CheckIn
                            key={s.key}
                            label={s.label}
                            value={previewCfg.sections[s.key] ?? base[s.key]}
                            onChange={(v) =>
                              patchKind(previewKind, {
                                sections: { ...previewCfg.sections, [s.key]: v },
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              {showPreview ? "Hide preview" : "Show preview"}
            </button>
            <button onClick={onSave} disabled={busy} className="btn-elenorm disabled:opacity-50">
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>

        {showPreview && (
          <aside className="xl:sticky xl:top-4 xl:self-start">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
                Live preview
              </p>
              <select
                value={previewKind}
                onChange={(e) => setPreviewKind(e.target.value as DocumentKind)}
                aria-label="Preview document"
                className="border border-border bg-white px-2 py-1 text-xs focus:border-foreground focus:outline-none"
              >
                {KIND_ORDER.map((k) => (
                  <option key={k} value={k}>
                    {DOCUMENT_TITLES[k]}
                  </option>
                ))}
              </select>
            </div>
            <div className="overflow-hidden border border-border bg-neutral-100 p-3">
              <div
                className="mx-auto overflow-hidden bg-white"
                style={{
                  width: `${previewPaper.width_mm * scale}mm`,
                  height: `${previewPaper.height_mm * scale}mm`,
                }}
              >
                <div
                  style={{
                    transform: `scale(${scale})`,
                    transformOrigin: "top left",
                    width: `${previewPaper.width_mm}mm`,
                  }}
                >
                  {previewModel ? (
                    <DocumentView model={previewModel} settings={settings} firstPageOnly />
                  ) : (
                    <p className="p-4 text-xs text-muted-foreground">Preview unavailable.</p>
                  )}
                </div>
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Rendered with sample order data through the real print template —{" "}
              {previewPaper.label}.
            </p>
          </aside>
        )}
      </div>
    </div>
  );
}
