import test from "node:test";
import assert from "node:assert/strict";
import {
  CLARITY_AUTO_TTL_MS,
  CLARITY_MANUAL_COOLDOWN_MS,
  CLARITY_MAX_DAILY_CALLS,
  aggregateClaritySummary,
  canRefreshClarityCache,
  computeEffectiveCallsToday,
  parseClarityDimensionPayload,
  utcDateString,
} from "../src/lib/analytics/clarity-export-parser.ts";

test("utcDateString formats YYYY-MM-DD in UTC", () => {
  const d = new Date("2026-12-14T23:55:00.000Z");
  assert.equal(utcDateString(d), "2026-12-14");
});

test("computeEffectiveCallsToday resets to 0 on a new UTC date", () => {
  const now = new Date("2026-12-15T00:05:00.000Z");
  assert.equal(
    computeEffectiveCallsToday({ dayUtc: "2026-12-14", callsUsedToday: 10 }, now),
    0,
  );
  assert.equal(
    computeEffectiveCallsToday({ dayUtc: "2026-12-15", callsUsedToday: 6 }, now),
    6,
  );
});

test("canRefreshClarityCache enforces 10-call/day cap, 15m manual cooldown, and 4h auto TTL", () => {
  const now = new Date("2026-12-14T12:00:00.000Z");

  // Fresh cache: within 15m blocks both manual and auto
  const fiveMinAgo = new Date(now.getTime() - 5 * 60_000).toISOString();
  const autoFresh = canRefreshClarityCache(
    { dayUtc: "2026-12-14", callsUsedToday: 2, lastFetchedAt: fiveMinAgo },
    { manual: false, now },
  );
  assert.equal(autoFresh.allowed, false);
  assert.equal(autoFresh.reason, "cache_fresh");

  const manualBlocked = canRefreshClarityCache(
    { dayUtc: "2026-12-14", callsUsedToday: 2, lastFetchedAt: fiveMinAgo },
    { manual: true, now },
  );
  assert.equal(manualBlocked.allowed, false);
  assert.equal(manualBlocked.reason, "manual_cooldown");
  assert.ok(manualBlocked.cooldownRemainingMs <= CLARITY_MANUAL_COOLDOWN_MS);

  // 20 minutes elapsed: manual allowed, auto still fresh (under 4h)
  const twentyMinAgo = new Date(now.getTime() - 20 * 60_000).toISOString();
  assert.equal(
    canRefreshClarityCache(
      { dayUtc: "2026-12-14", callsUsedToday: 4, lastFetchedAt: twentyMinAgo },
      { manual: true, now },
    ).allowed,
    true,
  );
  assert.equal(
    canRefreshClarityCache(
      { dayUtc: "2026-12-14", callsUsedToday: 4, lastFetchedAt: twentyMinAgo },
      { manual: false, now },
    ).reason,
    "cache_fresh",
  );

  // Over 4h elapsed: auto allowed
  const overFourHoursAgo = new Date(now.getTime() - CLARITY_AUTO_TTL_MS - 1000).toISOString();
  assert.equal(
    canRefreshClarityCache(
      { dayUtc: "2026-12-14", callsUsedToday: 4, lastFetchedAt: overFourHoursAgo },
      { manual: false, now },
    ).allowed,
    true,
  );

  // Quota exhausted (9 used + 2 needed > 10)
  const quotaHit = canRefreshClarityCache(
    { dayUtc: "2026-12-14", callsUsedToday: CLARITY_MAX_DAILY_CALLS - 1, lastFetchedAt: null },
    { manual: true, now },
  );
  assert.equal(quotaHit.allowed, false);
  assert.equal(quotaHit.reason, "quota_exhausted");
});

test("parseClarityDimensionPayload handles mixed casing and aggregates metrics accurately", () => {
  const payload = [
    {
      metricName: "Traffic",
      information: [
        { totalSessionCount: "120", subTotal: "120", pagesViews: "340", Url: "https://www.elenormbd.shop/shop" },
        { totalSessionCount: "80", subTotal: "80", pagesViews: "190", url: "https://www.elenormbd.shop/product/drop-shoulders" },
      ],
    },
    {
      metricName: "DeadClickCount",
      information: [
        { totalSessionCount: "120", subTotal: "18", URL: "https://www.elenormbd.shop/shop" },
      ],
    },
    {
      metricName: "RageClickCount",
      information: [
        { totalSessionCount: "80", subTotal: "4", Url: "https://www.elenormbd.shop/product/drop-shoulders" },
      ],
    },
    {
      metricName: "QuickbackClick",
      information: [
        { totalSessionCount: "120", subTotal: "11", Url: "https://www.elenormbd.shop/shop" },
      ],
    },
    {
      metricName: "ExcessiveScroll",
      information: [
        { totalSessionCount: "120", subTotal: "5", Url: "https://www.elenormbd.shop/shop" },
      ],
    },
    {
      metricName: "ScriptErrorCount",
      information: [
        { totalSessionCount: "80", subTotal: "1", Url: "https://www.elenormbd.shop/product/drop-shoulders" },
      ],
    },
    {
      metricName: "ScrollDepth",
      information: [
        { totalSessionCount: "120", averageScrollDepth: 62.5, Url: "https://www.elenormbd.shop/shop" },
        { totalSessionCount: "80", averageScrollDepth: 85.0, Url: "https://www.elenormbd.shop/product/drop-shoulders" },
      ],
    },
  ];

  const rows = parseClarityDimensionPayload(payload, "Url");
  assert.equal(rows.length, 2);

  const shop = rows.find((r) => r.key.endsWith("/shop"));
  assert.ok(shop);
  assert.equal(shop.sessions, 120);
  assert.equal(shop.pageViews, 340);
  assert.equal(shop.deadClicks, 18);
  assert.equal(shop.quickbacks, 11);
  assert.equal(shop.excessiveScroll, 5);
  assert.equal(shop.avgScrollDepthPct, 62.5);

  const summary = aggregateClaritySummary(rows, []);
  assert.equal(summary.sessions, 200);
  assert.equal(summary.pageViews, 530);
  assert.equal(summary.deadClicks, 18);
  assert.equal(summary.rageClicks, 4);
  assert.equal(summary.scriptErrors, 1);
  assert.equal(summary.avgScrollDepthPct, 71.5);
});
