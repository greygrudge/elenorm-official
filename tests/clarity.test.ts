import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  classifyCartTier,
  classifyRouteGroup,
  classifyViewport,
  clarityConsentV2,
  clarityEvent,
  clarityIdentify,
  claritySet,
  clarityUpgrade,
  isClarityAllowedRoute,
  isValidClarityId,
  resetClarityTagCache,
  syncClaritySessionTags,
} from "../src/lib/analytics/clarity.ts";

describe("Clarity SDK validation and guards", () => {
  it("validates Clarity Project IDs strictly against ^[a-zA-Z0-9]{6,20}$", () => {
    assert.equal(isValidClarityId("zt0x6r735z"), true);
    assert.equal(isValidClarityId("  abc123XYZ  "), true);
    assert.equal(isValidClarityId("ab12"), false);
    assert.equal(isValidClarityId("zt0x6r735z';alert(1)//"), false);
    assert.equal(isValidClarityId(""), false);
    assert.equal(isValidClarityId(null), false);
  });

  it("blocks Admin and Auth routes in defense-in-depth route guard", () => {
    assert.equal(isClarityAllowedRoute("/"), true);
    assert.equal(isClarityAllowedRoute("/shop"), true);
    assert.equal(isClarityAllowedRoute("/product/drop-shoulders"), true);
    assert.equal(isClarityAllowedRoute("/checkout"), true);
    assert.equal(isClarityAllowedRoute("/admin"), false);
    assert.equal(isClarityAllowedRoute("/admin/settings"), false);
    assert.equal(isClarityAllowedRoute("/auth"), false);
    assert.equal(isClarityAllowedRoute("/_authenticated/admin"), false);
  });

  it("safely no-ops when called during SSR (window undefined)", () => {
    assert.equal(clarityConsentV2({ ad_Storage: "denied", analytics_Storage: "denied" }), false);
    assert.equal(claritySet("route_group", "home"), false);
    assert.equal(clarityEvent("view_item"), false);
    assert.equal(clarityIdentify("uuid-123"), false);
    assert.equal(clarityUpgrade("payment_failed"), false);
  });

  it("dispatches Consent API v2, rejects PII in clarityIdentify, and deduplicates session tags", () => {
    const calls: unknown[][] = [];
    (globalThis as Record<string, unknown>).window = {
      location: { pathname: "/product/drop-shoulders" },
      clarity: (...args: unknown[]) => {
        calls.push(args);
      },
    };
    try {
      resetClarityTagCache();

      assert.equal(
        clarityConsentV2({ ad_Storage: "denied", analytics_Storage: "granted" }),
        true,
      );
      assert.deepEqual(calls.pop(), [
        "consentv2",
        { ad_Storage: "denied", analytics_Storage: "granted" },
      ]);

      // Rejects raw email or phone numbers passed accidentally to clarityIdentify
      assert.equal(clarityIdentify("customer@example.com"), false);
      assert.equal(clarityIdentify("+8801712345678"), false);
      assert.equal(clarityIdentify("517b411f-9708-4c78-b334-1bc20193f02c", undefined, "/shop"), true);
      assert.deepEqual(calls.pop(), [
        "identify",
        "517b411f-9708-4c78-b334-1bc20193f02c",
        undefined,
        "/shop",
      ]);

      const firstSent = syncClaritySessionTags({
        appearance_preset: "classic",
        route_group: "pdp",
        cart_tier: "empty",
      });
      assert.deepEqual(firstSent, ["appearance_preset", "route_group", "cart_tier"]);

      const secondSent = syncClaritySessionTags({
        appearance_preset: "classic",
        route_group: "pdp",
        cart_tier: "1500_3500",
      });
      assert.deepEqual(secondSent, ["cart_tier"]);

      // Refuses clarity calls on /admin routes even if window.clarity existed
      ((globalThis as Record<string, unknown>).window as { location: { pathname: string } }).location.pathname =
        "/admin/products";
      assert.equal(clarityEvent("should_not_fire"), false);
    } finally {
      delete (globalThis as Record<string, unknown>).window;
      resetClarityTagCache();
    }
  });
});

describe("Clarity classification helpers", () => {
  it("classifies route groups accurately", () => {
    assert.equal(classifyRouteGroup("/"), "home");
    assert.equal(classifyRouteGroup("/shop"), "catalog");
    assert.equal(classifyRouteGroup("/search?q=tee"), "catalog");
    assert.equal(classifyRouteGroup("/product/drop-shoulders"), "pdp");
    assert.equal(classifyRouteGroup("/cart"), "cart");
    assert.equal(classifyRouteGroup("/checkout"), "checkout");
    assert.equal(classifyRouteGroup("/wishlist"), "wishlist");
    assert.equal(classifyRouteGroup("/track-order"), "track_order");
    assert.equal(classifyRouteGroup("/about"), "content");
  });

  it("classifies cart tiers and viewports accurately", () => {
    assert.equal(classifyCartTier(0, 0), "empty");
    assert.equal(classifyCartTier(700, 1), "under_1500");
    assert.equal(classifyCartTier(1500, 2), "1500_3500");
    assert.equal(classifyCartTier(4200, 5), "3500_plus");

    assert.equal(classifyViewport(390), "mobile");
    assert.equal(classifyViewport(768), "tablet");
    assert.equal(classifyViewport(1440), "desktop");
  });
});
