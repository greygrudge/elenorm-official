/**
 * Enterprise email provider abstraction.
 *
 * Adapters wrap provider-specific REST APIs behind a single `send()` interface.
 * The `dispatch()` router picks a primary provider (per email category),
 * automatically fails over to a fallback, and retries transient errors according
 * to a configurable policy. All business code stays provider-agnostic — adding
 * a new provider (SES, Postmark, Mailgun, SendGrid, SMTP) only requires writing
 * one adapter and registering it in `ADAPTERS`.
 *
 * NEVER import this file into client code. Server-only.
 */

import { getApiKey } from "../api-keys.server";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ProviderId = "brevo" | "resend";

export const PROVIDER_META: Record<ProviderId, { label: string; envKey: string; docs: string }> = {
  brevo: {
    label: "Brevo",
    envKey: "BREVO_API_KEY",
    docs: "https://developers.brevo.com/reference",
  },
  resend: {
    label: "Resend",
    envKey: "RESEND_API_KEY",
    docs: "https://resend.com/docs/api-reference/emails/send-email",
  },
};

export type EmailPayload = {
  to: string;
  subject: string;
  html: string;
  from: string; // "Name <address>" or bare address
  replyTo?: string;
  headers?: Record<string, string>;
};

export type ProviderSendResult =
  | { ok: true; id?: string; provider: ProviderId }
  | { ok: false; error: string; provider: ProviderId; retryable: boolean; status?: number };

export type EmailAdapter = {
  id: ProviderId;
  isConfigured(): Promise<boolean>;
  send(payload: EmailPayload, timeoutMs: number): Promise<ProviderSendResult>;
  /** Cheap connection health-check (auth ping). */
  healthCheck(): Promise<{ ok: boolean; detail?: string }>;
};

// ---------------------------------------------------------------------------
// Utility
// ---------------------------------------------------------------------------

function parseFrom(from: string): { email: string; name?: string } {
  // "Name <a@b.com>" or "a@b.com"
  const m = from.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1] || undefined, email: m[2] };
  return { email: from.trim() };
}

async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return await Promise.race([
    p,
    new Promise<T>((_, rej) =>
      setTimeout(() => rej(new Error(`${label} timeout after ${ms}ms`)), ms),
    ),
  ]);
}

function isRetryableStatus(status?: number): boolean {
  if (!status) return true; // network / timeout
  if (status === 408 || status === 425 || status === 429) return true;
  if (status >= 500 && status <= 599) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Brevo adapter (https://api.brevo.com/v3)
// ---------------------------------------------------------------------------

const BREVO_URL = "https://api.brevo.com/v3";

const brevoAdapter: EmailAdapter = {
  id: "brevo",
  async isConfigured() {
    const k = await getApiKey("BREVO_API_KEY");
    return !!k;
  },
  async healthCheck() {
    const key = await getApiKey("BREVO_API_KEY");
    if (!key) return { ok: false, detail: "BREVO_API_KEY not set" };
    try {
      const r = await withTimeout(
        fetch(`${BREVO_URL}/account`, { headers: { "api-key": key, accept: "application/json" } }),
        8000,
        "brevo.healthCheck",
      );
      if (!r.ok) {
        const errJson = (await r.json().catch(() => ({}))) as any;
        return { ok: false, detail: errJson?.message || `HTTP ${r.status}` };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, detail: (e as Error).message };
    }
  },
  async send(payload, timeoutMs) {
    const key = await getApiKey("BREVO_API_KEY");
    if (!key) {
      return { ok: false, provider: "brevo", error: "BREVO_API_KEY not set", retryable: false };
    }
    const sender = parseFrom(payload.from);
    const body: Record<string, unknown> = {
      sender: sender.name ? { name: sender.name, email: sender.email } : { email: sender.email },
      to: [{ email: payload.to }],
      subject: payload.subject,
      htmlContent: payload.html,
    };
    if (payload.replyTo) {
      const rt = parseFrom(payload.replyTo);
      body.replyTo = { email: rt.email, ...(rt.name ? { name: rt.name } : {}) };
    }
    if (payload.headers) body.headers = payload.headers;

    try {
      const r = await withTimeout(
        fetch(`${BREVO_URL}/smtp/email`, {
          method: "POST",
          headers: {
            "api-key": key,
            "content-type": "application/json",
            accept: "application/json",
          },
          body: JSON.stringify(body),
        }),
        timeoutMs,
        "brevo.send",
      );
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        const msg = (j as any)?.message || (j as any)?.code || `HTTP ${r.status}`;
        return {
          ok: false,
          provider: "brevo",
          error: `Brevo ${r.status}: ${msg}`,
          retryable: isRetryableStatus(r.status),
          status: r.status,
        };
      }
      return { ok: true, provider: "brevo", id: (j as any)?.messageId };
    } catch (e) {
      return {
        ok: false,
        provider: "brevo",
        error: (e as Error).message,
        retryable: true,
      };
    }
  },
};

// ---------------------------------------------------------------------------
// Resend adapter
// ---------------------------------------------------------------------------

const RESEND_URL = "https://api.resend.com";

const resendAdapter: EmailAdapter = {
  id: "resend",
  async isConfigured() {
    const k = await getApiKey("RESEND_API_KEY");
    return !!k;
  },
  async healthCheck() {
    const key = await getApiKey("RESEND_API_KEY");
    if (!key) return { ok: false, detail: "RESEND_API_KEY not set" };
    try {
      const r = await withTimeout(
        fetch(`${RESEND_URL}/domains`, { headers: { Authorization: `Bearer ${key}` } }),
        8000,
        "resend.healthCheck",
      );
      if (!r.ok) return { ok: false, detail: `HTTP ${r.status}` };
      return { ok: true };
    } catch (e) {
      return { ok: false, detail: (e as Error).message };
    }
  },
  async send(payload, timeoutMs) {
    const key = await getApiKey("RESEND_API_KEY");
    if (!key) {
      return { ok: false, provider: "resend", error: "RESEND_API_KEY not set", retryable: false };
    }
    const body: Record<string, unknown> = {
      from: payload.from,
      to: [payload.to],
      subject: payload.subject,
      html: payload.html,
      ...(payload.replyTo ? { reply_to: payload.replyTo } : {}),
      ...(payload.headers ? { headers: payload.headers } : {}),
    };
    try {
      const r = await withTimeout(
        fetch(`${RESEND_URL}/emails`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify(body),
        }),
        timeoutMs,
        "resend.send",
      );
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        const msg = (j as any)?.message || (j as any)?.error?.message || `HTTP ${r.status}`;
        return {
          ok: false,
          provider: "resend",
          error: `Resend ${r.status}: ${msg}`,
          retryable: isRetryableStatus(r.status),
          status: r.status,
        };
      }
      return { ok: true, provider: "resend", id: (j as any)?.id };
    } catch (e) {
      return {
        ok: false,
        provider: "resend",
        error: (e as Error).message,
        retryable: true,
      };
    }
  },
};

// ---------------------------------------------------------------------------
// Registry (single source of truth for all providers)
// ---------------------------------------------------------------------------

export const ADAPTERS: Record<ProviderId, EmailAdapter> = {
  brevo: brevoAdapter,
  resend: resendAdapter,
};

export function getAdapter(id: ProviderId): EmailAdapter {
  return ADAPTERS[id];
}

// ---------------------------------------------------------------------------
// Router / dispatch
// ---------------------------------------------------------------------------

export type DispatchPolicy = {
  primary: ProviderId;
  fallback: ProviderId | null;
  failoverEnabled: boolean;
  retryCount: number; // per provider
  retryDelayMs: number; // linear backoff step
  timeoutMs: number;
  disabled?: boolean; // hard-off (skip)
};

export type DispatchResult = {
  status: "sent" | "failed" | "skipped";
  provider?: ProviderId;
  id?: string;
  error?: string;
  attempts: number;
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Attempt to send the payload using the given policy. Retries the primary
 * provider up to `retryCount+1` times with linear backoff; on final failure,
 * fails over to the fallback (if enabled and configured) with the same policy.
 * Returns a normalized result; NEVER throws.
 */
export async function dispatch(
  payload: EmailPayload,
  policy: DispatchPolicy,
): Promise<DispatchResult> {
  if (policy.disabled) {
    return { status: "skipped", attempts: 0, error: "policy disabled" };
  }

  const chain: ProviderId[] = [policy.primary];
  if (policy.failoverEnabled && policy.fallback && policy.fallback !== policy.primary) {
    chain.push(policy.fallback);
  }

  let totalAttempts = 0;
  let lastError: string | undefined;

  const { isOpen, recordSuccess, recordFailure } = await import("./breaker.server");

  for (const providerId of chain) {
    const adapter = getAdapter(providerId);
    if (!(await adapter.isConfigured())) {
      lastError = `${providerId}: not configured`;
      continue;
    }
    // Circuit breaker: skip a provider that is currently failing so we don't
    // burn the retry budget (and the request latency) on a known-dead API.
    if (isOpen(providerId)) {
      lastError = `${providerId}: circuit open (recent failures)`;
      continue;
    }
    const maxTries = Math.max(1, policy.retryCount + 1);
    for (let attempt = 1; attempt <= maxTries; attempt++) {
      totalAttempts++;
      const res = await adapter.send(payload, policy.timeoutMs);
      if (res.ok) {
        recordSuccess(providerId);
        return {
          status: "sent",
          provider: res.provider,
          id: res.id,
          attempts: totalAttempts,
        };
      }
      lastError = res.error;
      recordFailure(providerId, res.error);
      // Non-retryable → break out of retry loop, allow failover
      if (!res.retryable) break;
      // Retryable → linear backoff before next try
      if (attempt < maxTries) {
        await sleep(policy.retryDelayMs * attempt);
      }
    }
  }

  return {
    status: "failed",
    attempts: totalAttempts,
    error: lastError ?? "all providers failed",
  };
}

// ---------------------------------------------------------------------------
// Per-event policy resolution
// ---------------------------------------------------------------------------

/** Categories mirror EmailEventKey values used by the app. */
export type EmailCategory = string;

export type ProvidersConfig = {
  enabled_providers: Record<ProviderId, boolean>;
  default_primary: ProviderId;
  default_fallback: ProviderId | null;
  failover_enabled: boolean;
  retry_count: number;
  retry_delay_ms: number;
  timeout_ms: number;
  /**
   * Per-category override map.
   * Missing category => use defaults.
   * `null` primary => category disabled (skipped).
   */
  category_overrides: Record<
    EmailCategory,
    { primary?: ProviderId | null; fallback?: ProviderId | null }
  >;
};

export const DEFAULT_PROVIDERS_CONFIG: ProvidersConfig = {
  enabled_providers: { brevo: true, resend: true },
  default_primary: "brevo",
  default_fallback: "resend",
  failover_enabled: true,
  retry_count: 2,
  retry_delay_ms: 500,
  timeout_ms: 15_000,
  // Non-critical categories default to Resend as primary, Brevo as fallback.
  category_overrides: {
    newsletter: { primary: "resend", fallback: "brevo" },
    newsletter_welcome: { primary: "resend", fallback: "brevo" },
    review_request: { primary: "resend", fallback: "brevo" },
    review_thanks: { primary: "resend", fallback: "brevo" },
  },
};

/**
 * Build the effective dispatch policy for a given email category, honoring
 * enabled providers, per-category overrides, and admin defaults.
 */
export function resolvePolicy(cfg: ProvidersConfig, category: EmailCategory): DispatchPolicy {
  const override = cfg.category_overrides?.[category] ?? {};
  let primary: ProviderId | null =
    override.primary === undefined ? cfg.default_primary : override.primary;
  let fallback: ProviderId | null =
    override.fallback === undefined ? cfg.default_fallback : override.fallback;

  // Category explicitly disabled.
  if (primary === null) {
    return {
      primary: cfg.default_primary,
      fallback: null,
      failoverEnabled: false,
      retryCount: cfg.retry_count,
      retryDelayMs: cfg.retry_delay_ms,
      timeoutMs: cfg.timeout_ms,
      disabled: true,
    };
  }

  // Filter out disabled providers.
  if (primary && cfg.enabled_providers[primary] === false) primary = null;
  if (fallback && cfg.enabled_providers[fallback] === false) fallback = null;

  // If primary disabled but fallback ok, promote fallback.
  if (!primary && fallback) {
    primary = fallback;
    fallback = null;
  }
  // If nothing is enabled — mark disabled so we don't blindly try.
  if (!primary) {
    return {
      primary: cfg.default_primary,
      fallback: null,
      failoverEnabled: false,
      retryCount: cfg.retry_count,
      retryDelayMs: cfg.retry_delay_ms,
      timeoutMs: cfg.timeout_ms,
      disabled: true,
    };
  }

  return {
    primary,
    fallback,
    failoverEnabled: cfg.failover_enabled && !!fallback && fallback !== primary,
    retryCount: cfg.retry_count,
    retryDelayMs: cfg.retry_delay_ms,
    timeoutMs: cfg.timeout_ms,
  };
}
