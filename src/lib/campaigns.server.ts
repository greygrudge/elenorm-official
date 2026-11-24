/**
 * Multi-channel broadcast campaign engine (email · web push · storefront banner).
 *
 * Server-only module — never import from browser code. All operational logic
 * lives here; `src/lib/campaigns.functions.ts` is a thin RPC wrapper.
 *
 * Edge-safe: no Node-only imports, no filesystem, no child processes.
 */

export const CAMPAIGN_CHANNELS = ["email", "push", "storefront_banner"] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];

export const CAMPAIGN_SEGMENTS = [
  "all_subscribers",
  "registered_customers",
  "repeat_buyers",
  "lapsed_90d",
  "custom",
] as const;
export type CampaignSegment = (typeof CAMPAIGN_SEGMENTS)[number];

export type Recipient = {
  key: string;
  type: "email" | "push";
  customer_id: string | null;
  name?: string | null;
};

const esc = (s: string) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

/* ------------------------------------------------------------------ */
/* Audience resolution                                                 */
/* ------------------------------------------------------------------ */

/** Every signed-up account, keyed by email (auth is the only email source). */
async function authUsers(): Promise<Array<{ id: string; email: string }>> {
  const sb = await admin();
  const out: Array<{ id: string; email: string }> = [];
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    const users = data?.users ?? [];
    for (const u of users) {
      if (u.email) out.push({ id: u.id, email: String(u.email).toLowerCase() });
    }
    if (users.length < 1000) break;
  }
  return out;
}

/**
 * Resolve a segment to a de-duplicated recipient list per channel.
 * `channels` decides whether push recipients are materialised at all.
 */
export async function resolveCampaignAudience(
  segment: CampaignSegment,
  filter: any,
  channels: CampaignChannel[],
): Promise<Recipient[]> {
  const sb = await admin();
  const wantEmail = channels.includes("email");
  const wantPush = channels.includes("push");
  if (!wantEmail && !wantPush) return [];

  // 1. Build the email + user-id universe for the segment.
  const emails = new Map<string, string | null>(); // email -> user_id
  const userIds = new Set<string>();

  const addUser = (id: string | null, email: string | null) => {
    if (email) {
      const e = email.toLowerCase().trim();
      if (e) emails.set(e, emails.get(e) ?? id ?? null);
    }
    if (id) userIds.add(id);
  };

  if (segment === "custom") {
    const list: string[] = Array.isArray(filter?.emails) ? filter.emails : [];
    const accounts = list.length > 0 ? await authUsers() : [];
    const byEmail = new Map(accounts.map((a) => [a.email, a.id]));
    for (const raw of list) {
      const e = String(raw).toLowerCase().trim();
      if (e) addUser(byEmail.get(e) ?? null, e);
    }
  } else if (segment === "all_subscribers") {
    const { data: subs } = await sb
      .from("newsletter_signups")
      .select("email")
      .is("unsubscribed_at", null);
    const accounts = await authUsers();
    const byEmail = new Map(accounts.map((a) => [a.email, a.id]));
    for (const r of subs ?? [])
      addUser(byEmail.get(String(r.email).toLowerCase()) ?? null, r.email);
    // Accounts that opted in via checkout are already in newsletter_signups;
    // registered accounts are additionally reachable on push.
    for (const a of accounts) if (wantPush) userIds.add(a.id);
  } else if (segment === "registered_customers") {
    for (const a of await authUsers()) addUser(a.id, a.email);
  } else if (segment === "repeat_buyers" || segment === "lapsed_90d") {
    const { data: orders } = await sb
      .from("orders")
      .select("email, user_id, created_at")
      .not("email", "is", null)
      .order("created_at", { ascending: false })
      .limit(10000);
    const stats = new Map<string, { count: number; last: number; user_id: string | null }>();
    for (const o of orders ?? []) {
      const e = String(o.email).toLowerCase().trim();
      if (!e) continue;
      const prev = stats.get(e);
      const ts = new Date(o.created_at).getTime();
      if (prev) {
        prev.count++;
        prev.last = Math.max(prev.last, ts);
        prev.user_id = prev.user_id ?? o.user_id ?? null;
      } else {
        stats.set(e, { count: 1, last: ts, user_id: o.user_id ?? null });
      }
    }
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    for (const [email, s] of stats) {
      if (segment === "repeat_buyers" ? s.count >= 2 : s.last < cutoff) addUser(s.user_id, email);
    }
  }

  // 2. Suppress unsubscribed emails (hard opt-out is global).
  const out: Recipient[] = [];
  if (wantEmail && emails.size > 0) {
    const { data: unsub } = await sb
      .from("newsletter_signups")
      .select("email")
      .not("unsubscribed_at", "is", null);
    const blocked = new Set((unsub ?? []).map((r: any) => String(r.email).toLowerCase()));
    for (const [email, uid] of emails) {
      if (blocked.has(email)) continue;
      out.push({ key: email, type: "email", customer_id: uid });
    }
  }

  // 3. Push recipients: only accounts with a live subscription.
  if (wantPush) {
    for (const uid of emails.values()) if (uid) userIds.add(uid);
    const ids = Array.from(userIds);
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const { data: subs } = await sb
        .from("customer_push_subscriptions")
        .select("user_id")
        .in("user_id", chunk);
      const seen = new Set<string>();
      for (const s of subs ?? []) {
        if (seen.has(s.user_id)) continue;
        seen.add(s.user_id);
        out.push({ key: s.user_id, type: "push", customer_id: s.user_id });
      }
    }
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

export type CampaignRow = {
  id: string;
  title: string;
  subject: string | null;
  preview_text: string | null;
  content_text: string;
  content_html: string | null;
  cta_label: string | null;
  cta_url: string | null;
  channels: string[];
  segment_target: string;
  segment_filter_json: any;
  banner_config: any;
  status: string;
  [k: string]: any;
};

/** Render the campaign into the branded transactional email chrome. */
export async function renderCampaignEmail(
  c: Pick<
    CampaignRow,
    "title" | "subject" | "preview_text" | "content_text" | "content_html" | "cta_label" | "cta_url"
  >,
  unsubscribeUrl?: string,
): Promise<{ subject: string; html: string }> {
  const { wrap } = await import("./email.server");
  const bodyHtml =
    c.content_html?.trim() ||
    esc(c.content_text)
      .split(/\n{2,}/)
      .map(
        (p) =>
          `<p style="margin:0 0 14px;font-size:14px;line-height:1.7;color:#111">${p.replace(/\n/g, "<br/>")}</p>`,
      )
      .join("");

  const cta =
    c.cta_url && c.cta_label
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0"><tr><td style="background:#000"><a href="${esc(
          c.cta_url,
        )}" style="display:inline-block;padding:13px 26px;color:#fff;text-decoration:none;font-size:12px;letter-spacing:0.18em;text-transform:uppercase">${esc(
          c.cta_label,
        )}</a></td></tr></table>`
      : "";

  const subject = (c.subject?.trim() || c.title).slice(0, 200);
  const html = await wrap(subject, `${bodyHtml}${cta}`, {
    preheader: c.preview_text ?? undefined,
    showUnsubscribe: true,
    unsubscribeUrl,
  });
  return { subject, html };
}

/* ------------------------------------------------------------------ */
/* Dispatch                                                            */
/* ------------------------------------------------------------------ */

async function loadCampaign(id: string): Promise<CampaignRow> {
  const sb = await admin();
  const { data, error } = await sb
    .from("broadcast_campaigns")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Campaign not found");
  return data as CampaignRow;
}

async function unsubUrl(email: string): Promise<string | undefined> {
  try {
    const { makeUnsubscribeToken } = await import("./email.server");
    const token = await makeUnsubscribeToken(email);
    const base = process.env["PUBLIC_SITE_URL"] || "https://elenormbd.shop";
    return `${base}/unsubscribe?token=${encodeURIComponent(token)}`;
  } catch {
    return undefined;
  }
}

/** Send a single copy of the campaign to one address / account, no logging rows. */
export async function sendCampaignTest(
  id: string,
  target: { email?: string | null; user_id?: string | null },
): Promise<{ email: boolean; push: boolean; error?: string }> {
  const c = await loadCampaign(id);
  const channels = (c.channels ?? []) as CampaignChannel[];
  let emailOk = false;
  let pushOk = false;
  let error: string | undefined;

  if (channels.includes("email") && target.email) {
    const { sendEmail } = await import("./email.server");
    const { subject, html } = await renderCampaignEmail(c, await unsubUrl(target.email));
    const res = await sendEmail({
      to: target.email,
      subject: `[TEST] ${subject}`,
      html,
      event: "newsletter",
      bypassToggle: true,
    });
    emailOk = res.status === "sent";
    if (!emailOk) error = res.error;
  }
  if (channels.includes("push") && target.user_id) {
    const { sendPushToCustomer } = await import("./customer-push.server");
    const r = await sendPushToCustomer({
      user_id: target.user_id,
      title: `[TEST] ${c.title}`,
      body: c.content_text.slice(0, 180),
      url: c.cta_url ?? undefined,
      tag: `campaign-test-${c.id}`,
    });
    pushOk = r.sent > 0;
  }
  return { email: emailOk, push: pushOk, error };
}

/**
 * Execute a campaign across its channels.
 * Idempotent guard: refuses anything already processing/completed.
 * Banner-only campaigns go live (`processing`) without any dispatch work.
 */
export async function dispatchCampaign(id: string) {
  const sb = await admin();
  const c = await loadCampaign(id);
  if (c.status === "processing" || c.status === "completed") {
    throw new Error(`Campaign already ${c.status}`);
  }

  const channels = (c.channels ?? []) as CampaignChannel[];
  const hasBanner = channels.includes("storefront_banner");
  const dispatchChannels = channels.filter((x) => x === "email" || x === "push");

  await sb
    .from("broadcast_campaigns")
    .update({ status: "processing", started_at: new Date().toISOString(), failed_count: 0 })
    .eq("id", id);

  try {
    const recipients = await resolveCampaignAudience(
      c.segment_target as CampaignSegment,
      c.segment_filter_json,
      dispatchChannels,
    );

    await sb.from("broadcast_recipients").delete().eq("campaign_id", id);
    await sb
      .from("broadcast_campaigns")
      .update({ total_recipients: recipients.length })
      .eq("id", id);

    let sent = 0;
    let failed = 0;

    if (recipients.length > 0) {
      const { sendEmail } = await import("./email.server");
      const { sendPushToCustomer } = await import("./customer-push.server");
      const rendered = channels.includes("email")
        ? await renderCampaignEmail(c, "%%UNSUB%%")
        : null;

      const BATCH = 8;
      for (let i = 0; i < recipients.length; i += BATCH) {
        const chunk = recipients.slice(i, i + BATCH);
        const rows = await Promise.all(
          chunk.map(async (r) => {
            let status = "sent";
            let err: string | null = null;
            try {
              if (r.type === "email") {
                // Render once, then swap in each recipient's unsubscribe link.
                const un = await unsubUrl(r.key);
                const res = await sendEmail({
                  to: r.key,
                  subject: rendered!.subject,
                  html: rendered!.html.replace(
                    /%%UNSUB%%/g,
                    un ?? "https://elenormbd.shop/unsubscribe",
                  ),
                  event: "newsletter",
                });
                if (res.status !== "sent") {
                  status = res.status === "skipped" ? "failed" : "failed";
                  err = res.error ?? "not sent";
                }
              } else {
                const res = await sendPushToCustomer({
                  user_id: r.key,
                  title: c.title,
                  body: c.content_text.slice(0, 180),
                  url: c.cta_url ?? undefined,
                  tag: `campaign-${c.id}`,
                });
                if (res.sent === 0) {
                  status = "failed";
                  err = res.skipped > 0 ? "no active subscription" : "push failed";
                }
              }
            } catch (e) {
              status = "failed";
              err = (e as Error).message;
            }
            if (status === "sent") sent++;
            else failed++;
            return {
              campaign_id: id,
              recipient_key: r.key,
              recipient_type: r.type,
              customer_id: r.customer_id,
              status,
              error_message: err,
              sent_at: status === "sent" ? new Date().toISOString() : null,
            };
          }),
        );
        await sb.from("broadcast_recipients").insert(rows);
        await sb
          .from("broadcast_campaigns")
          .update({ sent_count: sent, delivered_count: sent, failed_count: failed })
          .eq("id", id);
      }
    }

    const finalStatus = hasBanner ? "processing" : "completed";
    await sb
      .from("broadcast_campaigns")
      .update({
        status: finalStatus,
        sent_count: sent,
        delivered_count: sent,
        failed_count: failed,
        completed_at: hasBanner ? null : new Date().toISOString(),
      })
      .eq("id", id);

    return { ok: true, total: recipients.length, sent, failed, status: finalStatus };
  } catch (e) {
    await sb.from("broadcast_campaigns").update({ status: "failed" }).eq("id", id);
    throw e;
  }
}

/** Stop a live banner / mark a running campaign finished. */
export async function completeCampaign(id: string) {
  const sb = await admin();
  const { error } = await sb
    .from("broadcast_campaigns")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
  return { ok: true };
}

/** Cron: launch every campaign whose schedule has arrived. */
export async function dispatchDueCampaigns() {
  const sb = await admin();
  const { data: due } = await sb
    .from("broadcast_campaigns")
    .select("id")
    .eq("status", "scheduled")
    .lte("scheduled_for", new Date().toISOString())
    .limit(10);
  const results: Array<{ id: string; ok: boolean; error?: string }> = [];
  for (const row of (due ?? []) as any[]) {
    try {
      await dispatchCampaign(row.id);
      results.push({ id: row.id, ok: true });
    } catch (e) {
      results.push({ id: row.id, ok: false, error: (e as Error).message });
    }
  }
  return { processed: results.length, results };
}

/** Per-recipient telemetry for one campaign. */
export async function campaignRecipients(id: string, status?: string) {
  const sb = await admin();
  let q = sb
    .from("broadcast_recipients")
    .select("*")
    .eq("campaign_id", id)
    .order("created_at", { ascending: false })
    .limit(500);
  if (status && status !== "all") q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}
