/**
 * Abandoned cart recovery — server-only engine.
 *
 * Responsibilities:
 *  - capture/refresh an open cart snapshot for a shopper who entered an email
 *    at checkout but never completed the order
 *  - send exactly one recovery email once the cart has been idle long enough
 *  - close the record when the shopper does place an order
 *
 * Gated by the `abandoned_cart_email` feature flag. Server-only module:
 * never import this from a component.
 */

const SITE = "https://www.elenormbd.shop";

/** Cart must be idle this long before a reminder is sent (minutes). */
export const DEFAULT_DELAY_MINUTES = 360; // 6 hours
/** Never remind about a cart older than this (stale pricing / stock). */
export const MAX_AGE_HOURS = 168; // 7 days

export type AbandonedCartItemSnapshot = {
  name: string;
  slug: string;
  size: string;
  color?: string | null;
  qty: number;
  price: number;
  image?: string | null;
  variantId: string;
  productId: string;
};

export type AbandonedBatchResult = {
  ok: boolean;
  scanned: number;
  sent: number;
  failed: number;
  skipped: number;
  reason?: string;
};

function esc(s: string) {
  return String(s).replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
}

const taka = (n: number) => `৳${Math.round(n).toLocaleString("en-US")}`;

/**
 * Resolve the reminder delay from the flag config (Admin → Features), falling
 * back to the 6-hour default when unset or nonsensical.
 */
export async function resolveDelayMinutes(): Promise<number> {
  try {
    const { getFlagConfig } = await import("./feature-flags.server");
    const cfg = (await getFlagConfig?.("abandoned_cart_email")) as
      { delay_minutes?: unknown } | null | undefined;
    const raw = Number((cfg as any)?.delay_minutes);
    if (Number.isFinite(raw) && raw >= 15 && raw <= 4320) return Math.floor(raw);
  } catch {
    /* config helper unavailable → default */
  }
  return DEFAULT_DELAY_MINUTES;
}

/**
 * Close any open cart for this email once an order lands. Best-effort: called
 * from the order pipeline and must never throw into it.
 */
export async function markCartRecovered(email: string, orderId: string): Promise<void> {
  const clean = email.trim().toLowerCase();
  if (!clean) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  await supabaseAdmin
    .from("abandoned_carts")
    .update({ recovered_at: new Date().toISOString(), order_id: orderId })
    .is("recovered_at", null)
    .ilike("email", clean);
}

/**
 * Send one batch of recovery emails.
 * `limit` caps sends per run so a spike can never blow the email quota.
 */
export async function runAbandonedCartBatch(
  triggeredBy: string,
  limit = 25,
): Promise<AbandonedBatchResult> {
  const { isFlagOn } = await import("./feature-flags.server");
  if (!(await isFlagOn("abandoned_cart_email"))) {
    return { ok: true, scanned: 0, sent: 0, failed: 0, skipped: 0, reason: "flag_disabled" };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const delayMinutes = await resolveDelayMinutes();
  const cutoff = new Date(Date.now() - delayMinutes * 60_000).toISOString();
  const oldest = new Date(Date.now() - MAX_AGE_HOURS * 3600_000).toISOString();

  const { data, error } = await supabaseAdmin
    .from("abandoned_carts")
    .select(
      "id, email, customer_name, items, item_count, subtotal_bdt, recovery_token, last_activity_at",
    )
    .is("recovered_at", null)
    .is("reminded_at", null)
    .gt("item_count", 0)
    .lt("last_activity_at", cutoff)
    .gt("last_activity_at", oldest)
    .order("last_activity_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as any[];
  if (rows.length === 0) return { ok: true, scanned: 0, sent: 0, failed: 0, skipped: 0 };

  // Never spend the daily provider allowance that order/shipping mail may need
  // later today. The quota governor tells us how much low-priority headroom
  // exists right now; the batch never exceeds it.
  const { lowPriorityBudget } = await import("./email/quota.server");
  const budget = await lowPriorityBudget();
  const effectiveLimit = Math.max(0, Math.min(limit, budget));
  if (effectiveLimit === 0) {
    return {
      ok: true,
      scanned: rows.length,
      sent: 0,
      failed: 0,
      skipped: 0,
      reason: "email_quota_reserved",
    };
  }

  const { sendEmail, wrap } = await import("./email.server");

  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of rows) {
    if (sent >= effectiveLimit) break;

    const items = (Array.isArray(row.items) ? row.items : []) as AbandonedCartItemSnapshot[];
    if (items.length === 0) {
      skipped++;
      continue;
    }

    // Never advertise something that has since sold out or been delisted.
    const variantIds = items.map((i) => i.variantId).filter(Boolean);
    const { data: variants } = await supabaseAdmin
      .from("product_variants")
      .select("id, stock, products!inner(active)")
      .in("id", variantIds.length ? variantIds : ["00000000-0000-0000-0000-000000000000"]);
    const live = new Map((variants ?? []).map((v: any) => [v.id, v]));
    const available = items.filter((i) => {
      const v = live.get(i.variantId) as any;
      return v && (v.stock ?? 0) > 0 && v.products?.active !== false;
    });
    if (available.length === 0) {
      await supabaseAdmin
        .from("abandoned_carts")
        .update({ reminded_at: new Date().toISOString(), last_error: "no_items_available" })
        .eq("id", row.id);
      skipped++;
      continue;
    }

    const recoverUrl = `${SITE}/cart?recover=${encodeURIComponent(row.recovery_token)}`;
    const subtotal = available.reduce((n, i) => n + i.price * i.qty, 0);
    const firstName =
      String(row.customer_name ?? "")
        .trim()
        .split(/\s+/)[0] || "";

    const lines = available
      .map(
        (i) => `
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #eee;font-size:13px;color:#111">
            ${esc(i.name)}${i.size ? ` <span style="color:#888">· ${esc(i.size)}</span>` : ""}${
              i.color ? ` <span style="color:#888">· ${esc(i.color)}</span>` : ""
            }
            <span style="color:#888"> × ${i.qty}</span>
          </td>
          <td align="right" style="padding:12px 0;border-bottom:1px solid #eee;font-size:13px;color:#111">${esc(
            taka(i.price * i.qty),
          )}</td>
        </tr>`,
      )
      .join("");

    const title = "You left something behind";
    const inner = `
      <tr><td style="padding:32px 32px 0">
        <h1 style="margin:0;font-size:20px;font-weight:600;letter-spacing:-0.01em;color:#111">Still thinking it over?</h1>
        <p style="margin:12px 0 0;font-size:14px;line-height:1.7;color:#444">
          ${firstName ? `${esc(firstName)}, your` : "Your"} cart is still saved. Pick up exactly where you left off — one tap restores everything.
        </p>
        <table width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;border-collapse:collapse">
          ${lines}
          <tr>
            <td style="padding:14px 0;font-size:13px;font-weight:600;color:#111">Subtotal</td>
            <td align="right" style="padding:14px 0;font-size:13px;font-weight:600;color:#111">${esc(taka(subtotal))}</td>
          </tr>
        </table>
        <p style="margin:16px 0 0">
          <a href="${esc(recoverUrl)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font-size:11px;letter-spacing:0.2em;text-transform:uppercase;padding:14px 28px">Restore my cart</a>
        </p>
        <p style="margin:24px 0 0;font-size:11px;color:#9e9e9e;line-height:1.6">
          Items are not reserved and stock can sell out. If you already ordered, ignore this — you will not get another reminder.
        </p>
      </td></tr>`;

    try {
      const html = await wrap(title, inner, {
        preheader: `Your ELENORM cart (${available.length} item${available.length === 1 ? "" : "s"}) is saved.`,
      });
      const res = await sendEmail({
        to: row.email,
        subject: title,
        html,
        event: "abandoned_cart",
        triggered_by: `abandoned_cart:${triggeredBy}`,
      });

      // Quota hold-back is temporary: leave the cart untouched so the next run
      // can still remind this shopper once headroom returns.
      if (res.status === "skipped" && (res.error ?? "").startsWith("quota:")) {
        skipped++;
        break;
      }

      if (res.status === "sent" || res.status === "skipped") {
        await supabaseAdmin
          .from("abandoned_carts")
          .update({
            reminded_at: new Date().toISOString(),
            remind_count: (row.remind_count ?? 0) + 1,
            last_error: res.status === "skipped" ? (res.error ?? "skipped") : null,
          })
          .eq("id", row.id);
        sent++;
      } else {
        await supabaseAdmin
          .from("abandoned_carts")
          .update({ last_error: (res.error ?? "send failed").slice(0, 300) })
          .eq("id", row.id);
        failed++;
      }
    } catch (e) {
      await supabaseAdmin
        .from("abandoned_carts")
        .update({ last_error: (e as Error).message.slice(0, 300) })
        .eq("id", row.id);
      failed++;
    }
  }

  return { ok: true, scanned: rows.length, sent, failed, skipped };
}
