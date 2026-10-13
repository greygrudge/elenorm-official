/**
 * Per-provider circuit breaker for the email dispatch layer.
 *
 * Without this, a provider that is down (expired key, provider outage, DNS
 * failure) is retried on *every* send: each message burns the full retry
 * budget and its timeout before failover, which multiplies latency on order
 * confirmations and can stall bulk jobs entirely.
 *
 * Behaviour:
 *  - consecutive hard/transient send failures open the circuit for a
 *    cool-down window (exponential, capped)
 *  - while open, `isOpen()` tells the dispatcher to skip straight to the
 *    fallback provider (no wasted attempts)
 *  - after the window elapses the circuit goes half-open: exactly one probe
 *    send is allowed; success closes it, failure re-opens with a longer window
 *
 * In-memory per server instance — intentionally cheap, no DB round-trips on
 * the hot path. Server-only.
 */

import type { ProviderId } from "./providers.server";

const FAILURE_THRESHOLD = 3;
const BASE_COOLDOWN_MS = 60_000; // 1 min
const MAX_COOLDOWN_MS = 15 * 60_000; // 15 min

export type BreakerState = {
  provider: string;
  status: "closed" | "open" | "half-open";
  failures: number;
  opened_at: string | null;
  retry_at: string | null;
  last_error: string | null;
  last_success_at: string | null;
  trips: number;
};

type Entry = {
  failures: number;
  openedAt: number | null;
  retryAt: number | null;
  lastError: string | null;
  lastSuccessAt: number | null;
  trips: number;
  probing: boolean;
};

const registry = new Map<string, Entry>();

function entry(provider: string): Entry {
  let e = registry.get(provider);
  if (!e) {
    e = {
      failures: 0,
      openedAt: null,
      retryAt: null,
      lastError: null,
      lastSuccessAt: null,
      trips: 0,
      probing: false,
    };
    registry.set(provider, e);
  }
  return e;
}

function cooldownFor(trips: number): number {
  return Math.min(MAX_COOLDOWN_MS, BASE_COOLDOWN_MS * Math.pow(2, Math.max(0, trips - 1)));
}

/**
 * True when the provider should be skipped right now. When the cool-down has
 * elapsed the breaker allows a single probe attempt through (half-open).
 */
export function isOpen(provider: ProviderId | string): boolean {
  const e = entry(provider);
  if (e.retryAt === null) return false;
  if (Date.now() >= e.retryAt) {
    // Half-open: let exactly one attempt through.
    if (e.probing) return true;
    e.probing = true;
    return false;
  }
  return true;
}

export function recordSuccess(provider: ProviderId | string): void {
  const e = entry(provider);
  e.failures = 0;
  e.openedAt = null;
  e.retryAt = null;
  e.lastError = null;
  e.probing = false;
  e.lastSuccessAt = Date.now();
}

export function recordFailure(provider: ProviderId | string, error: string): void {
  const e = entry(provider);
  e.lastError = error.slice(0, 300);
  e.probing = false;

  // A failure during half-open (or once the threshold is crossed) trips it.
  if (e.retryAt !== null) {
    e.trips++;
    e.openedAt = Date.now();
    e.retryAt = Date.now() + cooldownFor(e.trips);
    return;
  }

  e.failures++;
  if (e.failures >= FAILURE_THRESHOLD) {
    e.trips++;
    e.openedAt = Date.now();
    e.retryAt = Date.now() + cooldownFor(e.trips);
  }
}

/** Manually close a circuit (admin "reset" action). */
export function reset(provider?: ProviderId | string): void {
  if (provider) {
    registry.delete(provider);
    return;
  }
  registry.clear();
}

function iso(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

export function stateOf(provider: ProviderId | string): BreakerState {
  const e = entry(provider);
  const now = Date.now();
  const status: BreakerState["status"] =
    e.retryAt === null ? "closed" : now >= e.retryAt ? "half-open" : "open";
  return {
    provider,
    status,
    failures: e.failures,
    opened_at: iso(e.openedAt),
    retry_at: iso(e.retryAt),
    last_error: e.lastError,
    last_success_at: iso(e.lastSuccessAt),
    trips: e.trips,
  };
}

export function allStates(providers: Array<ProviderId | string>): BreakerState[] {
  return providers.map(stateOf);
}
