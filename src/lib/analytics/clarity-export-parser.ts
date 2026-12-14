/**
 * Pure parser, summarizer, and daily-quota/TTL guards for Microsoft Clarity's
 * Data Export API (`/export-data/api/v1/project-live-insights`).
 *
 * Isomorphic (zero server/Node imports) so it can be unit-tested directly with
 * `node --test` and reused cleanly inside server modules.
 */

export const CLARITY_MAX_DAILY_CALLS = 10;
export const CLARITY_CALLS_PER_REFRESH = 2; // 1 for dimension1=URL + 1 for dimension1=Device
export const CLARITY_AUTO_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
export const CLARITY_MANUAL_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes

export interface ClarityBreakdownRow {
  key: string;
  sessions: number;
  pageViews: number;
  deadClicks: number;
  rageClicks: number;
  quickbacks: number;
  excessiveScroll: number;
  scriptErrors: number;
  avgScrollDepthPct: number | null;
}

export interface ClaritySummaryMetrics {
  sessions: number;
  pageViews: number;
  deadClicks: number;
  rageClicks: number;
  quickbacks: number;
  excessiveScroll: number;
  scriptErrors: number;
  avgScrollDepthPct: number | null;
}

export interface ClarityCacheQuotaState {
  dayUtc: string | null;
  callsUsedToday: number;
  lastFetchedAt: string | null;
}

export type ClarityRefreshBlockReason =
  | "quota_exhausted"
  | "manual_cooldown"
  | "cache_fresh";

export interface ClarityRefreshDecision {
  allowed: boolean;
  reason: ClarityRefreshBlockReason | null;
  callsUsedToday: number;
  callsRemainingToday: number;
  nextAutoRefreshAt: string | null;
  cooldownRemainingMs: number;
}

export function utcDateString(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function computeEffectiveCallsToday(
  state: Pick<ClarityCacheQuotaState, "dayUtc" | "callsUsedToday">,
  now: Date = new Date(),
): number {
  const today = utcDateString(now);
  if (!state.dayUtc || state.dayUtc !== today) return 0;
  return Math.max(0, Math.floor(Number(state.callsUsedToday) || 0));
}

export function canRefreshClarityCache(
  state: ClarityCacheQuotaState,
  opts: { manual?: boolean; now?: Date; callsNeeded?: number } = {},
): ClarityRefreshDecision {
  const now = opts.now ?? new Date();
  const nowMs = now.getTime();
  const callsNeeded = opts.callsNeeded ?? CLARITY_CALLS_PER_REFRESH;
  const used = computeEffectiveCallsToday(state, now);
  const remaining = Math.max(0, CLARITY_MAX_DAILY_CALLS - used);

  const lastMs = state.lastFetchedAt ? Date.parse(state.lastFetchedAt) : Number.NaN;
  const hasLast = Number.isFinite(lastMs);
  const nextAutoRefreshAt = hasLast
    ? new Date(lastMs + CLARITY_AUTO_TTL_MS).toISOString()
    : null;

  if (used + callsNeeded > CLARITY_MAX_DAILY_CALLS) {
    return {
      allowed: false,
      reason: "quota_exhausted",
      callsUsedToday: used,
      callsRemainingToday: remaining,
      nextAutoRefreshAt,
      cooldownRemainingMs: 0,
    };
  }

  if (hasLast) {
    const elapsed = Math.max(0, nowMs - lastMs);
    if (opts.manual) {
      if (elapsed < CLARITY_MANUAL_COOLDOWN_MS) {
        return {
          allowed: false,
          reason: "manual_cooldown",
          callsUsedToday: used,
          callsRemainingToday: remaining,
          nextAutoRefreshAt,
          cooldownRemainingMs: CLARITY_MANUAL_COOLDOWN_MS - elapsed,
        };
      }
    } else if (elapsed < CLARITY_AUTO_TTL_MS) {
      return {
        allowed: false,
        reason: "cache_fresh",
        callsUsedToday: used,
        callsRemainingToday: remaining,
        nextAutoRefreshAt,
        cooldownRemainingMs: 0,
      };
    }
  }

  return {
    allowed: true,
    reason: null,
    callsUsedToday: used,
    callsRemainingToday: remaining,
    nextAutoRefreshAt,
    cooldownRemainingMs: 0,
  };
}

function toFiniteNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function readCaseInsensitive(obj: Record<string, unknown>, candidates: string[]): unknown {
  for (const key of candidates) {
    if (key in obj && obj[key] !== undefined && obj[key] !== null) return obj[key];
  }
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(obj)) {
    lowerMap.set(k.toLowerCase(), v);
  }
  for (const key of candidates) {
    const hit = lowerMap.get(key.toLowerCase());
    if (hit !== undefined && hit !== null) return hit;
  }
  return undefined;
}

type CanonicalMetric =
  | "deadClicks"
  | "rageClicks"
  | "quickbacks"
  | "excessiveScroll"
  | "scriptErrors"
  | "scrollDepth"
  | "traffic";

function normalizeMetricName(name: unknown): CanonicalMetric | null {
  if (typeof name !== "string") return null;
  const norm = name.replace(/[^a-z]/gi, "").toLowerCase();
  if (norm.includes("deadclick")) return "deadClicks";
  if (norm.includes("rageclick")) return "rageClicks";
  if (norm.includes("quickback")) return "quickbacks";
  if (norm.includes("excessivescroll")) return "excessiveScroll";
  if (norm.includes("scripterror")) return "scriptErrors";
  if (norm.includes("scrolldepth")) return "scrollDepth";
  if (norm === "traffic" || norm.includes("session")) return "traffic";
  return null;
}

interface MutableBreakdownRow {
  key: string;
  sessions: number;
  pageViews: number;
  deadClicks: number;
  rageClicks: number;
  quickbacks: number;
  excessiveScroll: number;
  scriptErrors: number;
  scrollWeightedSum: number;
  scrollWeight: number;
  scrollFallbackSum: number;
  scrollFallbackCount: number;
}

function ensureRow(map: Map<string, MutableBreakdownRow>, key: string): MutableBreakdownRow {
  const existing = map.get(key);
  if (existing) return existing;
  const fresh: MutableBreakdownRow = {
    key,
    sessions: 0,
    pageViews: 0,
    deadClicks: 0,
    rageClicks: 0,
    quickbacks: 0,
    excessiveScroll: 0,
    scriptErrors: 0,
    scrollWeightedSum: 0,
    scrollWeight: 0,
    scrollFallbackSum: 0,
    scrollFallbackCount: 0,
  };
  map.set(key, fresh);
  return fresh;
}

export function parseClarityDimensionPayload(
  payload: unknown,
  dimensionKey: "Url" | "Device",
): ClarityBreakdownRow[] {
  if (!Array.isArray(payload)) return [];

  const rows = new Map<string, MutableBreakdownRow>();
  const dimCandidates =
    dimensionKey === "Url"
      ? ["Url", "URL", "url", "dimensionValue", "PageUrl"]
      : ["Device", "device", "dimensionValue"];

  for (const item of payload) {
    if (!item || typeof item !== "object") continue;
    const metricObj = item as Record<string, unknown>;
    const metric = normalizeMetricName(metricObj.metricName ?? metricObj.name);
    if (!metric) continue;

    const infoList = Array.isArray(metricObj.information) ? metricObj.information : [];
    for (const rawInfo of infoList) {
      if (!rawInfo || typeof rawInfo !== "object") continue;
      const info = rawInfo as Record<string, unknown>;
      const rawKey = readCaseInsensitive(info, dimCandidates);
      const key =
        typeof rawKey === "string" && rawKey.trim()
          ? rawKey.trim()
          : dimensionKey === "Url"
            ? "(unknown URL)"
            : "Unknown";

      const row = ensureRow(rows, key);
      const totalSessions = toFiniteNumber(
        readCaseInsensitive(info, [
          "totalSessionCount",
          "sessionsCount",
          "sessions",
          "totalSessions",
        ]),
      );
      const subTotal = toFiniteNumber(
        readCaseInsensitive(info, [
          "subTotal",
          "subtotal",
          "count",
          "sessionsWithMetric",
          "totalCount",
        ]),
      );
      const pageViews = toFiniteNumber(
        readCaseInsensitive(info, ["pagesViews", "pageViews", "totalPageViews"]),
      );

      if (totalSessions > row.sessions) {
        row.sessions = totalSessions;
      }
      if (pageViews > row.pageViews) {
        row.pageViews = pageViews;
      }

      switch (metric) {
        case "traffic": {
          if (subTotal > row.sessions) row.sessions = subTotal;
          break;
        }
        case "deadClicks": {
          row.deadClicks += subTotal;
          break;
        }
        case "rageClicks": {
          row.rageClicks += subTotal;
          break;
        }
        case "quickbacks": {
          row.quickbacks += subTotal;
          break;
        }
        case "excessiveScroll": {
          row.excessiveScroll += subTotal;
          break;
        }
        case "scriptErrors": {
          row.scriptErrors += subTotal;
          break;
        }
        case "scrollDepth": {
          const rawDepth = readCaseInsensitive(info, [
            "averageScrollDepth",
            "scrollDepth",
            "average",
          ]);
          const depth = toFiniteNumber(rawDepth);
          if (rawDepth !== undefined) {
            if (totalSessions > 0) {
              row.scrollWeightedSum += depth * totalSessions;
              row.scrollWeight += totalSessions;
            } else {
              row.scrollFallbackSum += depth;
              row.scrollFallbackCount += 1;
            }
          }
          break;
        }
      }
    }
  }

  return Array.from(rows.values())
    .map((r) => {
      const avgScroll =
        r.scrollWeight > 0
          ? Number((r.scrollWeightedSum / r.scrollWeight).toFixed(1))
          : r.scrollFallbackCount > 0
            ? Number((r.scrollFallbackSum / r.scrollFallbackCount).toFixed(1))
            : null;
      return {
        key: r.key,
        sessions: Math.round(r.sessions),
        pageViews: Math.round(r.pageViews),
        deadClicks: Math.round(r.deadClicks),
        rageClicks: Math.round(r.rageClicks),
        quickbacks: Math.round(r.quickbacks),
        excessiveScroll: Math.round(r.excessiveScroll),
        scriptErrors: Math.round(r.scriptErrors),
        avgScrollDepthPct: avgScroll,
      };
    })
    .sort((a, b) => {
      const scoreA = a.deadClicks + a.rageClicks * 2 + a.sessions * 0.01;
      const scoreB = b.deadClicks + b.rageClicks * 2 + b.sessions * 0.01;
      return scoreB - scoreA;
    });
}

export function aggregateClaritySummary(
  urlRows: ClarityBreakdownRow[],
  deviceRows: ClarityBreakdownRow[],
): ClaritySummaryMetrics {
  const source = deviceRows.length > 0 ? deviceRows : urlRows;
  let sessions = 0;
  let pageViews = 0;
  let deadClicks = 0;
  let rageClicks = 0;
  let quickbacks = 0;
  let excessiveScroll = 0;
  let scriptErrors = 0;
  let scrollSum = 0;
  let scrollWeight = 0;

  for (const row of source) {
    sessions += row.sessions;
    pageViews += row.pageViews;
    deadClicks += row.deadClicks;
    rageClicks += row.rageClicks;
    quickbacks += row.quickbacks;
    excessiveScroll += row.excessiveScroll;
    scriptErrors += row.scriptErrors;
    if (row.avgScrollDepthPct !== null) {
      const w = row.sessions > 0 ? row.sessions : 1;
      scrollSum += row.avgScrollDepthPct * w;
      scrollWeight += w;
    }
  }

  // URL payload often reports richer pageViews than Device payload
  const urlPageViews = urlRows.reduce((acc, r) => acc + r.pageViews, 0);
  if (urlPageViews > pageViews) pageViews = urlPageViews;

  return {
    sessions,
    pageViews,
    deadClicks,
    rageClicks,
    quickbacks,
    excessiveScroll,
    scriptErrors,
    avgScrollDepthPct: scrollWeight > 0 ? Number((scrollSum / scrollWeight).toFixed(1)) : null,
  };
}
