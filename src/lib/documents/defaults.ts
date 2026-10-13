/**
 * Default document-engine configuration.
 *
 * Every field has a production-quality default so a fresh install prints a
 * correct invoice with zero configuration. Persisted settings are merged on top
 * of these (see `resolveDocumentSettings`).
 *
 * Shared TypeScript module.
 */
import type {
  DocumentKind,
  DocumentKindConfig,
  DocumentSectionKey,
  DocumentSettings,
} from "./types";

/** Printed titles per kind. */
export const DOCUMENT_TITLES: Record<DocumentKind, string> = {
  invoice: "Invoice",
  packing_slip: "Packing Slip",
  receipt: "Receipt",
  credit_note: "Credit Note",
  return_form: "Return Form",
  purchase_order: "Purchase Order",
  quotation: "Quotation",
  shipping_label: "Shipping Label",
};

/** Section defaults shared by every kind unless overridden below. */
const BASE_SECTIONS: Record<DocumentSectionKey, boolean> = {
  logo: true,
  seller_block: true,
  buyer_block: true,
  ship_to_block: true,
  meta_table: true,
  paid_stamp: true,
  items_images: false,
  items_sku: true,
  items_variant: true,
  amount_in_words: true,
  totals_tax: true,
  customer_notes: true,
  internal_notes: false,
  qr: true,
  barcode: true,
  signature: true,
  footer_policy: true,
  footer_support: true,
  footer_thanks: true,
  legal_text: true,
};

/** Per-kind section overrides. */
const KIND_SECTION_OVERRIDES: Partial<Record<DocumentKind, Partial<Record<DocumentSectionKey, boolean>>>> =
  {
    packing_slip: {
      items_images: true,
      paid_stamp: false,
      amount_in_words: false,
      totals_tax: false,
      internal_notes: true,
      signature: false,
      legal_text: false,
    },
    shipping_label: {
      seller_block: false,
      buyer_block: false,
      meta_table: false,
      items_images: false,
      amount_in_words: false,
      totals_tax: false,
      customer_notes: false,
      signature: false,
      footer_policy: false,
      footer_support: false,
      footer_thanks: false,
      legal_text: false,
    },
    receipt: {
      ship_to_block: false,
      items_images: false,
      amount_in_words: false,
      signature: false,
      legal_text: false,
    },
  };

/** Effective section map for a kind, before user settings are applied. */
export function defaultSections(kind: DocumentKind): Record<DocumentSectionKey, boolean> {
  return { ...BASE_SECTIONS, ...(KIND_SECTION_OVERRIDES[kind] ?? {}) };
}

const KIND_DEFAULTS: Record<DocumentKind, DocumentKindConfig> = (
  Object.keys(DOCUMENT_TITLES) as DocumentKind[]
).reduce(
  (acc, kind) => {
    acc[kind] = {
      title: DOCUMENT_TITLES[kind],
      template: kind === "receipt" || kind === "shipping_label" ? "compact" : "classic",
      paper:
        kind === "shipping_label" ? "label_4x6" : kind === "receipt" ? "thermal_80" : "a4",
      sections: {},
      number_format:
        kind === "invoice"
          ? "{PREFIX}{YYYY}-{SEQ:5}"
          : kind === "packing_slip"
            ? "PS-{YYYY}-{SEQ:5}"
            : "{PREFIX}{SEQ:6}",
    };
    return acc;
  },
  {} as Record<DocumentKind, DocumentKindConfig>,
);

export const DEFAULT_DOCUMENT_SETTINGS: DocumentSettings = {
  company: {
    logo_url: "",
    logo_height_mm: 12,
    legal_name: "",
    address: "",
    phone: "",
    email: "",
    website: "",
    bin: "",
    tin: "",
  },
  theme: {
    ink: "#111111",
    muted: "#6b6b6b",
    accent: "#111111",
    display_font: "poppins",
    body_font: "poppins",
    base_pt: 9,
  },
  codes: {
    qr_enabled: true,
    qr_payload: "tracking_url",
    qr_size_mm: 22,
    barcode: "code128",
    barcode_payload: "order_number",
    barcode_height_mm: 12,
    barcode_show_text: true,
  },
  text: {
    footer_text: "",
    return_policy:
      "Returns and exchanges accepted within 24 hours of delivery, unworn and with tags intact.",
    support_text: "",
    thank_you: "Thank you for choosing ELENORM.",
    legal_text: "",
    terms: "",
  },
  kinds: KIND_DEFAULTS,
};

/** Deep-merge persisted settings over the defaults. Never mutates inputs. */
export function resolveDocumentSettings(
  persisted: Partial<DocumentSettings> | null | undefined,
): DocumentSettings {
  const p = persisted ?? {};
  const kinds = {} as Record<DocumentKind, DocumentKindConfig>;
  for (const kind of Object.keys(DOCUMENT_TITLES) as DocumentKind[]) {
    const base = KIND_DEFAULTS[kind];
    const over: Partial<DocumentKindConfig> = p.kinds?.[kind] ?? {};
    kinds[kind] = {
      ...base,
      ...over,
      sections: { ...defaultSections(kind), ...(over.sections ?? {}) },
    };
  }
  return {
    company: { ...DEFAULT_DOCUMENT_SETTINGS.company, ...(p.company ?? {}) },
    theme: { ...DEFAULT_DOCUMENT_SETTINGS.theme, ...(p.theme ?? {}) },
    codes: { ...DEFAULT_DOCUMENT_SETTINGS.codes, ...(p.codes ?? {}) },
    text: { ...DEFAULT_DOCUMENT_SETTINGS.text, ...(p.text ?? {}) },
    kinds,
  };
}

/** Effective config for one kind, with sections always fully populated. */
export function kindConfig(settings: DocumentSettings, kind: DocumentKind): DocumentKindConfig {
  const resolved = settings.kinds?.[kind];
  if (resolved && resolved.sections) return resolved;
  return resolveDocumentSettings(settings).kinds[kind]!;
}
