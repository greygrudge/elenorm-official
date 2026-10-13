/**
 * Email provider quota governor.
 *
 * Brevo and Resend free plans have hard sending caps. If low-value mail
 * (abandoned-cart reminders, newsletters, review nudges) burns through the
 * daily allowance, business-critical mail (order confirmations, shipping
 * updates, password/account mail, admin alerts) silently fails. This module
 * makes that impossible:
 *
 *  - knows the free-plan limits of every provider (overridable per provider
 *    from Admin → Emails → Quota when the store upgrades its plan)
 *  - counts real usage per provider from `email_send_log` (day + month)
 *  - reserves a slice of the daily allowance exclusively for critical mail
 *  - lets the dispatcher re-route or hold back non-critical mail
 *
 * Server-only. Never import from the browser.
 */

import type { DispatchPolicy, ProviderId } from "./providers.server";

// ---------------------------------------------------------------------------
// Free-plan limits (documented provider values, 2026)
// ---------------------------------------------------------------------------

export type ProviderLimits = {
  /** Emails per calendar day (UTC). `null` = no daily cap. */
  daily: number | null;
  /** Emails per calendar month (UTC). `null` = no monthly cap. */
  monthly: number | null;
};

/** Brevo free: 300 emails/day, unlimited contacts, no monthly cap. */
/** Resend free: 100 emails/day and 3,000 emails/month. */
export const FREE_PLAN_LIMITS: Record<ProviderId, ProviderLimits> = {
  brevo: { daily: 300, monthly: null },
  resend: { daily: 100, monthly: 3000 },
};

export type QuotaConfig = {
  enabled: boolean;
  /** Share of each provider's daily allowance held back for critical mail. */
  reserve_pct: number;
  /** Per-provider overrides (when the store is on a paid plan). */
  limits: Partial<Record<ProviderId, Partial<ProviderLimits>>>;
};

export const DEFAULT_QUOTA_CONFIG: QuotaConfig = {
  enabled: true,
  reserve_pct: 25,
  limits: {},
};

// ---------------------------------------------------------------------------
// Priority classification
// ---------------------------------------------------------------------------

/**
 * Events that must never be starved by bulk/marketing mail. Anything not
 * listed here is treated as low priority and can be held back.
 */
export const CRITICAL_EVENTS = new Set<string>([
  "order_confirmed",
  "order_shipped",
  "order_delivered",
  "order_cancelled",
  "return_update",
  "welcome",
  "back_in_stock",
  "admin_new_order",
  "admin_new_review",
  "customer_notification",
  "test",
]);

export type EmailPriority = "critical" | "low";

export function classifyEvent(event: string): EmailPriority {
  return CRITICAL_EVENTS.has(event) ? "critical" : "low";
}

// ---------------------------------------------------------------------------
// Config + usage
// ---------------------------------------------------------------------------

export async function loadQuotaConfig(): Promise<QuotaConfig> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("site_settings")
      .select("value")
      .eq("key", "emails")
      .maybeSingle();
    const raw = ((data?.value as any)?.quota ?? {}) as Partial<QuotaConfig>;
    const pct = Number(raw.reserve_pct);
    return {
      enabled: raw.enabled !== false,
      reserve_pct: Number.isFinite(pct) && pct >= 0 && pct <= 90 ? Math.floor(pct) : 25,
      limits: (raw.limits ?? {}) as QuotaConfig["limits"],
    };
  } catch {
    return { ...DEFAULT_QUOTA_CONFIG };
  }
}

export function effectiveLimits(cfg: QuotaConfig, provider: ProviderId): ProviderLimits {
  const base = FREE_PLAN_LIMITS[provider] ?? { daily: null, monthly: null };
  const override = cfg.limits?.[provider] ?? {};
  const norm = (v: unknown, fallback: number | null): number | null => {
    if (v === null) return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.floor(n);
  };
  return {
    daily: norm(override.daily, base.daily),
    monthly: norm(override.monthly, base.monthly),
  };
}

export function dayWindowStart(now = new Date()): string {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

export function monthWindowStart(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  return d.toISOString();
}

export type ProviderUsage = { day: number; month: number };

type UsageCache = { at: number; day: string; month: string; usage: Record<string, ProviderUsage> };
let _cache: UsageCache | null = null;
const USAGE_TTL_MS = 20_000;

/** Real per-provider send counts for the current UTC day and month. */
export async function loadUsage(force = false): Promise<Record<string, ProviderUsage>> {
  const dayStart = dayWindowStart();
  const monthStart = monthWindowStart();
  if (
    !force &&
    _cache &&
    _cache.day === dayStart &&
    _cache.month === monthStart &&
    Date.now() - _cache.at < USAGE_TTL_MS
  ) {
    return _cache.usage;
  }

  const usage: Record<string, ProviderUsage> = {};
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("email_send_log")
      .select("provider, created_at")
      .eq("status", "sent")
      .gte("created_at", monthStart)
      .limit(20000);
    for (const row of (data ?? []) as any[]) {
      const key = (row.provider as string) || "unknown";
      const bucket = (usage[key] ??= { day: 0, month: 0 });
      bucket.month++;
      if (row.created_at >= dayStart) bucket.day++;
    }
  } catch (e) {
    console.warn("[email-quota] usage query failed:", (e as Error).message);
  }

  _cache = { at: Date.now(), day: dayStart, month: monthStart, usage };
  return usage;
}

/** Optimistically account for a send so back-to-back loops stay accurate. */
export function noteSend(provider: ProviderId): void {
  if (!_cache) return;
  const bucket = (_cache.usage[provider] ??= { day: 0, month: 0 });
  bucket.day++;
  bucket.month++;
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

export type ProviderQuotaStatus = {
  provider: ProviderId;
  day_used: number;
  day_limit: number | null;
  month_used: number;
  month_limit: number | null;
  /** Sends left before hitting any cap (null = unlimited). */
  remaining: number | null;
  /** Sends left for low-priority mail after the critical reserve. */
  remaining_low: number | null;
  reserve: number;
  critical_ok: boolean;
  low_ok: boolean;
};

export type QuotaStatus = {
  config: QuotaConfig;
  window: { day_start: string; month_start: string };
  providers: ProviderQuotaStatus[];
  /** Total low-priority headroom across all providers right now. */
  low_priority_budget: number;
};

const ALL_PROVIDERS: ProviderId[] = ["brevo", "resend"];

export async function getQuotaStatus(force = false): Promise<QuotaStatus> {
  const cfg = await loadQuotaConfig();
  const usage = await loadUsage(force);

  // Real remaining credits reported by the provider APIs (Brevo exposes them).
  // These are a truer ceiling than static free-plan defaults once the store
  // buys credits or upgrades a plan.
  let live: Partial<Record<string, { credits: number | null }>> = {};
  try {
    const { liveProviderCeilings } = await import("./connectivity.server");
    live = await liveProviderCeilings();
  } catch {
    /* provider APIs unreachable — fall back to configured limits */
  }

  const providers = ALL_PROVIDERS.map<ProviderQuotaStatus>((p) => {
    const limits = effectiveLimits(cfg, p);
    const used = usage[p] ?? { day: 0, month: 0 };
    const dayLeft = limits.daily === null ? null : Math.max(0, limits.daily - used.day);
    const monthLeft = limits.monthly === null ? null : Math.max(0, limits.monthly - used.month);
    const providerCredits = live[p]?.credits ?? null;
    const candidates = [dayLeft, monthLeft, providerCredits].filter(
      (v): v is number => typeof v === "number",
    );
    const remaining = candidates.length === 0 ? null : Math.min(...candidates);
    const reserve =
      limits.daily === null ? 0 : Math.ceil((limits.daily * cfg.reserve_pct) / 100);
    const remainingLow = remaining === null ? null : Math.max(0, remaining - reserve);
    return {
      provider: p,
      day_used: used.day,
      day_limit: limits.daily,
      month_used: used.month,
      month_limit: limits.monthly,
      remaining,
      remaining_low: remainingLow,
      reserve,
      critical_ok: remaining === null || remaining > 0,
      low_ok: remainingLow === null || remainingLow > 0,
    };
  });

  const lowBudget = providers.reduce(
    (sum, p) => sum + (p.remaining_low === null ? 1000 : p.remaining_low),
    0,
  );

  return {
    config: cfg,
    window: { day_start: dayWindowStart(), month_start: monthWindowStart() },
    providers,
    low_priority_budget: lowBudget,
  };
}

/**
 * How many low-priority emails may still be sent today across all providers.
 * Used to cap bulk jobs (abandoned carts, newsletters) before they start.
 */
export async function lowPriorityBudget(): Promise<number> {
  const status = await getQuotaStatus();
  if (!status.config.enabled) return Number.MAX_SAFE_INTEGER;
  return status.low_priority_budget;
}

// ---------------------------------------------------------------------------
// Policy gating
// ---------------------------------------------------------------------------

export type QuotaDecision = {
  policy: DispatchPolicy;
  blocked: boolean;
  reason?: string;
  priority: EmailPriority;
};

/**
 * Re-shape a dispatch policy so it only uses providers that still have quota
 * for this event's priority. Promotes the fallback when the primary is out,
 * and blocks the send when nothing has headroom.
 */
export async function applyQuota(
  policy: DispatchPolicy,
  event: string,
): Promise<QuotaDecision> {
  const priority = classifyEvent(event);
  const status = await getQuotaStatus();
  if (!status.config.enabled) return { policy, blocked: false, priority };

  const ok = (p: ProviderId) => {
    const s = status.providers.find((x) => x.provider === p);
    if (!s) return true;
    return priority === "critical" ? s.critical_ok : s.low_ok;
  };

  const chain: ProviderId[] = [policy.primary];
  if (policy.failoverEnabled && policy.fallback && policy.fallback !== policy.primary) {
    chain.push(policy.fallback);
  }
  const usable = chain.filter(ok);

  if (usable.length === 0) {
    const detail = status.providers
      .map((s) => `${s.provider} ${s.day_used}/${s.day_limit ?? "∞"}/day`)
      .join(", ");
    return {
      policy: { ...policy, disabled: true },
      blocked: true,
      priority,
      reason:
        priority === "critical"
          ? `provider quota exhausted (${detail})`
          : `held back to protect critical email quota (${detail})`,
    };
  }

  const [primary, fallback = null] = usable;
  return {
    policy: {
      ...policy,
      primary: primary!,
      fallback,
      failoverEnabled: !!fallback && fallback !== primary,
    },
    blocked: false,
    priority,
  };
}
