/**
 * Back-in-stock waitlist — server-only engine.
 *
 * Responsibilities:
 *  - resolve which pending subscriptions now have stock again
 *  - render + send the restock email through the shared email pipeline
 *  - mark subscriptions as notified (or record the failure for retry)
 *
 * Server-only module: never import from a component.
 */

const SITE = "https://www.elenormbd.shop";

export type BatchResult = {
  ok: boolean;
  scanned: number;
  sent: number;
  failed: number;
  skipped: number;
  reason?: string;
};

type PendingRow = {
  id: string;
  email: string;
  product_id: string;
  variant_id: string | null;
  notify_attempts: number;
};

/** Max delivery attempts before a subscription is parked (kept, not resent). */
const MAX_ATTEMPTS = 3;

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
}

/**
 * Run one batch of restock notifications.
 * `limit` caps sends per run so a large waitlist can never blow the email quota.
 */
export async function runBackInStockBatch(
  triggeredBy: string,
  limit = 25,
): Promise<BatchResult> {
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("back_in_stock_notify"))) {
    return { ok: true, scanned: 0, sent: 0, failed: 0, skipped: 0, reason: "flag_disabled" };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  const { data: pendingRaw, error: pendingErr } = await supabaseAdmin
    .from("back_in_stock_subscriptions")
    .select("id, email, product_id, variant_id, notify_attempts")
    .is("notified_at", null)
    .is("cancelled_at", null)
    .lt("notify_attempts", MAX_ATTEMPTS)
    .order("created_at", { ascending: true })
    .limit(500);
  if (pendingErr) throw new Error(pendingErr.message);

  const pending = (pendingRaw ?? []) as PendingRow[];
  if (pending.length === 0) {
    return { ok: true, scanned: 0, sent: 0, failed: 0, skipped: 0 };
  }

  // Resolve current stock for every product/variant referenced by the waitlist.
  const productIds = [...new Set(pending.map((p) => p.product_id))];
  const [{ data: products }, { data: variants }] = await Promise.all([
    supabaseAdmin
      .from("products")
      .select("id, name, slug, active, price_bdt")
      .in("id", productIds),
    supabaseAdmin
      .from("product_variants")
      .select("id, product_id, size, color, stock")
      .in("product_id", productIds),
  ]);

  const productById = new Map((products ?? []).map((p: any) => [p.id, p]));
  const variantById = new Map((variants ?? []).map((v: any) => [v.id, v]));
  const stockByProduct = new Map<string, number>();
  for (const v of variants ?? []) {
    const cur = stockByProduct.get((v as any).product_id) ?? 0;
    stockByProduct.set((v as any).product_id, cur + Math.max(0, (v as any).stock ?? 0));
  }

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  const { sendEmail, wrap } = await import("./email.server");

  for (const sub of pending) {
    if (sent >= limit) break;

    const product = productById.get(sub.product_id) as any;
    if (!product || product.active === false) {
      skipped++;
      continue;
    }

    const variant = sub.variant_id ? (variantById.get(sub.variant_id) as any) : null;
    const available = variant
      ? (variant.stock ?? 0) > 0
      : (stockByProduct.get(sub.product_id) ?? 0) > 0;
    if (!available) {
      skipped++;
      continue;
    }

    const variantLabel = variant
      ? [variant.size, variant.color].filter(Boolean).join(" · ")
      : "";
    const url = `${SITE}/product/${product.slug}`;
    const title = `${product.name} is back in stock`;

    const inner = `
      <tr><td style="padding:32px 32px 0">
        <h1 style="margin:0;font-size:20px;font-weight:600;letter-spacing:-0.01em;color:#111">Back in stock</h1>
        <p style="margin:12px 0 0;font-size:14px;line-height:1.7;color:#444">
          Good news — <strong>${esc(product.name)}</strong>${
            variantLabel ? ` (${esc(variantLabel)})` : ""
          } is available again.
        </p>
        <p style="margin:8px 0 0;font-size:13px;color:#777">
          Stock is limited and this alert goes out to everyone on the waitlist, so order soon.
        </p>
        <p style="margin:24px 0 0">
          <a href="${esc(url)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-size:11px;letter-spacing:0.2em;text-transform:uppercase;padding:14px 28px">Shop now</a>
        </p>
        <p style="margin:24px 0 0;font-size:11px;color:#9e9e9e;line-height:1.6">
          You asked us to notify you about this item. This is a one-time alert — you are not subscribed to anything else.
        </p>
      </td></tr>`;

    try {
      const html = await wrap(title, inner, {
        preheader: `${product.name} is available again at ELENORM.`,
      });
      const res = await sendEmail({
        to: sub.email,
        subject: title,
        html,
        event: "back_in_stock",
        triggered_by: `back_in_stock:${triggeredBy}`,
      });

      if (res.status === "sent" || res.status === "skipped") {
        await supabaseAdmin
          .from("back_in_stock_subscriptions")
          .update({
            notified_at: new Date().toISOString(),
            notify_attempts: sub.notify_attempts + 1,
            last_error: res.status === "skipped" ? (res.error ?? "skipped") : null,
          })
          .eq("id", sub.id);
        sent++;
      } else {
        await supabaseAdmin
          .from("back_in_stock_subscriptions")
          .update({
            notify_attempts: sub.notify_attempts + 1,
            last_error: res.error ?? "send failed",
          })
          .eq("id", sub.id);
        failed++;
      }
    } catch (e) {
      await supabaseAdmin
        .from("back_in_stock_subscriptions")
        .update({
          notify_attempts: sub.notify_attempts + 1,
          last_error: (e as Error).message.slice(0, 300),
        })
        .eq("id", sub.id);
      failed++;
    }
  }

  return { ok: true, scanned: pending.length, sent, failed, skipped };
}
