/**
 * Order → DocumentModel emitter.
 *
 * This is the only place that knows the shape of an order row. Templates render
 * `DocumentModel` exclusively, so adding a new document kind (credit note,
 * quotation…) means adding another emitter here — never a new layout fork.
 *
 * Pure module: no React, no DOM, no network.
 *
 * Shared TypeScript module.
 */
import type { SiteSettings } from "@/lib/settings";
import { formatDocumentNumber } from "./numbering";
import { DOCUMENT_TITLES, kindConfig } from "./defaults";
import type {
  CodePayload,
  DocumentKind,
  DocumentLine,
  DocumentModel,
  DocumentSettings,
  DocumentTotals,
} from "./types";

/** Order item row as returned by `adminGetOrder`. */
export type OrderItemRow = {
  id: string;
  product_id?: string | null;
  name_snapshot?: string | null;
  size_snapshot?: string | null;
  color_snapshot?: string | null;
  sku_snapshot?: string | null;
  image_snapshot?: string | null;
  image_url?: string | null;
  qty: number;
  price_snapshot: number;
};

/** Order row as returned by `adminGetOrder` (only fields documents consume). */
export type OrderRow = {
  id: string;
  order_number: string;
  created_at: string;
  status?: string | null;
  customer_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  area?: string | null;
  district?: string | null;
  city?: string | null;
  postal_code?: string | null;
  pathao_city_name?: string | null;
  pathao_zone_name?: string | null;
  pathao_area_name?: string | null;
  courier?: string | null;
  pathao_consignment_id?: string | null;
  pathao_tracking_url?: string | null;
  subtotal_bdt: number;
  discount_bdt: number;
  delivery_fee_bdt: number;
  total_bdt: number;
  payment_method?: string | null;
  payment_status?: string | null;
  transaction_number?: string | null;
  customer_notes?: string | null;
  /** Staff-only note (never printed unless the internal-notes section is on). */
  internal_notes?: string | null;
  /** Legacy free-text note column. */
  notes?: string | null;
  /** Optional gift flag (populated by the fulfilment phase). */
  is_gift?: boolean | null;
  promo_snapshot?: { code?: string | null } | null;
  order_items?: OrderItemRow[];
};

const clean = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const int = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
};

/**
 * Convert a monetary amount to English words using Indian numbering
 * (crore / lakh / thousand), as required on Bangladeshi commercial invoices.
 *
 * Rounds to the nearest whole unit (BDT paisa is not used in the shop), and
 * renders negatives — credit notes legitimately carry a negative total.
 */
export function amountInWords(nRaw: number, unit = "Taka"): string {
  const rounded = Math.round(Number(nRaw) || 0);
  const negative = rounded < 0;
  const n = Math.abs(rounded);
  if (n === 0) return `Zero ${unit} Only`;
  const a = [
    "",
    "One",
    "Two",
    "Three",
    "Four",
    "Five",
    "Six",
    "Seven",
    "Eight",
    "Nine",
    "Ten",
    "Eleven",
    "Twelve",
    "Thirteen",
    "Fourteen",
    "Fifteen",
    "Sixteen",
    "Seventeen",
    "Eighteen",
    "Nineteen",
  ];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (x: number): string =>
    x < 20 ? a[x] : `${b[Math.floor(x / 10)]}${x % 10 ? " " + a[x % 10] : ""}`;
  const three = (x: number): string => {
    const h = Math.floor(x / 100);
    const r = x % 100;
    return `${h ? a[h] + " Hundred" + (r ? " " : "") : ""}${r ? two(r) : ""}`;
  };
  // Recursive so counts above 99 crore (arab and beyond) still read correctly
  // instead of producing "undefined".
  const words = (x: number): string => {
    if (x <= 0) return "";
    const crore = Math.floor(x / 10000000);
    const lakh = Math.floor((x % 10000000) / 100000);
    const thousand = Math.floor((x % 100000) / 1000);
    const rest = x % 1000;
    const parts: string[] = [];
    if (crore) parts.push(`${words(crore)} Crore`);
    if (lakh) parts.push(`${two(lakh)} Lakh`);
    if (thousand) parts.push(`${two(thousand)} Thousand`);
    if (rest) parts.push(three(rest));
    return parts.join(" ");
  };
  const body = words(n).replace(/\s+/g, " ").trim();
  return `${negative ? "Minus " : ""}${body} ${unit} Only`;
}

const PAYMENT_LABELS: Record<string, string> = {
  cod: "Cash on Delivery",
  bkash: "bKash",
  nagad: "Nagad",
  rocket: "Rocket",
  bank: "Bank Transfer",
  card: "Card",
};

const COURIER_LABELS: Record<string, string> = {
  pathao: "Pathao",
  steadfast: "Steadfast",
};

function titleCase(v: string): string {
  return v ? v.charAt(0).toUpperCase() + v.slice(1) : "";
}

function payloadValue(payload: CodePayload, order: OrderRow, origin: string): string {
  switch (payload) {
    case "order_id":
      return order.id;
    case "order_number":
      return order.order_number || order.id.slice(0, 8).toUpperCase();
    case "tracking_url":
    default:
      return `${(origin ?? "").replace(/\/+$/, "")}/order/${order.id}`;
  }
}

function computeTotals(order: OrderRow, settings: SiteSettings): DocumentTotals {
  const subtotal = int(order.subtotal_bdt);
  const discount = int(order.discount_bdt);
  const delivery = int(order.delivery_fee_bdt);
  const total = int(order.total_bdt);
  const rate = Number(settings.store?.tax_rate) || 0;
  // Bangladesh VAT is quoted inclusive of the displayed price, so the tax is
  // extracted from the grand total rather than added on top.
  const tax = rate > 0 ? Math.round((total * rate) / (100 + rate)) : 0;
  // Settlement is driven purely by payment verification: a verified COD order
  // has had its cash collected, an unverified one has not — regardless of the
  // payment method.
  const paid = order.payment_status === "verified" ? total : 0;

  return {
    subtotal,
    discount,
    coupon: clean(order.promo_snapshot?.code),
    delivery,
    tax,
    tax_rate: rate,
    tax_inclusive: true,
    total,
    paid,
    balance_due: Math.max(0, total - paid),
  };
}

function buildLines(order: OrderRow): DocumentLine[] {
  return (order.order_items ?? []).map((it, i) => {
    const size = clean(it.size_snapshot);
    const color = clean(it.color_snapshot);
    const qty = Math.max(0, int(it.qty));
    const unit = int(it.price_snapshot);
    return {
      id: it.id || `line-${i}`,
      index: i + 1,
      title: clean(it.name_snapshot) || "Item",
      variant: [size ? `Size ${size}` : "", color].filter(Boolean).join(" · "),
      size,
      color,
      sku: clean(it.sku_snapshot),
      image_url: clean(it.image_snapshot) || clean(it.image_url),
      qty,
      unit,
      amount: qty * unit,
    };
  });
}

export type EmitOptions = {
  kind: DocumentKind;
  order: OrderRow;
  settings: SiteSettings;
  documents: DocumentSettings;
  /** Absolute origin used for tracking URLs (QR). */
  origin?: string;
};

/** Build a render-ready document from a live order row. */
export function emitOrderDocument({
  kind,
  order,
  settings,
  documents,
  origin = "",
}: EmitOptions): DocumentModel {
  const cfg = kindConfig(documents, kind);
  const store = settings.store ?? ({} as SiteSettings["store"]);
  const contact = settings.contact ?? ({} as SiteSettings["contact"]);
  const brand = clean(settings.brand?.name) || "ELENORM";
  const company = documents.company;

  const issued = new Date(order.created_at);
  const issuedAt = isNaN(issued.getTime()) ? new Date() : issued;
  const due = new Date(issuedAt.getTime() + 7 * 24 * 60 * 60 * 1000);

  const totals = computeTotals(order, settings);
  const lines = buildLines(order);
  const paymentMethod = clean(order.payment_method);
  const paymentStatus = clean(order.payment_status);
  const courierKey = clean(order.courier) || clean(settings.shipping?.default_courier);

  const sellerLines = [
    clean(company.legal_name) || clean(store.business_legal_name) || brand,
    clean(company.address) || clean(store.business_address) || clean(contact.address),
    clean(company.phone) || clean(store.business_phone) || clean(contact.phone),
    clean(company.website),
    clean(company.bin) || clean(store.bin) ? `BIN · ${clean(company.bin) || clean(store.bin)}` : "",
    clean(company.tin) || clean(store.tin) ? `TIN · ${clean(company.tin) || clean(store.tin)}` : "",
  ].filter(Boolean);

  const shipLines = [
    clean(order.address),
    [clean(order.pathao_area_name), clean(order.pathao_zone_name)].filter(Boolean).join(", "),
    [
      clean(order.pathao_city_name) || clean(order.city) || clean(order.district),
      clean(order.postal_code),
    ]
      .filter(Boolean)
      .join(" "),
  ].filter(Boolean);

  const deliveryArea = order.area === "dhaka" ? "Inside Dhaka" : "Outside Dhaka";

  const meta = [
    { label: "Order", value: order.order_number || order.id.slice(0, 8).toUpperCase() },
    {
      label: "Date",
      value: issuedAt.toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    },
    { label: "Order status", value: titleCase(clean(order.status)) || "—" },
    {
      label: "Payment",
      value:
        `${PAYMENT_LABELS[paymentMethod] ?? (titleCase(paymentMethod) || "—")}` +
        (paymentStatus ? ` · ${titleCase(paymentStatus)}` : ""),
    },
    { label: "Courier", value: COURIER_LABELS[courierKey] ?? (titleCase(courierKey) || "—") },
    { label: "Delivery area", value: deliveryArea },
  ];

  return {
    kind,
    title: clean(cfg.title) || DOCUMENT_TITLES[kind],
    number: formatDocumentNumber(cfg.number_format, {
      recordNumber: order.order_number || "",
      recordId: order.id,
      date: issuedAt,
      prefix: clean(store.invoice_prefix) || "INV-",
    }),
    record_id: order.id,
    record_number: order.order_number || order.id.slice(0, 8).toUpperCase(),
    issued_at: issuedAt.toISOString(),
    due_at: due.toISOString(),
    currency: clean(store.currency) || "BDT",
    currency_symbol: clean(store.currency_symbol) || "৳",
    status: {
      order: titleCase(clean(order.status)),
      payment: titleCase(paymentStatus),
      // The PAID stamp must agree with the balance-due figure, so an unpaid
      // COD order is never stamped as settled.
      paid: paymentStatus === "verified",
    },
    seller: {
      label: "From",
      name: brand,
      lines: sellerLines,
      email: clean(company.email) || clean(contact.email),
      phone: clean(company.phone) || clean(store.business_phone) || clean(contact.phone),
    },
    buyer: {
      label: "Billed to",
      name: clean(order.customer_name) || "—",
      lines: [clean(order.phone), clean(order.email)].filter(Boolean),
      email: clean(order.email),
      phone: clean(order.phone),
    },
    ship_to: {
      label: "Ship to",
      name: clean(order.customer_name) || "—",
      lines: shipLines.length ? shipLines : ["—"],
      email: clean(order.email),
      phone: clean(order.phone),
    },
    meta,
    lines,
    totals,
    payment: {
      method: PAYMENT_LABELS[paymentMethod] ?? titleCase(paymentMethod),
      status: titleCase(paymentStatus),
      transaction: clean(order.transaction_number),
    },
    fulfilment: {
      courier: COURIER_LABELS[courierKey] ?? titleCase(courierKey),
      delivery_area: deliveryArea,
      city: clean(order.pathao_city_name) || clean(order.city) || clean(order.district),
      zone: clean(order.pathao_zone_name),
      area: clean(order.pathao_area_name),
      tracking_code: clean(order.pathao_consignment_id),
      gift: Boolean(order.is_gift),
      total_units: lines.reduce((s, l) => s + l.qty, 0),
    },
    notes: {
      customer: clean(order.customer_notes),
      internal: clean(order.internal_notes) || clean(order.notes),
    },
    codes: {
      qr_value: payloadValue(documents.codes.qr_payload, order, origin),
      barcode_value: payloadValue(documents.codes.barcode_payload, order, origin),
    },
    amount_in_words: amountInWords(
      totals.total,
      clean(store.currency) === "BDT" ? "Taka" : clean(store.currency) || "Taka",
    ),
  };
}
