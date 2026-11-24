/**
 * Low-level Steadfast API client.
 *
 * Server-only module (never imported by the browser).
 */
// Steadfast Courier Limited — REST v1 client.
// Docs: https://portal.packzy.com/api/v1
// Auth: Api-Key + Secret-Key headers.

import { fetchWithTimeout } from "./http.server";

const BASE = "https://portal.packzy.com/api/v1";
const STEADFAST_TIMEOUT_MS = 15_000;

async function headers(): Promise<Record<string, string>> {
  const { getApiKey } = await import("./api-keys.server");
  const apiKey = (await getApiKey("STEADFAST_API_KEY")) || process.env.STEADFAST_API_KEY;
  const secret = (await getApiKey("STEADFAST_SECRET_KEY")) || process.env.STEADFAST_SECRET_KEY;
  if (!apiKey || !secret) {
    throw new Error("Steadfast is not configured. Set STEADFAST_API_KEY and STEADFAST_SECRET_KEY.");
  }
  return {
    "Api-Key": apiKey,
    "Secret-Key": secret,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

export type SteadfastCreateOrderInput = {
  invoice: string; // your order number
  recipient_name: string;
  recipient_phone: string; // 11-digit BD
  recipient_address: string;
  cod_amount: number; // in BDT
  note?: string;
};

export type SteadfastCreateOrderResult = {
  status: number;
  message: string;
  consignment: {
    consignment_id: number;
    invoice: string;
    tracking_code: string;
    recipient_name: string;
    recipient_phone: string;
    recipient_address: string;
    cod_amount: number;
    status: string;
    note?: string | null;
    created_at: string;
    updated_at: string;
  };
};

export async function steadfastCreateOrder(
  input: SteadfastCreateOrderInput,
): Promise<SteadfastCreateOrderResult> {
  const h = await headers();
  const res = await fetchWithTimeout(
    `${BASE}/create_order`,
    {
      method: "POST",
      headers: h,
      body: JSON.stringify({
        invoice: input.invoice,
        recipient_name: input.recipient_name,
        recipient_phone: input.recipient_phone,
        recipient_address: input.recipient_address,
        cod_amount: Math.max(0, Math.round(input.cod_amount)),
        note: input.note ?? "",
      }),
    },
    STEADFAST_TIMEOUT_MS,
    "steadfast.create_order",
  );
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`Steadfast create_order failed [${res.status}]: ${body}`);
  }
  return JSON.parse(body) as SteadfastCreateOrderResult;
}

export async function steadfastStatusByInvoice(invoice: string) {
  const h = await headers();
  const res = await fetchWithTimeout(
    `${BASE}/status_by_invoice/${encodeURIComponent(invoice)}`,
    { headers: h },
    STEADFAST_TIMEOUT_MS,
    "steadfast.status_by_invoice",
  );
  const body = await res.text();
  if (!res.ok) throw new Error(`Steadfast status failed [${res.status}]: ${body}`);
  return JSON.parse(body) as {
    status: number;
    delivery_status:
      | "pending"
      | "delivered_approval_pending"
      | "partial_delivered_approval_pending"
      | "cancelled_approval_pending"
      | "unknown_approval_pending"
      | "delivered"
      | "partial_delivered"
      | "cancelled"
      | "hold"
      | "in_review"
      | "unknown";
  };
}

export async function steadfastStatusByConsignmentId(id: number) {
  const h = await headers();
  const res = await fetchWithTimeout(
    `${BASE}/status_by_cid/${id}`,
    { headers: h },
    STEADFAST_TIMEOUT_MS,
    "steadfast.status_by_cid",
  );
  const body = await res.text();
  if (!res.ok) throw new Error(`Steadfast status failed [${res.status}]: ${body}`);
  return JSON.parse(body);
}

export async function steadfastBalance() {
  const h = await headers();
  const res = await fetchWithTimeout(
    `${BASE}/get_balance`,
    { headers: h },
    STEADFAST_TIMEOUT_MS,
    "steadfast.get_balance",
  );
  const body = await res.text();
  if (!res.ok) throw new Error(`Steadfast balance failed [${res.status}]: ${body}`);
  return JSON.parse(body) as { status: number; current_balance: number };
}
