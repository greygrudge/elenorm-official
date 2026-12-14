/**
 * Server-only Microsoft Clarity Data Export API client with Supabase caching
 * and strict 10-call/day quota enforcement.
 *
 * NEVER import this module into client components or expose CLARITY_API_TOKEN.
 */
import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getApiKey } from "./api-keys.server";
import { isValidClarityId } from "./analytics/clarity";
import {
  CLARITY_CALLS_PER_REFRESH,
  CLARITY_MAX_DAILY_CALLS,
  aggregateClaritySummary,
  canRefreshClarityCache,
  computeEffectiveCallsToday,
  parseClarityDimensionPayload,
  utcDateString,
  type ClarityBreakdownRow,
  type ClarityRefreshBlockReason,
  type ClaritySummaryMetrics,
} from "./analytics/clarity-export-parser";

const CLARITY_EXPORT_BASE = "https://www.clarity.ms/export-data/api/v1/project-live-insights";

export interface ClarityInsightsPayload {
  clarityId: string;
  clarityIdValid: boolean;
  tokenConfigured: boolean;
  consentRequired: boolean;
  consentMode: string;
  numOfDays: 1 | 2 | 3;
  callsUsedToday: number;
  callsMaxPerDay: number;
  callsRemainingToday: number;
  lastFetchedAt: string | null;
  nextAutoRefreshAt: string | null;
  canManualRefresh: boolean;
  refreshBlockedReason: ClarityRefreshBlockReason | "missing_token" | null;
  cooldownRemainingMs: number;
  summary: ClaritySummaryMetrics | null;
  byUrl: ClarityBreakdownRow[];
  byDevice: ClarityBreakdownRow[];
  lastError: string | null;
}

function asBreakdownArray(raw: unknown): ClarityBreakdownRow[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is ClarityBreakdownRow => Boolean(item && typeof item === "object"));
}

function asSummary(raw: unknown): ClaritySummaryMetrics | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.sessions !== "number") return null;
  return {
    sessions: Number(obj.sessions ?? 0),
    pageViews: Number(obj.pageViews ?? 0),
    deadClicks: Number(obj.deadClicks ?? 0),
    rageClicks: Number(obj.rageClicks ?? 0),
    quickbacks: Number(obj.quickbacks ?? 0),
    excessiveScroll: Number(obj.excessiveScroll ?? 0),
    scriptErrors: Number(obj.scriptErrors ?? 0),
    avgScrollDepthPct:
      typeof obj.avgScrollDepthPct === "number" ? obj.avgScrollDepthPct : null,
  };
}

async function fetchClarityDimension(
  token: string,
  numOfDays: 1 | 2 | 3,
  dimension: "URL" | "Device",
): Promise<unknown> {
  const url = `${CLARITY_EXPORT_BASE}?numOfDays=${numOfDays}&dimension1=${dimension}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    let bodySnippet = "";
    try {
      bodySnippet = (await res.text()).slice(0, 180).trim();
    } catch {
      /* ignore body read errors */
    }
    throw new Error(
      `Clarity Data Export (${dimension}) HTTP ${res.status}${bodySnippet ? `: ${bodySnippet}` : ""}`,
    );
  }

  return res.json();
}

export async function getClarityInsightsServer(opts: {
  manual?: boolean;
  numOfDays?: 1 | 2 | 3;
} = {}): Promise<ClarityInsightsPayload> {
  const numOfDays: 1 | 2 | 3 = opts.numOfDays ?? 3;
  const manual = Boolean(opts.manual);

  const [{ data: cacheRow }, { data: settingsRows }, token] = await Promise.all([
    supabaseAdmin
      .from("clarity_export_cache")
      .select("*")
      .eq("id", "default")
      .maybeSingle(),
    supabaseAdmin
      .from("site_settings")
      .select("key, value")
      .in("key", ["analytics", "cookie_consent"]),
    getApiKey("CLARITY_API_TOKEN"),
  ]);

  let clarityId = "";
  let consentRequired = false;
  let consentMode = "opt_in";

  for (const row of settingsRows ?? []) {
    if (row.key === "analytics" && row.value && typeof row.value === "object") {
      clarityId = String((row.value as Record<string, unknown>).clarity_id ?? "").trim();
    }
    if (row.key === "cookie_consent" && row.value && typeof row.value === "object") {
      const cc = row.value as Record<string, unknown>;
      consentRequired = Boolean(cc.enabled);
      consentMode = typeof cc.mode === "string" && cc.mode ? cc.mode : "opt_in";
    }
  }

  const clarityIdValid = isValidClarityId(clarityId);
  const tokenConfigured = Boolean(token && token.trim().length > 0);
  const now = new Date();

  const effectiveLastAttemptAt =
    cacheRow?.last_fetched_at ?? (cacheRow?.last_error ? (cacheRow.updated_at ?? null) : null);

  const state = {
    dayUtc: cacheRow?.day_utc ?? null,
    callsUsedToday: cacheRow?.calls_used_today ?? 0,
    lastFetchedAt: effectiveLastAttemptAt,
  };

  let byUrl = asBreakdownArray(cacheRow?.by_url);
  let byDevice = asBreakdownArray(cacheRow?.by_device);
  let summary = asSummary(cacheRow?.summary);
  let lastFetchedAt = cacheRow?.last_fetched_at ?? null;
  let lastAttemptAt = effectiveLastAttemptAt;
  let lastError = cacheRow?.last_error ?? null;
  let effectiveDays = (cacheRow?.num_of_days === 1 || cacheRow?.num_of_days === 2 || cacheRow?.num_of_days === 3
    ? cacheRow.num_of_days
    : 3) as 1 | 2 | 3;
  let callsUsedToday = computeEffectiveCallsToday(state, now);

  const decision = canRefreshClarityCache(state, { manual, now });

  const shouldAttemptFetch =
    tokenConfigured &&
    decision.allowed &&
    (manual || !lastAttemptAt || decision.reason === null);

  if (shouldAttemptFetch && token) {
    const todayUtc = utcDateString(now);
    let sentCalls = 0;

    try {
      sentCalls = CLARITY_CALLS_PER_REFRESH;
      const [urlPayload, devicePayload] = await Promise.all([
        fetchClarityDimension(token.trim(), numOfDays, "URL"),
        fetchClarityDimension(token.trim(), numOfDays, "Device"),
      ]);

      const parsedUrl = parseClarityDimensionPayload(urlPayload, "Url").slice(0, 30);
      const parsedDevice = parseClarityDimensionPayload(devicePayload, "Device");
      const nextSummary = aggregateClaritySummary(parsedUrl, parsedDevice);
      const fetchedIso = new Date().toISOString();

      callsUsedToday = Math.min(CLARITY_MAX_DAILY_CALLS, callsUsedToday + sentCalls);
      byUrl = parsedUrl;
      byDevice = parsedDevice;
      summary = nextSummary;
      lastFetchedAt = fetchedIso;
      lastAttemptAt = fetchedIso;
      lastError = null;
      effectiveDays = numOfDays;

      await supabaseAdmin.from("clarity_export_cache").upsert({
        id: "default",
        day_utc: todayUtc,
        calls_used_today: callsUsedToday,
        last_fetched_at: fetchedIso,
        num_of_days: numOfDays,
        by_url: parsedUrl as unknown as NonNullable<Json>,
        by_device: parsedDevice as unknown as NonNullable<Json>,
        summary: nextSummary as unknown as NonNullable<Json>,
        last_error: null,
        updated_at: fetchedIso,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Clarity Data Export fetch failed";
      const failedIso = new Date().toISOString();
      // Count sent requests against daily quota so errors never cause quota storms.
      callsUsedToday = Math.min(CLARITY_MAX_DAILY_CALLS, callsUsedToday + sentCalls);
      lastAttemptAt = failedIso;
      lastError = msg;

      await supabaseAdmin.from("clarity_export_cache").upsert({
        id: "default",
        day_utc: todayUtc,
        calls_used_today: callsUsedToday,
        last_fetched_at: lastFetchedAt,
        num_of_days: effectiveDays,
        by_url: byUrl as unknown as NonNullable<Json>,
        by_device: byDevice as unknown as NonNullable<Json>,
        summary: (summary ?? {}) as unknown as NonNullable<Json>,
        last_error: msg,
        updated_at: failedIso,
      });
    }
  }

  const postState = {
    dayUtc: utcDateString(now),
    callsUsedToday,
    lastFetchedAt: lastAttemptAt,
  };
  const manualDecision = canRefreshClarityCache(postState, { manual: true, now });

  return {
    clarityId,
    clarityIdValid,
    tokenConfigured,
    consentRequired,
    consentMode,
    numOfDays: effectiveDays,
    callsUsedToday: manualDecision.callsUsedToday,
    callsMaxPerDay: CLARITY_MAX_DAILY_CALLS,
    callsRemainingToday: manualDecision.callsRemainingToday,
    lastFetchedAt,
    nextAutoRefreshAt: manualDecision.nextAutoRefreshAt,
    canManualRefresh: tokenConfigured && manualDecision.allowed,
    refreshBlockedReason: !tokenConfigured ? "missing_token" : manualDecision.reason,
    cooldownRemainingMs: manualDecision.cooldownRemainingMs,
    summary,
    byUrl,
    byDevice,
    lastError,
  };
}
