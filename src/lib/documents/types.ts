/**
 * Enterprise document engine — shared type contracts.
 *
 * The engine is deliberately document-agnostic: an *emitter* converts a
 * business record (order, return, quotation, purchase order…) into a
 * `DocumentModel`, and a *template* renders that model onto a `PaperSpec`.
 * Nothing in this module imports React, Supabase or the DOM, so it is safe to
 * use on the server, in tests and in the browser.
 *
 * Shared TypeScript module.
 */

/** Document kinds the engine knows how to address. */
export type DocumentKind =
  | "invoice"
  | "packing_slip"
  | "receipt"
  | "credit_note"
  | "return_form"
  | "purchase_order"
  | "quotation"
  | "shipping_label";

/** Paper formats supported by the print pipeline. */
export type PaperSizeId = "a4" | "a5" | "letter" | "label_4x6" | "thermal_80";

/** Which visual template a document renders with. */
export type DocumentTemplateId = "classic" | "compact" | "minimal";

/** Barcode symbology. `none` disables the barcode block entirely. */
export type BarcodeSymbology = "none" | "code128";

/** What payload the QR/barcode encodes. */
export type CodePayload = "order_id" | "order_number" | "tracking_url";

/** Font stacks available to printed documents (print-safe, locally loaded). */
export type DocumentFontId = "poppins" | "inter" | "system";

/** A single monetary line on a document, in minor-unit-free integer currency. */
export type DocumentLine = {
  /** Stable key for React lists. */
  id: string;
  /** 1-based position as printed. */
  index: number;
  title: string;
  /** e.g. "Size L · Charcoal" — already formatted for display. */
  variant: string;
  size: string;
  color: string;
  sku: string;
  image_url: string;
  qty: number;
  /** Unit price in whole currency units (BDT has no minor unit in use). */
  unit: number;
  /** qty × unit. */
  amount: number;
};

/** Totals block. All values are integers in the document currency. */
export type DocumentTotals = {
  subtotal: number;
  discount: number;
  /** Promo/coupon code applied, if any. */
  coupon: string;
  delivery: number;
  /** Tax amount. 0 when no tax configured (future-ready). */
  tax: number;
  /** Configured tax rate in percent (0 = none). */
  tax_rate: number;
  /** True when the configured tax is inclusive of the grand total. */
  tax_inclusive: boolean;
  total: number;
  /** Amount already settled. */
  paid: number;
  /** total − paid, never negative. */
  balance_due: number;
};

/** A named party (seller, buyer, ship-to). */
export type DocumentParty = {
  label: string;
  name: string;
  lines: string[];
  email: string;
  phone: string;
};

/** Key/value metadata printed in the document header. */
export type DocumentMetaField = { label: string; value: string };

/** Fulfilment context used by packing slips and shipping labels. */
export type DocumentFulfilment = {
  courier: string;
  /** "Inside Dhaka" / "Outside Dhaka" or a courier zone label. */
  delivery_area: string;
  city: string;
  zone: string;
  area: string;
  tracking_code: string;
  gift: boolean;
  total_units: number;
};

/**
 * Fully-resolved, render-ready document. Templates never touch raw order rows,
 * only this model — that is what makes new document kinds cheap to add.
 */
export type DocumentModel = {
  kind: DocumentKind;
  /** Printed document title, e.g. "Invoice", "Packing Slip". */
  title: string;
  /** Formatted document number, e.g. "INV-2026-000148". */
  number: string;
  /** Source record identifiers. */
  record_id: string;
  record_number: string;
  /** ISO timestamp of the source record. */
  issued_at: string;
  due_at: string;
  currency: string;
  currency_symbol: string;
  status: { order: string; payment: string; paid: boolean };
  seller: DocumentParty;
  buyer: DocumentParty;
  ship_to: DocumentParty;
  meta: DocumentMetaField[];
  lines: DocumentLine[];
  totals: DocumentTotals;
  payment: { method: string; status: string; transaction: string };
  fulfilment: DocumentFulfilment;
  notes: { customer: string; internal: string };
  /** Encoded payload for QR + barcode blocks. */
  codes: { qr_value: string; barcode_value: string };
  /** Amount rendered in words (Indian numbering, English). */
  amount_in_words: string;
};

/** Toggleable sections. Keys are stable; unknown keys are ignored. */
export type DocumentSectionKey =
  | "logo"
  | "seller_block"
  | "buyer_block"
  | "ship_to_block"
  | "meta_table"
  | "paid_stamp"
  | "items_images"
  | "items_sku"
  | "items_variant"
  | "amount_in_words"
  | "totals_tax"
  | "customer_notes"
  | "internal_notes"
  | "qr"
  | "barcode"
  | "signature"
  | "footer_policy"
  | "footer_support"
  | "footer_thanks"
  | "legal_text";

/** Per-document-kind configuration. */
export type DocumentKindConfig = {
  /** Printed title override. Blank → engine default for the kind. */
  title: string;
  template: DocumentTemplateId;
  paper: PaperSizeId;
  /** Section visibility. Missing key → engine default (see defaults.ts). */
  sections: Partial<Record<DocumentSectionKey, boolean>>;
  /** Numbering pattern, see `formatDocumentNumber`. */
  number_format: string;
};

/** Company identity used across every document. */
export type DocumentCompany = {
  /** Absolute or CDN logo URL. Blank → monogram fallback. */
  logo_url: string;
  /** Printed logo height in millimetres. */
  logo_height_mm: number;
  legal_name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  bin: string;
  tin: string;
};

/** Typography + colour customisation for printed output. */
export type DocumentTheme = {
  /** Primary ink colour (headings, table head, rules). */
  ink: string;
  /** Muted label colour. */
  muted: string;
  /** Accent colour used for the header rule and totals emphasis. */
  accent: string;
  display_font: DocumentFontId;
  body_font: DocumentFontId;
  /** Base body font size in points. */
  base_pt: number;
};

/** Barcode/QR behaviour. */
export type DocumentCodesConfig = {
  qr_enabled: boolean;
  qr_payload: CodePayload;
  qr_size_mm: number;
  barcode: BarcodeSymbology;
  barcode_payload: CodePayload;
  barcode_height_mm: number;
  /** Print the human-readable value under the barcode. */
  barcode_show_text: boolean;
};

/** Static text blocks. */
export type DocumentTextConfig = {
  footer_text: string;
  return_policy: string;
  support_text: string;
  thank_you: string;
  legal_text: string;
  terms: string;
};

/** Root persisted settings object (site_settings key `documents`). */
export type DocumentSettings = {
  company: DocumentCompany;
  theme: DocumentTheme;
  codes: DocumentCodesConfig;
  text: DocumentTextConfig;
  /** Per-kind config. Missing kind → engine default. */
  kinds: Partial<Record<DocumentKind, DocumentKindConfig>>;
};
