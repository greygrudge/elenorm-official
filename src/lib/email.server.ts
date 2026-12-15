/**
 * Low-level server helper to actually send an email through the configured provider.
 *
 * Server-only module (never imported by the browser).
 */
// Server-only email utility. Called from server-fn handlers via dynamic import.
// Sending failures never throw to callers — caller wraps in try/catch, we just log.
//
// As of Phase 1.1, the actual HTTP send goes through the provider-agnostic
// dispatcher in ./email/providers.server.ts. Brevo is the default primary
// provider, Resend the fallback; per-category overrides are configurable
// from the admin panel (Emails → Providers).

import { getApiKey } from "./api-keys.server";
import {
  dispatch as dispatchEmail,
  resolvePolicy,
  DEFAULT_PROVIDERS_CONFIG,
  type ProvidersConfig,
} from "./email/providers.server";

const RESEND_API_URL = "https://api.resend.com";

export type EmailEventKey =
  | "order_confirmed"
  | "order_shipped"
  | "order_delivered"
  | "order_cancelled"
  | "return_update"
  | "newsletter"
  | "welcome"
  | "newsletter_welcome"
  | "review_thanks"
  | "review_request"
  | "admin_new_order"
  | "admin_new_review"
  | "back_in_stock"
  | "abandoned_cart"
  | "contact_ack"
  | "contact_admin_alert"
  | "test";

// Template registry keys — one row per key in email_template_overrides.
export const TEMPLATE_KEYS = [
  "order_confirmation",
  "order_status_confirmed",
  "order_status_shipped",
  "order_status_delivered",
  "order_status_cancelled",
  "return_approved",
  "return_rejected",
  "return_completed",
  "newsletter",
  "welcome",
  "newsletter_welcome",
  "review_thanks",
  "review_request",
  "contact_ack",
  "contact_admin_alert",
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const TEMPLATE_META: Record<
  TemplateKey,
  { label: string; event: EmailEventKey; vars: string[] }
> = {
  order_confirmation: {
    label: "Order confirmation (with items)",
    event: "order_confirmed",
    vars: [
      "order_number",
      "customer_name",
      "total",
      "subtotal",
      "delivery_fee",
      "discount",
      "payment_method",
      "items_html",
      "track_url",
    ],
  },
  order_status_confirmed: {
    label: "Order confirmed (status)",
    event: "order_confirmed",
    vars: ["order_number", "customer_name", "track_url"],
  },
  order_status_shipped: {
    label: "Order shipped",
    event: "order_shipped",
    vars: ["order_number", "customer_name", "track_url"],
  },
  order_status_delivered: {
    label: "Order delivered",
    event: "order_delivered",
    vars: ["order_number", "customer_name", "track_url"],
  },
  order_status_cancelled: {
    label: "Order cancelled",
    event: "order_cancelled",
    vars: ["order_number", "customer_name", "track_url"],
  },
  return_approved: {
    label: "Return approved",
    event: "return_update",
    vars: ["order_number", "customer_name", "admin_note"],
  },
  return_rejected: {
    label: "Return rejected",
    event: "return_update",
    vars: ["order_number", "customer_name", "admin_note"],
  },
  return_completed: {
    label: "Return completed",
    event: "return_update",
    vars: ["order_number", "customer_name", "admin_note"],
  },
  newsletter: {
    label: "Newsletter broadcast",
    event: "newsletter",
    vars: ["subject", "body_html", "unsubscribe_url"],
  },
  welcome: {
    label: "Welcome (new account)",
    event: "welcome",
    vars: ["customer_name", "shop_url"],
  },
  newsletter_welcome: {
    label: "Newsletter — welcome",
    event: "newsletter_welcome",
    vars: ["shop_url", "unsubscribe_url"],
  },
  review_thanks: {
    label: "Review — thank you (approved)",
    event: "review_thanks",
    vars: ["customer_name", "product_name", "product_url", "rating"],
  },
  review_request: {
    label: "Review request (after delivery)",
    event: "review_request",
    vars: ["customer_name", "order_number", "review_url"],
  },
  contact_ack: {
    label: "Contact form — auto-acknowledgement",
    event: "contact_ack",
    vars: ["customer_name", "topic", "order_ref", "message_excerpt"],
  },
  contact_admin_alert: {
    label: "Contact form — admin alert",
    event: "contact_admin_alert",
    vars: [
      "customer_name",
      "customer_email",
      "customer_phone",
      "topic",
      "order_ref",
      "message_text",
      "admin_messages_url",
    ],
  },
};

type SendArgs = {
  to: string;
  subject: string;
  html: string;
  event: EmailEventKey;
  order_id?: string | null;
  triggered_by?: string | null;
  from?: string;
  replyTo?: string;
  bypassToggle?: boolean;
};

type SendResult = { id?: string; error?: string; status: "sent" | "failed" | "skipped" };

import {
  formatPolicyReturnText,
  normalizePolicies,
  resolveZoneRates,
  type PoliciesSettings,
  type ResolvedZoneRates,
} from "./policies";

async function loadPoliciesAndZoneRates(): Promise<{
  policies: PoliciesSettings;
  zoneRates: ResolvedZoneRates;
}> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [settingsRes, zonesRes] = await Promise.all([
      supabaseAdmin
        .from("site_settings")
        .select("key, value")
        .in("key", ["policies", "delivery"]),
      supabaseAdmin
        .from("shipping_zones")
        .select("id, name, districts, fee_bdt, free_threshold_bdt, sort_order")
        .eq("enabled", true)
        .order("sort_order", { ascending: true }),
    ]);
    const rows = settingsRes.data ?? [];
    const policiesRow = rows.find((r) => r.key === "policies")?.value;
    const deliveryRow = (rows.find((r) => r.key === "delivery")?.value ?? null) as
      | { dhaka_fee?: number; outside_fee?: number; free_shipping_threshold?: number }
      | null;
    const zones = (zonesRes.data ?? []).map((z) => ({
      id: z.id,
      name: z.name,
      districts: Array.isArray(z.districts) ? z.districts : [],
      fee_bdt: Number(z.fee_bdt ?? 0),
      free_threshold_bdt:
        z.free_threshold_bdt == null ? null : Number(z.free_threshold_bdt),
      sort_order: Number(z.sort_order ?? 0),
    }));
    return {
      policies: normalizePolicies(policiesRow),
      zoneRates: resolveZoneRates(zones, deliveryRow),
    };
  } catch {
    return {
      policies: normalizePolicies(null),
      zoneRates: resolveZoneRates([], null),
    };
  }
}

async function loadEmailSettings() {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "emails")
      .maybeSingle();
    return (data?.value as any) ?? null;
  } catch {
    return null;
  }
}

async function log(row: {
  to_email: string;
  from_email: string | null;
  subject: string;
  event: string;
  order_id?: string | null;
  status: "sent" | "failed" | "skipped";
  provider?: string | null;
  provider_id?: string | null;
  attempts?: number | null;
  error?: string | null;
  triggered_by?: string | null;
  body_snapshot?: string | null;
}) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("email_send_log").insert(row as any);
  } catch (e) {
    console.warn("[email] log insert failed", (e as Error).message);
  }
}

/**
 * Resolve the effective providers-config, merging admin overrides on top of
 * DEFAULT_PROVIDERS_CONFIG so partial admin JSON never leaves fields unset.
 */
export async function loadProvidersConfig(): Promise<ProvidersConfig> {
  const settings = await loadEmailSettings();
  const raw = (settings?.providers ?? {}) as Partial<ProvidersConfig>;
  return {
    ...DEFAULT_PROVIDERS_CONFIG,
    ...raw,
    enabled_providers: {
      ...DEFAULT_PROVIDERS_CONFIG.enabled_providers,
      ...(raw.enabled_providers ?? {}),
    },
    category_overrides: {
      ...DEFAULT_PROVIDERS_CONFIG.category_overrides,
      ...(raw.category_overrides ?? {}),
    },
  };
}

export async function sendEmail(args: SendArgs): Promise<SendResult> {
  const settings = await loadEmailSettings();
  const events = settings?.events ?? {};
  const fromName: string = settings?.from_name || "ELENORM";
  const fromAddress: string = settings?.from_address || "";
  const replyTo: string = args.replyTo ?? settings?.reply_to ?? "";

  // Category toggle gating (admin can disable an event entirely).
  if (!args.bypassToggle && args.event !== "test" && events[args.event] === false) {
    await log({
      to_email: args.to,
      from_email: fromAddress || null,
      subject: args.subject,
      event: args.event,
      order_id: args.order_id ?? null,
      status: "skipped",
      error: "disabled by admin toggle",
      triggered_by: args.triggered_by ?? null,
      body_snapshot: args.html,
    });
    return { status: "skipped", error: "disabled by admin toggle" };
  }

  const from =
    args.from ?? (fromAddress ? `${fromName} <${fromAddress}>` : "ELENORM <onboarding@resend.dev>");

  // Resolve per-category dispatch policy (primary/fallback/retries/timeout).
  const cfg = await loadProvidersConfig();
  const policy = resolvePolicy(cfg, args.event);

  if (policy.disabled) {
    const err = "no provider available for this category";
    await log({
      to_email: args.to,
      from_email: from,
      subject: args.subject,
      event: args.event,
      order_id: args.order_id ?? null,
      status: "skipped",
      error: err,
      triggered_by: args.triggered_by ?? null,
      body_snapshot: args.html,
    });
    return { status: "skipped", error: err };
  }

  // Quota governor: keep usage inside each provider's plan limits and reserve
  // daily headroom for business-critical mail. Non-critical mail (abandoned
  // carts, newsletters, review nudges) is held back rather than burning the
  // allowance an order confirmation may need later today.
  const { applyQuota, noteSend } = await import("./email/quota.server");
  const quota = await applyQuota(policy, args.event);
  if (quota.blocked) {
    const err = `quota: ${quota.reason ?? "no headroom"}`;
    await log({
      to_email: args.to,
      from_email: from,
      subject: args.subject,
      event: args.event,
      order_id: args.order_id ?? null,
      status: "skipped",
      error: err,
      triggered_by: args.triggered_by ?? null,
      body_snapshot: args.html,
    });
    console.warn(`[email] skipped ${args.event} → ${args.to}: ${err}`);
    return { status: "skipped", error: err };
  }
  const effectivePolicy = quota.policy;

  const result = await dispatchEmail(
    {
      to: args.to,
      subject: args.subject,
      html: args.html,
      from,
      replyTo: replyTo || undefined,
    },
    effectivePolicy,
  );

  if (result.status === "sent" && result.provider) noteSend(result.provider);

  await log({
    to_email: args.to,
    from_email: from,
    subject: args.subject,
    event: args.event,
    order_id: args.order_id ?? null,
    status: result.status,
    provider: result.provider ?? effectivePolicy.primary,
    provider_id: result.id ?? null,
    attempts: result.attempts,
    error: result.error ? result.error.slice(0, 500) : null,
    triggered_by: args.triggered_by ?? null,
    body_snapshot: args.html,
  });

  if (result.status === "sent") return { status: "sent", id: result.id };
  return { status: "failed", error: result.error };
}

// ---------- Chrome + helpers ----------

type ChromeSettings = {
  brandName: string;
  supportEmail: string;
  supportPhone: string;
  whatsapp: string;
  address: string;
  hours: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  copyright: string;
  aboutLine: string;
  siteUrl: string;
};

let _chromeCache: { at: number; data: ChromeSettings } | null = null;

async function loadChromeSettings(): Promise<ChromeSettings> {
  const now = Date.now();
  if (_chromeCache && now - _chromeCache.at < 60_000) return _chromeCache.data;
  const fallback: ChromeSettings = {
    brandName: "ELENORM",
    supportEmail: "elenormbd@gmail.com",
    supportPhone: "+8801540406766",
    whatsapp: "+8801726372143",
    address: "Dhaka, Bangladesh",
    hours: "Sat–Thu · 10am – 8pm",
    instagram: "https://www.instagram.com/elenorm.bd",
    facebook: "https://fb.openinapp.co/at52r",
    tiktok: "",
    copyright: `© ${new Date().getFullYear()} ELENORM. All rights reserved.`,
    aboutLine: "Premium essentials designed for everyday confidence.",
    siteUrl: "https://www.elenormbd.shop",
  };
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("site_settings")
      .select("key,value")
      .in("key", ["brand", "contact", "socials", "footer"]);
    const map = Object.fromEntries((data ?? []).map((r: any) => [r.key, r.value ?? {}]));
    const brand = map.brand ?? {};
    const contact = map.contact ?? {};
    const socials = map.socials ?? {};
    const footer = map.footer ?? {};
    const merged: ChromeSettings = {
      brandName: brand.name || fallback.brandName,
      supportEmail: contact.email || fallback.supportEmail,
      supportPhone: contact.phone || fallback.supportPhone,
      whatsapp: contact.whatsapp || socials.whatsapp || fallback.whatsapp,
      address: contact.address || fallback.address,
      hours: contact.hours || fallback.hours,
      instagram: socials.instagram || "",
      facebook: socials.facebook || "",
      tiktok: socials.tiktok || "",
      copyright: footer.copyright || fallback.copyright,
      aboutLine: footer.about || fallback.aboutLine,
      siteUrl: fallback.siteUrl,
    };
    _chromeCache = { at: now, data: merged };
    return merged;
  } catch {
    return fallback;
  }
}

type WrapOptions = {
  preheader?: string;
  showUnsubscribe?: boolean;
  unsubscribeUrl?: string;
  isAdmin?: boolean;
};

export async function wrap(title: string, inner: string, opts: WrapOptions = {}): Promise<string> {
  const s = await loadChromeSettings();
  const preheader = opts.preheader || "";
  const socialCells: string[] = [];
  if (s.instagram)
    socialCells.push(
      `<a href="${esc(s.instagram)}" style="color:#111;text-decoration:none;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;padding:0 10px">Instagram</a>`,
    );
  if (s.facebook)
    socialCells.push(
      `<a href="${esc(s.facebook)}" style="color:#111;text-decoration:none;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;padding:0 10px">Facebook</a>`,
    );
  if (s.tiktok)
    socialCells.push(
      `<a href="${esc(s.tiktok)}" style="color:#111;text-decoration:none;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;padding:0 10px">TikTok</a>`,
    );
  if (s.whatsapp)
    socialCells.push(
      `<a href="https://wa.me/${esc(s.whatsapp.replace(/[^0-9]/g, ""))}" style="color:#111;text-decoration:none;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;padding:0 10px">WhatsApp</a>`,
    );
  const socialRow = socialCells.length
    ? `<tr><td align="center" style="padding:24px 32px 8px">${socialCells.join('<span style="color:#d4d4d4">·</span>')}</td></tr>`
    : "";

  const unsubBlock =
    opts.showUnsubscribe && opts.unsubscribeUrl
      ? `<div style="margin:12px 0 0;font-size:11px;color:#9e9e9e;line-height:1.6">You are receiving this because you subscribed to ${esc(s.brandName)} updates.<br><a href="${esc(opts.unsubscribeUrl)}" style="color:#616161;text-decoration:underline">Unsubscribe</a></div>`
      : "";

  const audienceTag = opts.isAdmin
    ? `<div style="display:inline-block;padding:4px 10px;background:#0a0a0a;color:#ffffff;font-size:9px;letter-spacing:0.25em;text-transform:uppercase;margin-bottom:20px">Admin</div>`
    : "";

  return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(s.brandName)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&display=swap">
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
  @media (max-width:600px){
    .container{width:100% !important;max-width:100% !important}
    .px{padding-left:24px !important;padding-right:24px !important}
    .py{padding-top:28px !important;padding-bottom:28px !important}
    .hero-h1{font-size:26px !important;line-height:1.2 !important}
    .btn a{display:block !important;width:auto !important}
  }
  a{color:#111}
  @media (prefers-color-scheme: dark){
    .bg-page{background:#0a0a0a !important}
    .bg-card{background:#141414 !important;border-color:#242424 !important}
    .fg{color:#f5f5f5 !important}
    .fg-mute{color:#a3a3a3 !important}
    .fg-link{color:#f5f5f5 !important}
    .border-t{border-top-color:#242424 !important}
    .border-b{border-bottom-color:#242424 !important}
    .divider{border-color:#242424 !important}
    .btn a{background:#f5f5f5 !important;color:#0a0a0a !important}
    a{color:#f5f5f5 !important}
    .wordmark{color:#f5f5f5 !important}
  }
</style>
</head>
<body class="bg-page fg" style="margin:0;padding:0;background:#f5f4ef;font-family:'Poppins',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#111;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale">
<div style="display:none;overflow:hidden;line-height:1px;opacity:0;max-height:0;max-width:0;color:transparent">${esc(preheader)}${"&nbsp;&#847;".repeat(80)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="bg-page" style="background:#f5f4ef;padding:40px 12px">
<tr><td align="center">

<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="container" style="max-width:600px;width:100%">
<tr><td align="center" style="padding:0 0 24px">
<div class="wordmark" style="font-family:'Poppins',Helvetica,Arial,sans-serif;font-size:16px;font-weight:600;letter-spacing:0.42em;color:#0a0a0a">${esc(s.brandName)}</div>
</td></tr>
</table>

<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="container bg-card" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e8e6df">
<tr><td class="px py fg" style="padding:44px 48px">
<div style="font-size:10px;letter-spacing:0.28em;text-transform:uppercase;color:#8a8a8a;font-weight:500;margin-bottom:8px">${esc(title)}</div>
${audienceTag}
${inner}
</td></tr>

<tr><td class="px border-t" style="padding:28px 48px;border-top:1px solid #eeece5">
<div class="fg-mute" style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a;margin-bottom:6px">Need help?</div>
<div class="fg-mute" style="font-size:12px;color:#616161;line-height:1.7">
<a class="fg-link" href="mailto:${esc(s.supportEmail)}" style="color:#111;text-decoration:none">${esc(s.supportEmail)}</a>
&nbsp;·&nbsp;
<a class="fg-link" href="tel:${esc(s.supportPhone.replace(/\s/g, ""))}" style="color:#111;text-decoration:none">${esc(s.supportPhone)}</a>
<br><span class="fg-mute" style="color:#8a8a8a">${esc(s.hours)}</span>
</div>
</td></tr>
</table>

<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="container" style="max-width:600px;width:100%;margin-top:8px">
${socialRow}
<tr><td align="center" style="padding:16px 32px 6px;font-size:11px;color:#8a8a8a;line-height:1.7">
<div style="max-width:420px;margin:0 auto">${esc(s.aboutLine)}</div>
</td></tr>
<tr><td align="center" style="padding:8px 32px 4px;font-size:11px;color:#8a8a8a">${esc(s.address)} · <a href="${esc(s.siteUrl)}" style="color:#8a8a8a;text-decoration:underline">${esc(s.siteUrl.replace(/^https?:\/\//, ""))}</a></td></tr>
<tr><td align="center" style="padding:6px 32px 20px;font-size:10px;color:#a3a3a3;letter-spacing:0.06em">${esc(s.copyright)}${unsubBlock}</td></tr>
</table>

</td></tr></table>
</body></html>`;
}

// Bulletproof VML+HTML button (Outlook-safe).
function ctaButton(href: string, label: string): string {
  const h = esc(href);
  const l = esc(label);
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btn" style="margin:8px 0 4px"><tr><td align="center" bgcolor="#0a0a0a" style="border-radius:0">
<!--[if mso]>
<v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${h}" style="height:46px;v-text-anchor:middle;width:240px;" arcsize="0%" strokecolor="#0a0a0a" fillcolor="#0a0a0a">
<w:anchorlock/>
<center style="color:#ffffff;font-family:Helvetica,Arial,sans-serif;font-size:12px;font-weight:600;letter-spacing:0.22em;">${l}</center>
</v:roundrect>
<![endif]-->
<!--[if !mso]><!-- -->
<a href="${h}" style="background:#0a0a0a;color:#ffffff;display:inline-block;font-family:'Poppins',Helvetica,Arial,sans-serif;font-size:12px;font-weight:600;letter-spacing:0.22em;line-height:46px;min-width:220px;padding:0 28px;text-align:center;text-decoration:none;text-transform:uppercase;-webkit-text-size-adjust:none;mso-hide:all">${l}</a>
<!--<![endif]-->
</td></tr></table>`;
}

const fmt = (n: number) => `৳${Number(n || 0).toLocaleString("en-BD")}`;

import { sanitizeEmailHtml } from "./sanitize-html.server";

const RAW_HTML_TEMPLATE_VARS = new Set(["items_html", "body_html"]);

function esc(s: string) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

function substitute(tpl: string, vars: Record<string, string>, htmlEscape = true) {
  return tpl.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k) => {
    if (vars[k] == null) return "";
    const raw = String(vars[k]);
    if (!htmlEscape) return raw;
    if (RAW_HTML_TEMPLATE_VARS.has(k)) return sanitizeEmailHtml(raw);
    return esc(raw);
  });
}

async function loadOverride(
  key: TemplateKey,
  locale?: string | null,
): Promise<{ subject: string; body_md: string } | null> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("email_template_overrides")
      .select("subject, body_md, enabled")
      .eq("key", key)
      .maybeSingle();
    const base = data && data.enabled ? { subject: data.subject, body_md: data.body_md } : null;
    return base;
  } catch {
    return null;
  }
}

// ---------- Default template builders (produce subject + inner HTML) ----------

type OrderVars = {
  order_number: string;
  customer_name: string;
  track_url?: string;
};

type OrderConfirmationVars = OrderVars & {
  total_bdt: number;
  subtotal_bdt: number;
  delivery_fee_bdt: number;
  discount_bdt: number;
  payment_method: string;
  items: {
    name_snapshot: string;
    size_snapshot?: string | null;
    qty: number;
    price_snapshot: number;
  }[];
};

function itemsHtml(items: OrderConfirmationVars["items"]) {
  return items
    .map((it) => {
      const line = fmt(it.price_snapshot * it.qty);
      const size = it.size_snapshot
        ? `<span style="color:#8a8a8a"> · ${esc(it.size_snapshot)}</span>`
        : "";
      return `<tr>
<td style="padding:16px 0;border-bottom:1px solid #eeece5;font-size:14px;color:#111;line-height:1.5">
  <div style="font-weight:500">${esc(it.name_snapshot)}</div>
  <div style="font-size:12px;color:#8a8a8a;margin-top:2px">Qty ${it.qty}${size ? "" : ""}${size}</div>
</td>
<td align="right" valign="top" style="padding:16px 0;border-bottom:1px solid #eeece5;font-size:14px;color:#111;font-variant-numeric:tabular-nums;white-space:nowrap">${line}</td>
</tr>`;
    })
    .join("");
}

function summaryRow(
  label: string,
  value: string,
  opts: { strong?: boolean; muted?: boolean } = {},
) {
  const size = opts.strong ? "15px" : "13px";
  const color = opts.strong ? "#0a0a0a" : opts.muted ? "#8a8a8a" : "#616161";
  const weight = opts.strong ? "600" : "400";
  const pad = opts.strong ? "16px 0 0" : "6px 0 0";
  const border = opts.strong ? "border-top:1px solid #eeece5;padding-top:16px" : "";
  return `<tr>
<td style="padding:${pad};font-size:${size};color:${color};font-weight:${weight};${border}">${esc(label)}</td>
<td align="right" style="padding:${pad};font-size:${size};color:${color};font-weight:${weight};font-variant-numeric:tabular-nums;${border}">${esc(value)}</td>
</tr>`;
}

function defaultConfirmationInner(o: OrderConfirmationVars) {
  const rows = itemsHtml(o.items);
  const cta = o.track_url ? ctaButton(o.track_url, "Track your order") : "";
  const isCod = (o.payment_method || "").toLowerCase().includes("cod");
  const paymentLine = isCod
    ? "Cash on Delivery — pay when your parcel arrives at your door."
    : `Payment received via ${esc((o.payment_method || "").toUpperCase())}.`;
  return `
<h1 class="hero-h1 fg" style="margin:6px 0 12px;font-size:30px;font-weight:500;letter-spacing:-0.02em;line-height:1.15;color:#0a0a0a">Thank you, ${esc(o.customer_name)}.</h1>
<p class="fg-mute" style="margin:0 0 8px;font-size:15px;color:#424242;line-height:1.65">Your order has been received and is now with our fulfilment team. Every piece is inspected, hand-folded, and packed with care before it leaves us. We'll email you again the moment it's on the way.</p>
<div style="margin:24px 0 8px;padding:16px 18px;background:#faf9f5;border:1px solid #eeece5">
  <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a">Order number</div>
  <div style="font-size:15px;font-weight:600;color:#0a0a0a;font-variant-numeric:tabular-nums;margin-top:2px">${esc(o.order_number)}</div>
  <div style="font-size:12px;color:#616161;margin-top:8px;line-height:1.6">${paymentLine}</div>
</div>

<div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a;margin:28px 0 6px">Order summary</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #eeece5">${rows}</table>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px">
${summaryRow("Subtotal", fmt(o.subtotal_bdt))}
${o.discount_bdt ? summaryRow("Discount applied", `− ${fmt(o.discount_bdt)}`) : ""}
${summaryRow("Delivery", fmt(o.delivery_fee_bdt))}
${summaryRow(isCod ? "Amount due on delivery" : "Total paid", fmt(o.total_bdt), { strong: true })}
</table>

${cta ? `<div style="margin:28px 0 4px">${cta}</div>` : ""}
<p class="fg-mute" style="margin:22px 0 0;font-size:13px;color:#616161;line-height:1.7">Need to update your delivery address, size, or cancel this order? Reply to this email within the next few hours and a real person on our team will take care of it — we don't hide behind bots.</p>`;
}

function buildStatusMeta(policies: PoliciesSettings) {
  return {
    confirmed: {
      title: "Order confirmed",
      heading: "Your order is confirmed.",
      line: `Great news — your order has been reviewed and confirmed by our team. ${policies.delivery.processingText} You'll receive another update the moment it leaves our studio.`,
      cta: "View order details",
      footer:
        "Sit back — we'll take it from here. Feel free to reply if you need to make any last-minute changes.",
    },
    shipped: {
      title: "Order shipped",
      heading: "Your order is on its way.",
      line: "Your parcel has been handed to our delivery partner and is now heading to you. Please keep your phone nearby so the delivery agent can reach you when they arrive.",
      cta: "Track your parcel",
      footer: `Estimated delivery: ${policies.delivery.dhaka.etaText} inside Dhaka and ${policies.delivery.outside.etaText} outside Dhaka. If you're unavailable, the agent will call to reschedule.`,
    },
    delivered: {
      title: "Order delivered",
      heading: "Delivered. Thank you.",
      line: "Your order has been marked as delivered. We hope every detail lives up to what you expected — the fit, the fabric, the finish. Wear it well.",
      cta: "View order",
      footer: `A short review would mean the world to us and helps other customers shop with confidence. If anything isn't right, reply to this email within ${policies.returns.windowHours} hours and we'll make it right.`,
    },
    cancelled: {
      title: "Order cancelled",
      heading: "Your order has been cancelled.",
      line: "This order has been cancelled and removed from our fulfilment queue. If you'd already paid online, a refund is being processed back to your payment account.",
      cta: "Contact support",
      footer:
        "If this was unexpected — or if you'd like to place the order again — simply reply to this email and we'll help right away.",
    },
  } as const;
}

function defaultStatusInner(
  o: OrderVars & { status: "confirmed" | "shipped" | "delivered" | "cancelled" },
  metaMap: ReturnType<typeof buildStatusMeta>,
) {
  const m = metaMap[o.status];
  const cta = o.track_url ? ctaButton(o.track_url, m.cta) : "";
  return `
<h1 class="hero-h1 fg" style="margin:6px 0 12px;font-size:30px;font-weight:500;letter-spacing:-0.02em;line-height:1.15;color:#0a0a0a">${esc(m.heading)}</h1>
<p class="fg-mute" style="margin:0 0 16px;font-size:15px;color:#424242;line-height:1.65">Hi ${esc(o.customer_name)}, ${esc(m.line)}</p>
<div style="margin:20px 0 4px;padding:16px 18px;background:#faf9f5;border:1px solid #eeece5">
  <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a">Order number</div>
  <div style="font-size:15px;font-weight:600;color:#0a0a0a;font-variant-numeric:tabular-nums;margin-top:2px">${esc(o.order_number)}</div>
</div>
${cta ? `<div style="margin:24px 0 4px">${cta}</div>` : ""}
<p class="fg-mute" style="margin:20px 0 0;font-size:13px;color:#616161;line-height:1.7">${esc(m.footer)}</p>`;
}

const RETURN_META = {
  approved: {
    title: "Return approved",
    heading: "Your return request has been approved.",
    line: "Good news — after reviewing your request, we've approved your return. Our team will reach out within 1 business day to arrange pickup and confirm the next steps for your refund or exchange.",
    footer:
      "Please keep the item unworn, with its original packaging and tags intact, so pickup can go smoothly.",
  },
  rejected: {
    title: "Return update",
    heading: "An update on your return request.",
    line: "Thank you for reaching out. After carefully reviewing your request against our returns policy, we're unable to approve this particular return. We know this isn't the outcome you were hoping for, and we've included the specific reason below.",
    footer:
      "If you'd like to discuss this further, simply reply to this email — we're always happy to look again and find a fair resolution.",
  },
  completed: {
    title: "Return completed",
    heading: "Your return has been completed.",
    line: "Everything has been processed on our end. If a refund was due, it has been initiated to your original payment method or mobile wallet — timing depends on your bank or provider. Thank you for giving us the chance to make this right.",
    footer:
      "We'd love to see you back — and we've kept notes on what didn't work this time so your next order fits perfectly.",
  },
} as const;

function defaultReturnInner(
  o: OrderVars & { status: keyof typeof RETURN_META; admin_note?: string | null },
) {
  const m = RETURN_META[o.status];
  return `
<h1 class="hero-h1 fg" style="margin:6px 0 12px;font-size:28px;font-weight:500;letter-spacing:-0.02em;line-height:1.2;color:#0a0a0a">${esc(m.heading)}</h1>
<p class="fg-mute" style="margin:0 0 14px;font-size:15px;color:#424242;line-height:1.65">Hi ${esc(o.customer_name)}, ${esc(m.line)}</p>
${o.admin_note ? `<div style="margin:16px 0;padding:14px 18px;background:#faf9f5;border-left:3px solid #0a0a0a;font-size:13px;color:#424242;line-height:1.6"><div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a;margin-bottom:6px">A note from our team</div>${esc(o.admin_note)}</div>` : ""}
<div style="margin:20px 0 4px;padding:16px 18px;background:#faf9f5;border:1px solid #eeece5">
  <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a">Order number</div>
  <div style="font-size:15px;font-weight:600;color:#0a0a0a;font-variant-numeric:tabular-nums;margin-top:2px">${esc(o.order_number)}</div>
</div>
<p class="fg-mute" style="margin:20px 0 0;font-size:13px;color:#616161;line-height:1.7">${esc(m.footer)}</p>`;
}

// ---------- Public renderer: respects overrides, always wraps in chrome ----------

export async function renderTemplate(
  key: TemplateKey,
  input: any,
  opts?: {
    locale?: string | null;
    /**
     * Unsaved editor content. When provided it takes precedence over the
     * stored override so the admin preview reflects what is on screen rather
     * than what was last saved. Never used by real sends.
     */
    draftOverride?: { subject: string; body_md: string; enabled: boolean } | null;
  },
): Promise<{ subject: string; html: string }> {
  const draft = opts?.draftOverride;
  const override = draft
    ? draft.enabled
      ? { subject: draft.subject, body_md: draft.body_md }
      : null
    : await loadOverride(key, opts?.locale ?? null);

  const { policies, zoneRates } = await loadPoliciesAndZoneRates();
  const statusMetaMap = buildStatusMeta(policies);

  // Build the flat variable map + a default (subject, innerHtml) pair per key.
  let vars: Record<string, string> = {};
  let defaultSubject = "";
  let defaultInner = "";
  let defaultTitle = "";

  switch (key) {
    case "order_confirmation": {
      const o = input as OrderConfirmationVars;
      vars = {
        order_number: o.order_number,
        customer_name: o.customer_name,
        total: fmt(o.total_bdt),
        subtotal: fmt(o.subtotal_bdt),
        delivery_fee: fmt(o.delivery_fee_bdt),
        discount: fmt(o.discount_bdt),
        payment_method: (o.payment_method || "").toUpperCase(),
        items_html: itemsHtml(o.items),
        track_url: o.track_url ?? "",
      };
      defaultSubject = `Order confirmed — ${o.order_number} · Thank you`;
      defaultInner = defaultConfirmationInner(o);
      defaultTitle = "Order confirmed";
      break;
    }
    case "order_status_confirmed":
    case "order_status_shipped":
    case "order_status_delivered":
    case "order_status_cancelled": {
      const status = key.replace("order_status_", "") as keyof ReturnType<typeof buildStatusMeta>;
      const o = input as OrderVars;
      vars = {
        order_number: o.order_number,
        customer_name: o.customer_name,
        track_url: o.track_url ?? "",
      };
      const meta = statusMetaMap[status];
      defaultSubject = `${meta.title} — ${o.order_number}`;
      defaultInner = defaultStatusInner({ ...o, status }, statusMetaMap);
      defaultTitle = meta.title;
      break;
    }
    case "return_approved":
    case "return_rejected":
    case "return_completed": {
      const status = key.replace("return_", "") as keyof typeof RETURN_META;
      const o = input as OrderVars & { admin_note?: string | null };
      vars = {
        order_number: o.order_number,
        customer_name: o.customer_name,
        admin_note: o.admin_note ?? "",
      };
      const meta = RETURN_META[status];
      defaultSubject = `${meta.title} — ${o.order_number}`;
      defaultInner = defaultReturnInner({ ...o, status });
      defaultTitle = meta.title;
      break;
    }
    case "newsletter": {
      const o = input as { subject: string; body_html: string; unsubscribe_url: string };
      vars = {
        subject: o.subject,
        body_html: o.body_html,
        unsubscribe_url: o.unsubscribe_url,
      };
      defaultSubject = o.subject;
      defaultInner = `
<h1 class="hero-h1 fg" style="margin:6px 0 18px;font-size:28px;font-weight:500;letter-spacing:-0.02em;line-height:1.2;color:#0a0a0a">${esc(o.subject)}</h1>
<div class="fg" style="font-size:15px;color:#212121;line-height:1.65">${o.body_html}</div>`;
      defaultTitle = "Journal";
      break;
    }
    case "welcome": {
      const o = input as { customer_name: string; shop_url?: string };
      const shopUrl = o.shop_url || "https://www.elenormbd.shop/shop";
      const firstName = o.customer_name.split(" ")[0] || "friend";
      vars = { customer_name: o.customer_name, shop_url: shopUrl };
      defaultSubject = `Welcome to ELENORM, ${firstName} — your account is ready.`;
      defaultInner = `
<h1 class="hero-h1 fg" style="margin:6px 0 14px;font-size:30px;font-weight:500;letter-spacing:-0.02em;line-height:1.15;color:#0a0a0a">Welcome, ${esc(o.customer_name)}.</h1>
<p class="fg-mute" style="margin:0 0 16px;font-size:15px;color:#424242;line-height:1.7">Thank you for creating an account with ELENORM — a small studio in Bangladesh crafting minimalist essentials for the modern man. Clean cuts, considered fabric, and nothing loud.</p>
<p class="fg-mute" style="margin:0 0 20px;font-size:15px;color:#424242;line-height:1.7">Your account is ready. From here you can track every order, save delivery details for faster checkout, manage returns, and be first to know about new drops. Cash on Delivery is available anywhere in Bangladesh.</p>
<div style="margin:18px 0 22px;padding:16px 18px;background:#faf9f5;border:1px solid #eeece5">
  <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a;margin-bottom:8px">A few things worth knowing</div>
  <div style="font-size:13px;color:#424242;line-height:1.75">
    ${zoneRates.freeShippingCopy ? `• ${esc(zoneRates.freeShippingCopy)}<br>` : ""}
    • ${esc(formatPolicyReturnText(policies.returns.summaryShort, policies.returns.windowHours))}<br>
    • Real people on WhatsApp, Sat–Thu · 10am – 8pm
  </div>
</div>
<div style="margin:24px 0 6px">${ctaButton(shopUrl, "Explore the collection")}</div>
<p class="fg-mute" style="margin:22px 0 0;font-size:13px;color:#616161;line-height:1.7">Have a question about sizing, delivery, or a product? Simply reply to this email — a real person on our team will answer, never a bot.</p>`;
      defaultTitle = "Welcome";
      break;
    }
    case "newsletter_welcome": {
      const o = input as { shop_url?: string; unsubscribe_url?: string };
      const shopUrl = o.shop_url || "https://www.elenormbd.shop/shop";
      vars = { shop_url: shopUrl, unsubscribe_url: o.unsubscribe_url ?? "" };
      defaultSubject = "You're on the list — welcome to ELENORM.";
      defaultInner = `
<h1 class="hero-h1 fg" style="margin:6px 0 14px;font-size:28px;font-weight:500;letter-spacing:-0.02em;line-height:1.2;color:#0a0a0a">You're on the list.</h1>
<p class="fg-mute" style="margin:0 0 16px;font-size:15px;color:#424242;line-height:1.7">Thank you for subscribing to ELENORM. You'll be among the first to hear about new arrivals, restocks, and thoughtfully-priced offers — carefully curated, and only a few times a month. Never more.</p>
<p class="fg-mute" style="margin:0 0 22px;font-size:15px;color:#424242;line-height:1.7">No spam, no shared lists, no third parties. Your inbox stays quiet, and you stay in control — unsubscribe any time from the link at the bottom of every message.</p>
<div style="margin:22px 0 6px">${ctaButton(shopUrl, "Browse new arrivals")}</div>
<p class="fg-mute" style="margin:22px 0 0;font-size:13px;color:#616161;line-height:1.7">While you're here — follow us on Instagram for behind-the-scenes fabric sourcing and studio moments.</p>`;
      defaultTitle = "Subscribed";
      break;
    }
    case "review_thanks": {
      const o = input as {
        customer_name: string;
        product_name: string;
        product_url?: string;
        rating: number;
      };
      const productUrl = o.product_url || "https://www.elenormbd.shop";
      const rating = Math.max(1, Math.min(5, o.rating));
      const stars = "★".repeat(rating) + "☆".repeat(5 - rating);
      vars = {
        customer_name: o.customer_name,
        product_name: o.product_name,
        product_url: productUrl,
        rating: String(o.rating),
      };
      defaultSubject = `Your review is live — thank you, ${o.customer_name.split(" ")[0] || "friend"}.`;
      defaultInner = `
<h1 class="hero-h1 fg" style="margin:6px 0 14px;font-size:28px;font-weight:500;letter-spacing:-0.02em;line-height:1.2;color:#0a0a0a">Thank you, ${esc(o.customer_name)}.</h1>
<p class="fg-mute" style="margin:0 0 16px;font-size:15px;color:#424242;line-height:1.7">Your review of <strong style="color:#0a0a0a">${esc(o.product_name)}</strong> has been approved and is now live on the product page. Honest feedback from customers like you helps others shop with confidence — and it directly shapes what we make next.</p>
<div style="margin:18px 0;padding:16px 18px;background:#faf9f5;border:1px solid #eeece5">
  <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a">Your rating</div>
  <div style="font-size:22px;color:#0a0a0a;letter-spacing:0.12em;margin-top:4px">${stars}</div>
</div>
<div style="margin:22px 0 6px">${ctaButton(productUrl, "View your review")}</div>
<p class="fg-mute" style="margin:22px 0 0;font-size:13px;color:#616161;line-height:1.7">As a small thank-you — keep an eye on your inbox. Reviewers occasionally receive early access to new drops before they go public.</p>`;
      defaultTitle = "Review published";
      break;
    }
    case "review_request": {
      const o = input as { customer_name: string; order_number: string; review_url?: string };
      const reviewUrl = o.review_url || "https://www.elenormbd.shop/account";
      vars = {
        customer_name: o.customer_name,
        order_number: o.order_number,
        review_url: reviewUrl,
      };
      defaultSubject = `How is your ELENORM order fitting, ${o.customer_name.split(" ")[0] || "friend"}?`;
      defaultInner = `
<h1 class="hero-h1 fg" style="margin:6px 0 14px;font-size:28px;font-weight:500;letter-spacing:-0.02em;line-height:1.2;color:#0a0a0a">How is everything, ${esc(o.customer_name)}?</h1>
<p class="fg-mute" style="margin:0 0 16px;font-size:15px;color:#424242;line-height:1.7">Your order should have settled in by now — worn once or twice, washed perhaps. If it fits well and feels right, would you consider leaving a short review? Even a sentence or two on the fit, fabric, or finish makes a real difference to future customers, and to us.</p>
<div style="margin:16px 0;padding:16px 18px;background:#faf9f5;border:1px solid #eeece5">
  <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a">Order number</div>
  <div style="font-size:15px;font-weight:600;color:#0a0a0a;font-variant-numeric:tabular-nums;margin-top:2px">${esc(o.order_number)}</div>
</div>
<div style="margin:22px 0 6px">${ctaButton(reviewUrl, "Leave a short review")}</div>
<p class="fg-mute" style="margin:22px 0 0;font-size:13px;color:#616161;line-height:1.7">And if something wasn't quite right — please reply to this email instead of leaving a review. We'd much rather hear it from you first, and we're committed to making it right.</p>`;
      defaultTitle = "Your feedback";
      break;
    }
    case "contact_ack": {
      const o = input as {
        customer_name: string;
        topic: string;
        order_ref?: string | null;
        message_excerpt?: string;
      };
      const orderRef = (o.order_ref ?? "").trim() || "—";
      const excerpt = (o.message_excerpt ?? "").trim();
      vars = {
        customer_name: o.customer_name,
        topic: o.topic,
        order_ref: orderRef,
        message_excerpt: excerpt,
      };
      defaultSubject = `We received your message — ${o.topic} | ELENORM`;
      defaultInner = `
<h1 class="hero-h1 fg" style="margin:6px 0 14px;font-size:28px;font-weight:500;letter-spacing:-0.02em;line-height:1.2;color:#0a0a0a">Thank you, ${esc(o.customer_name)}.</h1>
<p class="fg-mute" style="margin:0 0 16px;font-size:15px;color:#424242;line-height:1.7">We have received your enquiry and a member of our customer care team will reply — typically within one business day (Sat–Thu, 10:00–20:00 BST).</p>
<div style="margin:18px 0;padding:16px 18px;background:#faf9f5;border:1px solid #eeece5">
  <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a">Topic</div>
  <div style="font-size:14px;font-weight:600;color:#0a0a0a;margin-top:2px">${esc(o.topic)}${orderRef !== "—" ? ` · Order ${esc(orderRef)}` : ""}</div>
  ${excerpt ? `<div style="margin-top:10px;font-size:13px;color:#525252;line-height:1.6">${esc(excerpt)}</div>` : ""}
</div>
<p class="fg-mute" style="margin:16px 0 0;font-size:13px;color:#616161;line-height:1.7">Need an urgent update? Reply directly to this email or reach us via WhatsApp during store hours.</p>`;
      defaultTitle = "Message received";
      break;
    }
    case "contact_admin_alert": {
      const o = input as {
        customer_name: string;
        customer_email: string;
        customer_phone?: string | null;
        topic: string;
        order_ref?: string | null;
        message_text: string;
        admin_messages_url?: string;
      };
      const phone = (o.customer_phone ?? "").trim() || "—";
      const orderRef = (o.order_ref ?? "").trim() || "—";
      const inboxUrl = o.admin_messages_url || "https://admin.elenormbd.shop/admin/messages";
      vars = {
        customer_name: o.customer_name,
        customer_email: o.customer_email,
        customer_phone: phone,
        topic: o.topic,
        order_ref: orderRef,
        message_text: o.message_text,
        admin_messages_url: inboxUrl,
      };
      defaultSubject = `[ELENORM Contact] ${o.topic} — ${o.customer_name}`;
      defaultInner = `
<h1 class="hero-h1 fg" style="margin:6px 0 14px;font-size:24px;font-weight:500;letter-spacing:-0.02em;line-height:1.25;color:#0a0a0a">New storefront enquiry</h1>
<div style="margin:16px 0;padding:16px 18px;background:#faf9f5;border:1px solid #eeece5;font-size:14px;color:#0a0a0a;line-height:1.6">
  <div><strong>From:</strong> ${esc(o.customer_name)} &lt;${esc(o.customer_email)}&gt;</div>
  <div><strong>Phone:</strong> ${esc(phone)}</div>
  <div><strong>Topic:</strong> ${esc(o.topic)}</div>
  <div><strong>Order Ref:</strong> ${esc(orderRef)}</div>
</div>
<div style="margin:16px 0;padding:16px 18px;border:1px solid #e5e5e5;font-size:14px;color:#262626;line-height:1.7;white-space:pre-wrap">${esc(o.message_text)}</div>
<div style="margin:22px 0 6px">${ctaButton(inboxUrl, "Open Admin Messages")}</div>`;
      defaultTitle = "New contact message";
      break;
    }
  }

  const showUnsub = key === "newsletter" || key === "newsletter_welcome";
  const unsubscribeUrl = showUnsub ? (input?.unsubscribe_url as string | undefined) : undefined;
  const preheader = key === "newsletter" ? String(input?.subject ?? "") : defaultTitle;

  if (override) {
    const subject = substitute(override.subject, vars, false);
    const rawInner = substitute(override.body_md, vars, true);
    if (/^\s*<mjml[\s>]/i.test(rawInner)) {
      const { renderMjmlEmail } = await import("./rust/engine");
      const mjmlRes = await renderMjmlEmail(rawInner);
      if (mjmlRes.ok && mjmlRes.html) {
        return { subject, html: sanitizeEmailHtml(mjmlRes.html) };
      }
    }
    const html = await wrap(defaultTitle, sanitizeEmailHtml(rawInner), {
      preheader,
      showUnsubscribe: showUnsub,
      unsubscribeUrl,
    });
    return { subject, html };
  }
  const html = await wrap(defaultTitle, defaultInner, {
    preheader,
    showUnsubscribe: showUnsub,
    unsubscribeUrl,
  });
  return { subject: defaultSubject, html };
}

// ---------- Back-compat wrappers (now async, respect overrides) ----------

export async function tplOrderConfirmation(
  o: Omit<OrderConfirmationVars, "track_url"> & { track_url?: string },
) {
  return renderTemplate("order_confirmation", o);
}
export async function tplOrderStatus(
  o: OrderVars & { status: "confirmed" | "shipped" | "delivered" | "cancelled" },
) {
  return renderTemplate(`order_status_${o.status}` as TemplateKey, o);
}
export async function tplReturnStatus(
  o: OrderVars & { status: keyof typeof RETURN_META; admin_note?: string | null },
) {
  return renderTemplate(`return_${o.status}` as TemplateKey, o);
}

export function eventToStatus(
  event: EmailEventKey,
): "confirmed" | "shipped" | "delivered" | "cancelled" | null {
  switch (event) {
    case "order_confirmed":
      return "confirmed";
    case "order_shipped":
      return "shipped";
    case "order_delivered":
      return "delivered";
    case "order_cancelled":
      return "cancelled";
    default:
      return null;
  }
}

export function statusToEvent(status: string): EmailEventKey | null {
  switch (status) {
    case "confirmed":
      return "order_confirmed";
    case "shipped":
      return "order_shipped";
    case "delivered":
      return "order_delivered";
    case "cancelled":
      return "order_cancelled";
    default:
      return null;
  }
}

// ---------- Resend domain listing ----------

export async function listResendDomains(): Promise<
  Array<{ id: string; name: string; status: string; region?: string; created_at?: string }>
> {
  const resendKey = await getApiKey("RESEND_API_KEY");
  if (!resendKey) return [];
  try {
    const r = await fetch(`${RESEND_API_URL}/domains`, {
      headers: {
        Authorization: `Bearer ${resendKey}`,
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      console.warn("[resend] list domains failed", r.status);
      return [];
    }
    const body = await r.json().catch(() => ({}));
    const list = (body as any)?.data ?? [];
    return list.map((d: any) => ({
      id: d.id,
      name: d.name,
      status: d.status,
      region: d.region,
      created_at: d.created_at,
    }));
  } catch (e) {
    console.warn("[resend] list domains threw", (e as Error).message);
    return [];
  }
}

// ---------- Brevo sender listing (read-only, for admin UI) ----------

export async function listBrevoSenders(): Promise<
  Array<{ id: string; name: string; email: string; active: boolean; domain: string }>
> {
  const key = await getApiKey("BREVO_API_KEY");
  if (!key) return [];
  try {
    const r = await fetch("https://api.brevo.com/v3/senders", {
      headers: { "api-key": key, accept: "application/json" },
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      const body = (await r.json().catch(() => ({}))) as any;
      console.warn("[brevo] list senders failed", r.status, body?.message || "");
      return [];
    }
    const body = (await r.json().catch(() => ({}))) as any;
    const list = body?.senders ?? [];
    return list.map((s: any) => ({
      id: String(s.id ?? s.email),
      name: String(s.name ?? ""),
      email: String(s.email ?? ""),
      active: !!s.active,
      domain: String(s.email ?? "").split("@")[1] ?? "",
    }));
  } catch (e) {
    console.warn("[brevo] list senders threw", (e as Error).message);
    return [];
  }
}

// ---------- Newsletter unsubscribe token (HMAC) ----------

async function hmacKey(): Promise<CryptoKey> {
  // Dedicated secret first, then service role key. NO hardcoded fallback —
  // a well-known constant would let anyone forge unsubscribe tokens for any email.
  const secret =
    (await getApiKey("UNSUBSCRIBE_HMAC_SECRET")) ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) {
    throw new Error(
      "Unsubscribe HMAC secret missing: set UNSUBSCRIBE_HMAC_SECRET (or SUPABASE_SERVICE_ROLE_KEY).",
    );
  }
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function b64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function makeUnsubscribeToken(email: string): Promise<string> {
  const key = await hmacKey();
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(email.toLowerCase()));
  return `${b64url(new TextEncoder().encode(email.toLowerCase()).buffer)}.${b64url(sig)}`;
}

export async function verifyUnsubscribeToken(token: string): Promise<string | null> {
  try {
    const [emailB64, sigB64] = token.split(".");
    if (!emailB64 || !sigB64) return null;
    const email = new TextDecoder().decode(
      Uint8Array.from(atob(emailB64.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
    );
    const sig = Uint8Array.from(atob(sigB64.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
      c.charCodeAt(0),
    );
    const key = await hmacKey();
    const ok = await crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(email));
    return ok ? email : null;
  } catch {
    return null;
  }
}

// =====================================================================
// Admin notifications (Phase 1)
// =====================================================================
// Internal-only emails to store operators. NOT customer-facing, so no
// template_override machinery — just a simple, distinct enterprise layout
// that reuses the shared brand chrome via wrap(..., { isAdmin: true }).
// Recipients: `emails.admin_notify_addresses` (comma-separated) →
// falls back to `contact.email` → falls back to hard-coded support email.

export async function loadAdminRecipients(): Promise<string[]> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("site_settings")
      .select("key,value")
      .in("key", ["emails", "contact"]);
    const map = Object.fromEntries((data ?? []).map((r: any) => [r.key, r.value ?? {}]));
    const explicit = String((map.emails as any)?.admin_notify_addresses ?? "").trim();
    if (explicit) {
      return explicit
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
    }
    const contactEmail = String((map.contact as any)?.email ?? "").trim();
    if (contactEmail) return [contactEmail];
  } catch (e) {
    console.warn("[email] loadAdminRecipients failed", (e as Error).message);
  }
  return ["elenormbd@gmail.com"];
}

type AdminOrderVars = {
  order_number: string;
  order_id: string;
  customer_name: string;
  email: string | null;
  phone: string | null;
  address: string;
  district: string | null;
  area: string;
  payment_method: string;
  payment_status: string | null;
  transaction_number: string | null;
  subtotal_bdt: number;
  discount_bdt: number;
  delivery_fee_bdt: number;
  total_bdt: number;
  customer_notes: string | null;
  items: {
    name_snapshot: string;
    size_snapshot?: string | null;
    qty: number;
    price_snapshot: number;
  }[];
  admin_url: string;
};

function adminOrderInner(o: AdminOrderVars): string {
  const rows = itemsHtml(o.items);
  const cta = ctaButton(o.admin_url, "Open in admin");
  const contactBits = [
    o.email ? `<a href="mailto:${esc(o.email)}" style="color:#111">${esc(o.email)}</a>` : "",
    o.phone
      ? `<a href="tel:${esc(o.phone.replace(/\s/g, ""))}" style="color:#111">${esc(o.phone)}</a>`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return `
<h1 class="hero-h1 fg" style="margin:0 0 8px;font-size:24px;font-weight:600;letter-spacing:-0.01em;color:#0a0a0a">New order · ${esc(o.order_number)}</h1>
<p class="fg-mute" style="margin:0 0 14px;font-size:14px;color:#424242">From ${esc(o.customer_name)}${contactBits ? ` · ${contactBits}` : ""}</p>

<div style="margin:16px 0;padding:14px 18px;background:#faf9f5;border:1px solid #eeece5">
  <div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a">Delivery</div>
  <div style="font-size:13px;color:#0a0a0a;margin-top:4px;line-height:1.6;white-space:pre-line">${esc(o.address)}</div>
  <div style="font-size:12px;color:#616161;margin-top:4px">${esc(o.area === "dhaka" ? "Inside Dhaka" : "Outside Dhaka")}${o.district ? ` · ${esc(o.district)}` : ""}</div>
</div>

<div style="font-size:10px;letter-spacing:0.22em;text-transform:uppercase;color:#8a8a8a;margin:22px 0 6px">Items</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid #eeece5">${rows}</table>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:16px">
${summaryRow("Subtotal", fmt(o.subtotal_bdt))}
${o.discount_bdt ? summaryRow("Discount", `− ${fmt(o.discount_bdt)}`) : ""}
${summaryRow("Delivery", fmt(o.delivery_fee_bdt))}
${summaryRow("Total", fmt(o.total_bdt), { strong: true })}
</table>

<div style="margin:20px 0 4px;padding:12px 16px;background:#ffffff;border:1px solid #eeece5">
  <div style="font-size:11px;color:#616161">Payment · <strong style="color:#0a0a0a">${esc((o.payment_method || "cod").toUpperCase())}</strong>
  ${o.payment_status ? ` · ${esc(o.payment_status)}` : ""}
  ${o.transaction_number ? `<br>Txn: <span style="font-variant-numeric:tabular-nums">${esc(o.transaction_number)}</span>` : ""}
  </div>
</div>

${o.customer_notes ? `<div style="margin:16px 0;padding:12px 16px;background:#fffcf3;border-left:3px solid #d9a441;font-size:13px;color:#424242;line-height:1.6"><strong style="text-transform:uppercase;font-size:10px;letter-spacing:0.2em;color:#8a8a8a">Customer note</strong><br>${esc(o.customer_notes)}</div>` : ""}

<div style="margin:26px 0 4px">${cta}</div>`;
}

type AdminReviewVars = {
  review_id: string;
  product_name: string;
  product_slug: string | null;
  customer_name: string;
  rating: number;
  body: string;
  images: string[];
  source: string | null;
  order_number: string | null;
  admin_url: string;
};

function adminReviewInner(o: AdminReviewVars): string {
  const stars =
    "★".repeat(Math.max(1, Math.min(5, o.rating))) +
    "☆".repeat(5 - Math.max(1, Math.min(5, o.rating)));
  const imgRow = o.images.length
    ? `<div style="margin:12px 0">${o.images
        .slice(0, 4)
        .map(
          (u) =>
            `<img src="${esc(u)}" alt="" width="86" height="86" style="width:86px;height:86px;object-fit:cover;border:1px solid #eeece5;margin:0 6px 6px 0;display:inline-block">`,
        )
        .join("")}</div>`
    : "";
  const src = o.source && o.source !== "site" ? ` · via ${esc(o.source)}` : "";
  const orderLine = o.order_number
    ? `Order ${esc(o.order_number)}`
    : "Social-media review (no order)";
  return `
<h1 class="hero-h1 fg" style="margin:0 0 8px;font-size:22px;font-weight:600;color:#0a0a0a">New review · ${esc(o.product_name)}</h1>
<p class="fg-mute" style="margin:0 0 12px;font-size:14px;color:#424242">${esc(o.customer_name)}${src} · ${orderLine}</p>
<div style="margin:6px 0 12px;font-size:20px;color:#0a0a0a;letter-spacing:0.14em">${stars}</div>
<div style="padding:14px 18px;background:#faf9f5;border:1px solid #eeece5;font-size:14px;line-height:1.7;color:#212121;white-space:pre-line">${esc(o.body)}</div>
${imgRow}
<div style="margin:22px 0 4px">${ctaButton(o.admin_url, "Review moderation queue")}</div>`;
}

const SITE_URL = "https://www.elenormbd.shop";

export async function notifyAdminsOrderPlaced(input: AdminOrderVars): Promise<void> {
  try {
    const settings = await loadEmailSettings();
    const events = settings?.events ?? {};
    if (events.admin_new_order === false) return;
    const recipients = await loadAdminRecipients();
    if (recipients.length === 0) return;
    const inner = adminOrderInner(input);
    const html = await wrap(`New order · ${input.order_number}`, inner, {
      preheader: `${input.customer_name} · ${fmt(input.total_bdt)}`,
      isAdmin: true,
    });
    const subject = `[Order] ${input.order_number} · ${input.customer_name} · ${fmt(input.total_bdt)}`;
    for (const to of recipients) {
      await sendEmail({
        to,
        subject,
        html,
        event: "admin_new_order",
        order_id: input.order_id,
        triggered_by: "checkout",
        bypassToggle: true, // gate is checked above via events.admin_new_order
      });
    }
  } catch (e) {
    console.warn("[email] admin order notify skipped:", (e as Error).message);
  }
}

export async function notifyAdminsReviewSubmitted(input: {
  review_id: string;
  product_name: string;
  product_slug: string | null;
  customer_name: string;
  rating: number;
  body: string;
  images: string[];
  source: string | null;
  order_number: string | null;
}): Promise<void> {
  try {
    const settings = await loadEmailSettings();
    const events = settings?.events ?? {};
    if (events.admin_new_review === false) return;
    const recipients = await loadAdminRecipients();
    if (recipients.length === 0) return;
    const admin_url = `${SITE_URL}/admin/reviews`;
    const inner = adminReviewInner({ ...input, admin_url });
    const html = await wrap(`New review · ${input.product_name}`, inner, {
      preheader: `${input.rating}★ from ${input.customer_name}`,
      isAdmin: true,
    });
    const subject = `[Review] ${input.rating}★ ${input.product_name} · ${input.customer_name}`;
    for (const to of recipients) {
      await sendEmail({
        to,
        subject,
        html,
        event: "admin_new_review",
        triggered_by: "review_submit",
        bypassToggle: true,
      });
    }
  } catch (e) {
    console.warn("[email] admin review notify skipped:", (e as Error).message);
  }
}

export async function notifyAdminsOperationalAlert(input: {
  severity: "info" | "warning" | "critical";
  category: string;
  title: string;
  cause?: string | null;
  suggested_fix?: string | null;
  affected_routes?: string[] | null;
}): Promise<{ sent: number; error?: string }> {
  try {
    const recipients = await loadAdminRecipients();
    if (recipients.length === 0) return { sent: 0, error: "no admin recipients" };
    const routes = (input.affected_routes ?? []).filter(Boolean);
    const inner = `
<h1 class="hero-h1 fg" style="margin:0 0 8px;font-size:20px;font-weight:600;color:#0a0a0a">[${esc(input.severity.toUpperCase())}] ${esc(input.title)}</h1>
<p class="fg-mute" style="margin:0 0 14px;font-size:13px;color:#424242">Category: <strong>${esc(input.category)}</strong></p>
${input.cause ? `<div style="padding:12px 16px;background:#faf9f5;border:1px solid #eeece5;font-size:13px;line-height:1.6;color:#212121;margin-bottom:12px"><strong>Cause:</strong><br/>${esc(input.cause)}</div>` : ""}
${input.suggested_fix ? `<div style="padding:12px 16px;background:#ffffff;border:1px solid #eeece5;font-size:13px;line-height:1.6;color:#212121;margin-bottom:12px"><strong>Suggested fix:</strong><br/>${esc(input.suggested_fix)}</div>` : ""}
${routes.length ? `<p style="font-size:12px;color:#525252">Affected routes: ${esc(routes.join(", "))}</p>` : ""}
<div style="margin:20px 0 4px">${ctaButton(`${SITE_URL}/admin/platform`, "Open Platform Health")}</div>`;
    const html = await wrap(`Ops Alert · ${input.title}`, inner, {
      preheader: `${input.severity.toUpperCase()}: ${input.title}`,
      isAdmin: true,
    });
    const subject = `[ELENORM ${input.severity.toUpperCase()}] ${input.title}`;
    let sent = 0;
    for (const to of recipients) {
      const res = await sendEmail({
        to,
        subject,
        html,
        event: "admin_new_order",
        triggered_by: "ops_alerting",
        bypassToggle: true,
      });
      if (res.status === "sent") sent++;
    }
    return { sent };
  } catch (e) {
    return { sent: 0, error: (e as Error).message };
  }
}
