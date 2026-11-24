/**
 * Live provider connectivity + account introspection.
 *
 * Everything here talks to the real provider APIs — no hardcoded assumptions:
 *  - Brevo   : GET /account (plan + remaining credits), GET /senders
 *              (verified senders/domains), GET /smtp/statistics/aggregatedReport
 *              (delivered / bounces / spam reports for the last 30 days)
 *  - Resend  : GET /domains (verified sending domains + region)
 *
 * The results power three things:
 *  1. Admin → Emails → Providers "Connectivity" diagnostics
 *  2. Real plan limits for the quota governor (instead of free-plan defaults)
 *  3. Sender-identity validation (is the configured From address actually
 *     allowed to send?)
 *
 * Server-only.
 */

import { getApiKey } from "../api-keys.server";
import type { ProviderId } from "./providers.server";
import { stateOf, type BreakerState } from "./breaker.server";

const BREVO_URL = "https://api.brevo.com/v3";
const RESEND_URL = "https://api.resend.com";

async function req(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 8000,
): Promise<{ ok: boolean; status: number; json: any; error?: string }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers, signal: ctl.signal });
    const json = await r.json().catch(() => null);
    return { ok: r.ok, status: r.status, json };
  } catch (e) {
    return { ok: false, status: 0, json: null, error: (e as Error).message };
  } finally {
    clearTimeout(t);
  }
}

export type ProviderProbe = {
  provider: ProviderId;
  configured: boolean;
  reachable: boolean;
  latency_ms: number | null;
  error: string | null;
  /** Account identity as the provider reports it. */
  account: { label: string; email?: string } | null;
  /** Plan name / credit info when the provider exposes it. */
  plan: string | null;
  /** Remaining sending credits reported by the provider (null = unknown). */
  credits: number | null;
  /** Domains/addresses this provider will accept as a sender. */
  senders: Array<{ value: string; kind: "domain" | "address"; verified: boolean }>;
  /** 30-day delivery stats when the provider exposes them. */
  stats: {
    requests?: number;
    delivered?: number;
    hard_bounces?: number;
    soft_bounces?: number;
    spam_reports?: number;
    opens?: number;
    clicks?: number;
  } | null;
  breaker: BreakerState;
};

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

async function probeBrevo(): Promise<ProviderProbe> {
  const breaker = stateOf("brevo");
  const key = await getApiKey("BREVO_API_KEY");
  const base: ProviderProbe = {
    provider: "brevo",
    configured: !!key,
    reachable: false,
    latency_ms: null,
    error: key ? null : "BREVO_API_KEY not set",
    account: null,
    plan: null,
    credits: null,
    senders: [],
    stats: null,
    breaker,
  };
  if (!key) return base;

  const headers = { "api-key": key, accept: "application/json" };
  const started = Date.now();
  const acc = await req(`${BREVO_URL}/account`, headers);
  base.latency_ms = Date.now() - started;
  if (!acc.ok) {
    base.error = acc.error ?? `HTTP ${acc.status}`;
    return base;
  }
  base.reachable = true;
  base.account = {
    label: acc.json?.companyName || acc.json?.email || "Brevo account",
    email: acc.json?.email,
  };

  const plans: any[] = Array.isArray(acc.json?.plan) ? acc.json.plan : [];
  const emailPlan =
    plans.find((p) => p?.creditsType === "sendLimit" || p?.type === "free") ?? plans[0] ?? null;
  if (emailPlan) {
    base.plan = String(emailPlan.type ?? "unknown");
    const credits = Number(emailPlan.credits);
    base.credits = Number.isFinite(credits) ? credits : null;
  }

  // Verified senders (Brevo requires either a verified sender address or a
  // verified/authenticated domain).
  const [senders, domains] = await Promise.all([
    req(`${BREVO_URL}/senders`, headers),
    req(`${BREVO_URL}/senders/domains`, headers),
  ]);
  if (senders.ok && Array.isArray(senders.json?.senders)) {
    for (const s of senders.json.senders) {
      if (!s?.email) continue;
      base.senders.push({ value: String(s.email), kind: "address", verified: s.active !== false });
    }
  }
  if (domains.ok && Array.isArray(domains.json?.domains)) {
    for (const d of domains.json.domains) {
      if (!d?.domain_name && !d?.domain) continue;
      base.senders.push({
        value: String(d.domain_name ?? d.domain),
        kind: "domain",
        verified: d.authenticated === true || d.verified === true,
      });
    }
  }

  // 30-day aggregated delivery health.
  const to = new Date();
  const from = new Date(to.getTime() - 29 * 86_400_000);
  const st = await req(
    `${BREVO_URL}/smtp/statistics/aggregatedReport?startDate=${fmtDate(from)}&endDate=${fmtDate(to)}`,
    headers,
  );
  if (st.ok && st.json) {
    base.stats = {
      requests: st.json.requests,
      delivered: st.json.delivered,
      hard_bounces: st.json.hardBounces,
      soft_bounces: st.json.softBounces,
      spam_reports: st.json.spamReports,
      opens: st.json.opens,
      clicks: st.json.clicks,
    };
  }

  return base;
}

async function probeResend(): Promise<ProviderProbe> {
  const breaker = stateOf("resend");
  const key = await getApiKey("RESEND_API_KEY");
  const base: ProviderProbe = {
    provider: "resend",
    configured: !!key,
    reachable: false,
    latency_ms: null,
    error: key ? null : "RESEND_API_KEY not set",
    account: null,
    plan: null,
    credits: null,
    senders: [],
    stats: null,
    breaker,
  };
  if (!key) return base;

  const headers = { Authorization: `Bearer ${key}`, accept: "application/json" };
  const started = Date.now();
  const dom = await req(`${RESEND_URL}/domains`, headers);
  base.latency_ms = Date.now() - started;
  if (!dom.ok) {
    base.error = dom.error ?? `HTTP ${dom.status}`;
    return base;
  }
  base.reachable = true;
  base.account = { label: "Resend API key (valid)" };

  const list: any[] = Array.isArray(dom.json?.data) ? dom.json.data : (dom.json?.data ?? []);
  for (const d of list) {
    if (!d?.name) continue;
    base.senders.push({
      value: String(d.name),
      kind: "domain",
      verified: d.status === "verified",
    });
  }
  // Resend's sandbox sender always works but only to the account owner.
  base.senders.push({ value: "resend.dev", kind: "domain", verified: true });
  return base;
}

const PROBES: Record<ProviderId, () => Promise<ProviderProbe>> = {
  brevo: probeBrevo,
  resend: probeResend,
};

let _cache: { at: number; data: ProviderProbe[] } | null = null;
const CACHE_TTL_MS = 60_000;

export async function probeProviders(force = false): Promise<ProviderProbe[]> {
  if (!force && _cache && Date.now() - _cache.at < CACHE_TTL_MS) return _cache.data;
  const ids = Object.keys(PROBES) as ProviderId[];
  const data = await Promise.all(
    ids.map((id) =>
      PROBES[id]().catch((e): ProviderProbe => ({
        provider: id,
        configured: false,
        reachable: false,
        latency_ms: null,
        error: (e as Error).message,
        account: null,
        plan: null,
        credits: null,
        senders: [],
        stats: null,
        breaker: stateOf(id),
      })),
    ),
  );
  _cache = { at: Date.now(), data };
  return data;
}

/** Can `address` be used as the From address on this provider? */
export function senderAllowed(probe: ProviderProbe, address: string): boolean {
  const email = address.trim().toLowerCase();
  if (!email) return false;
  const domain = email.split("@")[1] ?? "";
  return probe.senders.some((s) => {
    if (!s.verified) return false;
    return s.kind === "address"
      ? s.value.toLowerCase() === email
      : s.value.toLowerCase() === domain;
  });
}

export type SenderCheck = {
  address: string;
  ok: boolean;
  /** Providers that would accept this sender. */
  allowed_by: ProviderId[];
  /** Providers that are live but would reject it. */
  rejected_by: ProviderId[];
  detail: string;
};

export async function checkSender(address: string, force = false): Promise<SenderCheck> {
  const probes = await probeProviders(force);
  const allowed: ProviderId[] = [];
  const rejected: ProviderId[] = [];
  for (const p of probes) {
    if (!p.reachable) continue;
    (senderAllowed(p, address) ? allowed : rejected).push(p.provider);
  }
  const ok = allowed.length > 0;
  return {
    address,
    ok,
    allowed_by: allowed,
    rejected_by: rejected,
    detail: !address.trim()
      ? "No sender address configured — sends fall back to the provider sandbox."
      : ok
        ? `Accepted by ${allowed.join(", ")}.`
        : rejected.length
          ? `No live provider has a verified sender for ${address}. Verify the domain in ${rejected.join(" or ")}.`
          : "No provider is reachable, so the sender could not be validated.",
  };
}

/**
 * Real plan limits derived from provider APIs, used to override the
 * free-plan defaults in the quota governor when the provider tells us more.
 * Brevo reports remaining credits, which is a truer ceiling than a static
 * "300/day" assumption once the store buys credits.
 */
export async function liveProviderCeilings(
  force = false,
): Promise<Partial<Record<ProviderId, { credits: number | null; plan: string | null }>>> {
  const probes = await probeProviders(force);
  const out: Partial<Record<ProviderId, { credits: number | null; plan: string | null }>> = {};
  for (const p of probes) out[p.provider] = { credits: p.credits, plan: p.plan };
  return out;
}

export type Diagnostics = {
  checked_at: string;
  providers: ProviderProbe[];
  sender: SenderCheck;
  reply_to: string | null;
  issues: Array<{ level: "error" | "warn" | "info"; message: string }>;
};

/** One-shot end-to-end readiness report for the admin panel. */
export async function runDiagnostics(force = false): Promise<Diagnostics> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("site_settings")
    .select("value")
    .eq("key", "emails")
    .maybeSingle();
  const s = (data?.value as any) ?? {};
  const fromAddress = String(s.from_address ?? "").trim();
  const replyTo = String(s.reply_to ?? "").trim() || null;

  const [providers, sender] = await Promise.all([
    probeProviders(force),
    checkSender(fromAddress, force),
  ]);

  const issues: Diagnostics["issues"] = [];
  const configured = providers.filter((p) => p.configured);
  const live = providers.filter((p) => p.reachable);

  if (configured.length === 0) {
    issues.push({ level: "error", message: "No email provider API key is configured." });
  } else if (live.length === 0) {
    issues.push({
      level: "error",
      message: `No provider is reachable: ${configured
        .map((p) => `${p.provider} (${p.error ?? "unknown error"})`)
        .join(", ")}.`,
    });
  } else if (live.length < configured.length) {
    for (const p of configured.filter((x) => !x.reachable)) {
      issues.push({
        level: "warn",
        message: `${p.provider} is configured but not reachable: ${p.error ?? "unknown error"}.`,
      });
    }
  }

  for (const p of providers) {
    if (p.breaker.status !== "closed") {
      issues.push({
        level: "warn",
        message: `${p.provider} circuit is ${p.breaker.status} after ${p.breaker.failures} failures — last error: ${p.breaker.last_error ?? "n/a"}.`,
      });
    }
    if (p.credits !== null && p.credits <= 50) {
      issues.push({
        level: p.credits === 0 ? "error" : "warn",
        message: `${p.provider} has only ${p.credits} sending credits left.`,
      });
    }
    const bounces = p.stats?.hard_bounces ?? 0;
    const delivered = p.stats?.delivered ?? 0;
    if (delivered > 50 && bounces / Math.max(1, delivered + bounces) > 0.05) {
      issues.push({
        level: "warn",
        message: `${p.provider} hard-bounce rate is above 5% over the last 30 days — clean your recipient list to protect deliverability.`,
      });
    }
  }

  if (!sender.ok) {
    issues.push({
      level: fromAddress ? "error" : "warn",
      message: sender.detail,
    });
  }
  if (!replyTo) {
    issues.push({
      level: "info",
      message: "No reply-to address set — customer replies go to the From address.",
    });
  }

  return {
    checked_at: new Date().toISOString(),
    providers,
    sender,
    reply_to: replyTo,
    issues,
  };
}
